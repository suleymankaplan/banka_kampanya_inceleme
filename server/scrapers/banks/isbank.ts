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

const ISBANK_CATEGORY_FEEDS: Array<{ url: string; hint: string }> = [
  { url: 'https://www.isbank.com.tr/kampanyalar/fatura-kampanyalari', hint: 'fatura' },
  { url: 'https://www.isbank.com.tr/kampanyalar/gida-market-kampanyalari', hint: 'market' },
  { url: 'https://www.isbank.com.tr/kampanyalar/akaryakit-kampanyalari', hint: 'akaryakit' },
];

export async function scrapeIsbank(): Promise<SyncBankResult> {
  return runBankSync('isbank', async () => {
    const baseline = getBaselineCampaignsForBank('isbank');

    // Fetch category feeds and baseline flagship detail pages concurrently to minimize latency
    const [feedResults, baselineSettled] = await Promise.all([
      Promise.allSettled(
        ISBANK_CATEGORY_FEEDS.map(async (feed) => {
          const res = await fetchText(feed.url, { timeoutMs: 8_000 });
          return { hint: feed.hint, html: res.text };
        }),
      ),
      mapWithConcurrency(baseline, DEFAULT_CONCURRENCY, async (base): Promise<CampaignDraft | null> => {
        const { text: html, finalUrl } = await fetchText(base.officialUrl, { timeoutMs: 8_000 });
        const extracted = extractSectionTextFromHtml(
          html,
          ['#appCampaignDetail .kmp_twinsTableC', '#appCampaignDetail', '.kmp_ContentC'],
          { excludeSelectors: ['.kmp_acorItem', '.kmp_OtherCamps', '.breadcrumb', '.kmp_Share'] },
        );
        if (extracted.text.length < 150) return null;
        return {
          bankId: 'isbank',
          title: extracted.title || base.title,
          sourceCategoryHint: base.category,
          startDate: base.startDate,
          endDate: base.endDate,
          officialUrl: finalUrl || base.officialUrl,
          rawTermsText: extracted.text,
          sourceType: 'live_scraped',
        };
      }),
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
    for (const res of feedResults) {
      if (res.status !== 'fulfilled') continue;
      const $ = cheerio.load(res.value.html);

      $('a.kamp_card33Url').each((_, el) => {
        const $link = $(el);
        const href = $link.attr('href')?.trim() || '';
        if (!href || href.includes('#gecmis') || href.endsWith('-kampanyalari')) {
          return;
        }

        const url = href.startsWith('http')
          ? href
          : `https://www.isbank.com.tr${href.startsWith('/') ? '' : '/'}${href}`;
        if (fetchedUrls.has(normalizeUrlForDedup(url))) return;

        const rawTitle = cleanTextWhitespace(
          $link.find('.kamp_card33Title, h3, h2').first().text() ||
            $link.attr('title') ||
            $link.text(),
        )
          .replace(/Bitiş Tarihi.*$/i, '')
          .replace(/\n+/g, ' ')
          .trim();

        if (rawTitle.length < 8) return;
        candidates.push({
          url,
          title: rawTitle,
          categoryHint: res.value.hint,
        });
      });
    }

    const extraCandidates = selectDiverseCandidates(candidates, {
      bankId: 'isbank',
      maxCount: Math.max(0, 9 - drafts.length),
      maxPerCategory: 2,
    });

    if (extraCandidates.length > 0) {
      const extraSettled = await mapWithConcurrency(
        extraCandidates,
        DEFAULT_CONCURRENCY,
        async (candidate): Promise<CampaignDraft | null> => {
          const { text: html, finalUrl } = await fetchText(candidate.url, { timeoutMs: 8_000 });
          const extracted = extractSectionTextFromHtml(
            html,
            ['#appCampaignDetail .kmp_twinsTableC', '#appCampaignDetail', '.kmp_ContentC'],
            {
              excludeSelectors: [
                '.kmp_acorItem',
                '.kmp_OtherCamps',
                '.breadcrumb',
                '.kmp_Share',
              ],
            },
          );
          if (extracted.text.length < 150) return null;

          return {
            bankId: 'isbank',
            title: extracted.title || candidate.title,
            sourceCategoryHint: candidate.categoryHint,
            officialUrl: finalUrl || candidate.url,
            rawTermsText: extracted.text,
            sourceType: 'live_scraped',
          };
        },
      );

      for (const r of extraSettled) {
        if (r.status === 'fulfilled' && r.value) drafts.push(r.value);
        else if (r.status === 'rejected') partialFailures++;
      }
    }

    return {
      drafts,
      note: 'İş Bankası kategori SSR HTML + #appCampaignDetail canlı tarama',
      partialFailures,
    };
  });
}
