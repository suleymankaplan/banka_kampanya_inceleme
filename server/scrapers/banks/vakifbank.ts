import * as cheerio from 'cheerio';
import type { SyncBankResult } from '../../../shared/types';
import {
  type CampaignDraft,
  type CandidateItem,
  DEFAULT_CONCURRENCY,
  cleanTextWhitespace,
  extractSectionTextFromHtml,
  fetchText,
  getBaselineCampaignsForBank,
  mapWithConcurrency,
  normalizeUrlForDedup,
  runBankSync,
  selectDiverseCandidates,
} from '../base';

async function fetchVakifDetail(
  url: string,
  fallbackTitle: string,
  meta?: { categoryHint?: string; startDate?: string; endDate?: string },
): Promise<CampaignDraft | null> {
  const { text: html, finalUrl } = await fetchText(url, {
    timeoutMs: 9_000,
    headers: { Referer: 'https://www.vakifkart.com.tr/kampanyalar' },
  });
  const extracted = extractSectionTextFromHtml(
    html,
    ['.kampanyaDetay', '.contentSide.commonText', 'main'],
    { excludeSelectors: ['.benzerKampanyalar', '.shareArea', '.breadcrumb'] },
  );
  if (extracted.text.length < 150) return null;

  return {
    bankId: 'vakifbank',
    title: extracted.title || fallbackTitle,
    sourceCategoryHint: meta?.categoryHint,
    startDate: meta?.startDate,
    endDate: meta?.endDate,
    officialUrl: finalUrl || url,
    rawTermsText: extracted.text,
    sourceType: 'live_scraped',
  };
}

export async function scrapeVakifbank(): Promise<SyncBankResult> {
  return runBankSync('vakifbank', async () => {
    const baseline = getBaselineCampaignsForBank('vakifbank');

    // Note: vakifkart.com.tr/sitemap.xml is WAF-blocked; fetch /sayfa/1 IN PARALLEL with baseline detail pages
    const [listingRes, baselineSettled] = await Promise.all([
      fetchText('https://www.vakifkart.com.tr/kampanyalar/sayfa/1', {
        timeoutMs: 11_000,
      }).catch(() => null),
      mapWithConcurrency(baseline, DEFAULT_CONCURRENCY, (base) =>
        fetchVakifDetail(base.officialUrl, base.title, {
          categoryHint: base.category,
          startDate: base.startDate,
          endDate: base.endDate,
        }),
      ),
    ]);

    const drafts: CampaignDraft[] = [];
    const fetchedUrls = new Set<string>();
    let partialFailures = 0;

    for (const r of baselineSettled) {
      if (r.status === 'fulfilled' && r.value) {
        drafts.push(r.value);
        fetchedUrls.add(normalizeUrlForDedup(r.value.officialUrl));
      } else if (r.status === 'rejected') {
        partialFailures++;
      }
    }

    const candidates: CandidateItem[] = [];
    if (listingRes) {
      const $ = cheerio.load(listingRes.text);
      $('a[href^="/kampanyalar/"]').each((_, el) => {
        const href = $(el).attr('href')?.trim() || '';
        if (!/-\d+$/.test(href)) return;

        const fullUrl = new URL(href, 'https://www.vakifkart.com.tr').toString();
        if (fetchedUrls.has(normalizeUrlForDedup(fullUrl))) return;

        const title = cleanTextWhitespace(
          $(el).find('h2, h3, h4, .title, .kampanyaBaslik').first().text() ||
            $(el).attr('title') ||
            $(el).find('img').first().attr('alt') ||
            $(el).text(),
        ).replace(/\n+/g, ' ');

        if (title.length < 8) return;
        candidates.push({ url: fullUrl, title });
      });
    }

    const extraCandidates = selectDiverseCandidates(candidates, {
      bankId: 'vakifbank',
      maxCount: Math.max(0, 8 - drafts.length),
      maxPerCategory: 2,
    });

    if (extraCandidates.length > 0) {
      const extraSettled = await mapWithConcurrency(
        extraCandidates,
        DEFAULT_CONCURRENCY,
        (candidate) => fetchVakifDetail(candidate.url, candidate.title),
      );
      for (const r of extraSettled) {
        if (r.status === 'fulfilled' && r.value) drafts.push(r.value);
        else if (r.status === 'rejected') partialFailures++;
      }
    }

    return {
      drafts,
      note: 'VakıfKart SSR HTML (/kampanyalar/sayfa/1) + .kampanyaDetay canlı tarama',
      partialFailures,
    };
  });
}
