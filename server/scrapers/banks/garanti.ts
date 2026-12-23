import * as cheerio from 'cheerio';
import type { SyncBankResult } from '../../../shared/types';
import {
  type CampaignDraft,
  type CandidateItem,
  DEFAULT_CONCURRENCY,
  cleanTextWhitespace,
  extractSectionTextFromHtml,
  fetchJson,
  fetchText,
  getBaselineCampaignsForBank,
  mapWithConcurrency,
  parseTurkishDateToIso,
  runBankSync,
  selectDiverseCandidates,
} from '../base';

interface GarantiAemPage {
  cardListingContent?: {
    listingTitle?: string;
    subTitle?: string;
    category?: string;
    publishDate?: string;
    endDate?: string;
  };
  cardListingUrl?: {
    pageUrl?: string;
  };
}

interface GarantiAemResponse {
  pages?: GarantiAemPage[];
}

const BONUS_HUB_SLUGS = new Set([
  'kampanyalar',
  'tum-kampanyalar',
  'gecmis-kampanyalar',
  'bonusflas-kampanyalari',
  'marka-kampanyalari',
  'sektor-kampanyalari',
]);

export async function scrapeGaranti(): Promise<SyncBankResult> {
  return runBankSync('garanti', async () => {
    const candidates: CandidateItem[] = [];

    const [bonusRes, aemRes] = await Promise.allSettled([
      fetchText('https://www.bonus.com.tr/kampanyalar'),
      fetchJson<GarantiAemResponse>(
        'https://www.garantibbva.com.tr/content/public-website/tr/kampanyalar/jcr:content/root/container/campaignlistingconta_1061755010/listing1.json',
      ),
    ]);

    if (bonusRes.status === 'fulfilled') {
      const $ = cheerio.load(bonusRes.value.text);
      $('a.direct, a[href^="/kampanyalar/"]').each((_, el) => {
        const href = $(el).attr('href')?.trim() || '';
        if (!href.startsWith('/kampanyalar/') || href.includes('#') || href.includes('?')) {
          return;
        }
        const slug = href.replace(/^\/kampanyalar\//, '').replace(/\/+$/, '');
        if (!slug || slug.includes('/') || BONUS_HUB_SLUGS.has(slug.toLowerCase())) {
          return;
        }

        const title = cleanTextWhitespace(
          $(el).find('h2, h3, h4, .title, .campaign-name, p').first().text() ||
            $(el).attr('title') ||
            $(el).find('img').first().attr('alt') ||
            $(el).text(),
        ).replace(/\n+/g, ' ');

        if (title.length < 8) return;
        candidates.push({
          url: `https://www.bonus.com.tr/kampanyalar/${slug}`,
          title,
        });
      });
    }

    if (aemRes.status === 'fulfilled' && Array.isArray(aemRes.value.pages)) {
      for (const pg of aemRes.value.pages) {
        const title = pg.cardListingContent?.listingTitle?.trim();
        const pageUrl = pg.cardListingUrl?.pageUrl?.trim();
        if (!title || !pageUrl) continue;
        const fullUrl = pageUrl.startsWith('http')
          ? pageUrl
          : `https://www.garantibbva.com.tr${pageUrl.startsWith('/') ? '' : '/'}${pageUrl}`;
        candidates.push({
          url: fullUrl,
          title,
          categoryHint: pg.cardListingContent?.category,
          teaser: pg.cardListingContent?.subTitle?.trim(),
          startDate: parseTurkishDateToIso(pg.cardListingContent?.publishDate),
          endDate: parseTurkishDateToIso(pg.cardListingContent?.endDate),
        });
      }
    }

    // Seed verified flagship URLs (including ofo-1226 automatic bill payment trap) for live detail fetch
    for (const base of getBaselineCampaignsForBank('garanti')) {
      candidates.push({
        url: base.officialUrl,
        title: base.title,
        categoryHint: base.category,
        startDate: base.startDate,
        endDate: base.endDate,
      });
    }

    const selected = selectDiverseCandidates(candidates, {
      bankId: 'garanti',
      maxCount: 10,
      maxPerCategory: 2,
    });

    const settled = await mapWithConcurrency(
      selected,
      DEFAULT_CONCURRENCY,
      async (candidate): Promise<CampaignDraft | null> => {
        const { text: html, finalUrl } = await fetchText(candidate.url);
        const isBonusPortal = candidate.url.includes('bonus.com.tr');

        const extracted = extractSectionTextFromHtml(
          html,
          isBonusPortal
            ? ['div.campaign-detail__info--left', 'div.how-to-win', 'ul.disc', 'main']
            : ['div.campaigncontent', 'div.panel-content-inner.rich-text', 'div.rich-text'],
          {
            excludeSelectors: [
              '.breadcrumb',
              '.share',
              '.related-campaigns',
              '.similar-campaigns',
              '.campaign-detail__info--right',
            ],
          },
        );
        if (extracted.text.length < 150) return null;

        return {
          bankId: 'garanti',
          title: extracted.title || candidate.title,
          teaserText: candidate.teaser,
          sourceCategoryHint: candidate.categoryHint,
          startDate: candidate.startDate,
          endDate: candidate.endDate,
          officialUrl: finalUrl || candidate.url,
          rawTermsText: extracted.text,
          sourceType: 'live_scraped',
        };
      },
    );

    const drafts: CampaignDraft[] = [];
    let partialFailures = 0;
    for (const r of settled) {
      if (r.status === 'fulfilled' && r.value) drafts.push(r.value);
      else if (r.status === 'rejected') partialFailures++;
    }

    return {
      drafts,
      note: 'Bonus.com.tr SSR HTML + Garanti BBVA AEM JSON canlı tarama',
      partialFailures,
    };
  });
}
