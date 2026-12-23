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
  parseTurkishDateToIso,
  runBankSync,
  selectDiverseCandidates,
} from '../base';

export async function scrapeDenizbank(): Promise<SyncBankResult> {
  return runBankSync('denizbank', async () => {
    const candidates: CandidateItem[] = [];

    // 1. Primary SSR card campaign catalog on denizkartim.com
    try {
      const { text: html } = await fetchText(
        'https://www.denizkartim.com/denizbank-kampanyalari',
      );
      const $ = cheerio.load(html);

      $('.campaign-card.js-campaign-item, a[href^="kampanyalar/"]').each(
        (_, el) => {
          const $el = $(el);
          const $link = $el.is('a')
            ? $el
            : $el.find('a[href^="kampanyalar/"], a[href^="/kampanyalar/"]').first();
          const href = $link.attr('href')?.trim();
          if (!href) return;

          const url = new URL(
            href.startsWith('/') ? href : `/${href}`,
            'https://www.denizkartim.com',
          ).toString();

          const title = cleanTextWhitespace(
            $el.find('h3.campaing-card-info, .campaing-card-text, h3, h2').first().text() ||
              $link.attr('title') ||
              $link.text(),
          ).replace(/\n+/g, ' ');

          if (title.length < 8) return;

          const dataDate = $el.attr('data-date') || '';
          const sectors = $el.attr('data-sectors-include') || '';

          candidates.push({
            url,
            title,
            categoryHint: sectors,
            endDate: parseTurkishDateToIso(dataDate),
          });
        },
      );
    } catch {
      // Proceed with baseline live URLs if listing fails
    }

    // 2. Include verified MobilDeniz & DenizKartım live URLs (fatura, yeni müşteri, market, seyahat, e-ticaret)
    for (const base of getBaselineCampaignsForBank('denizbank')) {
      candidates.push({
        url: base.officialUrl,
        title: base.title,
        categoryHint: base.category,
        startDate: base.startDate,
        endDate: base.endDate,
      });
    }

    const selected = selectDiverseCandidates(candidates, {
      bankId: 'denizbank',
      maxCount: 9,
      maxPerCategory: 2,
    });

    const settled = await mapWithConcurrency(
      selected,
      DEFAULT_CONCURRENCY,
      async (candidate): Promise<CampaignDraft | null> => {
        const { text: html, finalUrl } = await fetchText(candidate.url);
        const isDenizbankMain = candidate.url.includes('denizbank.com');

        const extracted = extractSectionTextFromHtml(
          html,
          isDenizbankMain
            ? ['div.page-content', 'section#kampanya-detaylari', 'div.subpage']
            : ['.campaign-detail-capsule', '.campaign-detail-text', 'main'],
          {
            excludeSelectors: [
              '.breadcrumb',
              '.other-campaigns',
              '.similar-campaigns',
              '.share-buttons',
              '.interested-content',
            ],
          },
        );
        if (extracted.text.length < 150) return null;

        return {
          bankId: 'denizbank',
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
      note: 'DenizKartım SSR HTML + MobilDeniz canlı detay sayfaları',
      partialFailures,
    };
  });
}
