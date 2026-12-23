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
  runBankSync,
  selectDiverseCandidates,
} from '../base';

const AXESS_HUB_SLUGS = new Set([
  'kampanyalar',
  'yilbasi-kampanyalari',
  'juzdana-ozel',
  'tumu',
  'arsiv',
  'gecmis-kampanyalar',
  'market-kampanyalari',
  'akaryakit-kampanyalari',
  'seyahat-kampanyalari',
]);

export async function scrapeAkbank(): Promise<SyncBankResult> {
  return runBankSync('akbank', async () => {
    const candidates: CandidateItem[] = [];

    const [axessRes, akbankRes] = await Promise.allSettled([
      fetchText('https://www.axess.com.tr/axess/kampanyalar'),
      fetchText('https://www.akbank.com/kampanyalar'),
    ]);

    if (axessRes.status === 'fulfilled') {
      const $ = cheerio.load(axessRes.value.text);
      $('a[href^="/axess/kampanyalar/"]').each((_, el) => {
        const href = $(el).attr('href')?.trim() || '';
        const slug = href.replace(/^\/axess\/kampanyalar\//, '').replace(/\/+$/, '');
        if (!slug || slug.includes('/') || slug.includes('?') || AXESS_HUB_SLUGS.has(slug.toLowerCase())) {
          return;
        }
        const title = cleanTextWhitespace(
          $(el).find('h2, h3, h4, .title, span').first().text() ||
            $(el).attr('title') ||
            $(el).find('img').first().attr('alt') ||
            $(el).text(),
        ).replace(/\n+/g, ' ');
        if (title.length < 8) return;
        candidates.push({
          url: `https://www.axess.com.tr/axess/kampanyalar/${slug}`,
          title,
        });
      });
    }

    if (akbankRes.status === 'fulfilled') {
      const $ = cheerio.load(akbankRes.value.text);
      $('a[href^="/kampanyalar/"]').each((_, el) => {
        const href = $(el).attr('href')?.trim() || '';
        const slug = href.replace(/^\/kampanyalar\//, '').replace(/\/+$/, '');
        if (!slug || slug.includes('/') || slug.includes('?') || slug.includes('#')) {
          return;
        }
        const title = cleanTextWhitespace(
          $(el).find('h2, h3, h4, .card__title, .title').first().text() ||
            $(el).attr('title') ||
            $(el).text(),
        ).replace(/\n+/g, ' ');
        if (title.length < 8) return;
        candidates.push({
          url: `https://www.akbank.com/kampanyalar/${slug}`,
          title,
        });
      });
    }

    for (const base of getBaselineCampaignsForBank('akbank')) {
      candidates.push({
        url: base.officialUrl,
        title: base.title,
        categoryHint: base.category,
        startDate: base.startDate,
        endDate: base.endDate,
      });
    }

    const selected = selectDiverseCandidates(candidates, {
      bankId: 'akbank',
      maxCount: 9,
      maxPerCategory: 2,
    });

    const settled = await mapWithConcurrency(
      selected,
      DEFAULT_CONCURRENCY,
      async (candidate): Promise<CampaignDraft | null> => {
        const { text: html, finalUrl } = await fetchText(candidate.url);
        const isAxess = candidate.url.includes('axess.com.tr');

        const extracted = extractSectionTextFromHtml(
          html,
          isAxess
            ? ['div.campaingDetailText', 'div.cmsContent', 'div.grid-7', 'div.contentPage']
            : [
                'section.section.content .col-lg-9',
                'div.ms-webpart-zone',
                'div.ms-rtestate-field',
                'section.section.content',
              ],
          {
            excludeSelectors: [
              '.breadcrumb',
              '.dropdown__menu',
              '.campaingSliderWrap',
              '.sidebar',
              '.share',
              '.related',
            ],
          },
        );
        if (extracted.text.length < 150) return null;

        return {
          bankId: 'akbank',
          title: extracted.title || candidate.title,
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
      note: 'Axess.com.tr & Akbank.com SSR HTML canlı tarama',
      partialFailures,
    };
  });
}
