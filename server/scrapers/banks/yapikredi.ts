import type { SyncBankResult } from '../../../shared/types';
import {
  type CampaignDraft,
  type CandidateItem,
  DEFAULT_CONCURRENCY,
  extractSectionTextFromHtml,
  fetchJson,
  fetchText,
  getBaselineCampaignsForBank,
  mapWithConcurrency,
  parseTurkishDateToIso,
  runBankSync,
  selectDiverseCandidates,
} from '../base';

interface WorldcardApiItem {
  NodeID?: number;
  Title?: string;
  SpotTitle?: string;
  Description?: string;
  StartDate?: string;
  EndDate?: string;
  Url?: string;
  Type?: string;
  Category?: string;
}

interface WorldcardApiResponse {
  Items?: WorldcardApiItem[];
  TotalItems?: number;
}

export async function scrapeYapikredi(): Promise<SyncBankResult> {
  return runBankSync('yapikredi', async () => {
    const pages = [1, 2, 3, 4];
    const pageResults = await Promise.allSettled(
      pages.map((pageNo) =>
        fetchJson<WorldcardApiResponse>('https://www.worldcard.com.tr/api/campaigns', {
          headers: {
            Page: String(pageNo),
            Referer: 'https://www.worldcard.com.tr/kampanyalar',
          },
        }),
      ),
    );

    const candidates: CandidateItem[] = [];
    for (const res of pageResults) {
      if (res.status !== 'fulfilled' || !Array.isArray(res.value.Items)) continue;
      for (const item of res.value.Items) {
        if (!item.Url || !item.Title) continue;
        const url = item.Url.startsWith('http')
          ? item.Url
          : `https://www.worldcard.com.tr${item.Url.startsWith('/') ? '' : '/'}${item.Url}`;
        candidates.push({
          url,
          title: item.Title.trim(),
          categoryHint: [item.Category, item.Type].filter(Boolean).join(' '),
          teaser: item.SpotTitle?.trim() || item.Description?.trim(),
          startDate: parseTurkishDateToIso(item.StartDate),
          endDate: parseTurkishDateToIso(item.EndDate),
        });
      }
    }

    for (const base of getBaselineCampaignsForBank('yapikredi')) {
      candidates.push({
        url: base.officialUrl,
        title: base.title,
        categoryHint: base.category,
        startDate: base.startDate,
        endDate: base.endDate,
      });
    }

    const selected = selectDiverseCandidates(candidates, {
      bankId: 'yapikredi',
      maxCount: 9,
      maxPerCategory: 2,
    });

    const settled = await mapWithConcurrency(
      selected,
      DEFAULT_CONCURRENCY,
      async (candidate): Promise<CampaignDraft | null> => {
        const { text: html, finalUrl } = await fetchText(candidate.url);
        const isWorldcard = candidate.url.includes('worldcard.com.tr');

        const extracted = extractSectionTextFromHtml(
          html,
          isWorldcard
            ? ['div.sub-page-content', 'main']
            : ['main', 'article', '.campaign-detail'],
          {
            excludeSelectors: [
              '.breadcrumb',
              '.similar-campaigns',
              '.related-campaigns',
              '.share-links',
              '.campaign-slider',
            ],
          },
        );
        if (extracted.text.length < 150) return null;

        return {
          bankId: 'yapikredi',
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
      note: 'Worldcard JSON API (/api/campaigns) + Yapı Kredi SSR detay sayfaları',
      partialFailures,
    };
  });
}
