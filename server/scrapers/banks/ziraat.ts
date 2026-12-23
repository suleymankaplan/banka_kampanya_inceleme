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

interface BankkartApiItem {
  Id?: number;
  Title?: string;
  ShortDescription?: string;
  SeoName?: string;
  StartDate?: string;
  EndDate?: string;
  Category?: {
    Id?: number;
    Title?: string;
    SeoName?: string;
  };
}

interface BankkartApiResponse {
  Items?: BankkartApiItem[];
}

export async function scrapeZiraat(): Promise<SyncBankResult> {
  return runBankSync('ziraat', async () => {
    const pages = [1, 2, 3, 4];
    const pageResults = await Promise.allSettled(
      pages.map((pageNo) =>
        fetchJson<BankkartApiResponse>(
          `https://www.bankkart.com.tr/api/Campaigns/GetMoreShow?indexNo=${pageNo}&CategoryId=0&cuzdan=&arsiv=&type=`,
          {
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              Referer: 'https://www.bankkart.com.tr/kampanyalar',
            },
          },
        ),
      ),
    );

    const candidates: CandidateItem[] = [];
    for (const res of pageResults) {
      if (res.status !== 'fulfilled' || !Array.isArray(res.value.Items)) continue;
      for (const item of res.value.Items) {
        if (!item.SeoName || !item.Title) continue;
        const catSlug = item.Category?.SeoName || 'diger-kampanyalar';
        candidates.push({
          url: `https://www.bankkart.com.tr/kampanyalar/${catSlug}/${item.SeoName}`,
          title: item.Title.trim(),
          categoryHint: item.Category?.Title,
          startDate: parseTurkishDateToIso(item.StartDate),
          endDate: parseTurkishDateToIso(item.EndDate),
          teaser: item.ShortDescription?.trim(),
        });
      }
    }

    // Ensure flagship verified URLs are also included for live detail refresh
    for (const base of getBaselineCampaignsForBank('ziraat')) {
      candidates.push({
        url: base.officialUrl,
        title: base.title,
        categoryHint: base.category,
        startDate: base.startDate,
        endDate: base.endDate,
      });
    }

    const selected = selectDiverseCandidates(candidates, {
      bankId: 'ziraat',
      maxCount: 9,
      maxPerCategory: 2,
    });

    const settled = await mapWithConcurrency(
      selected,
      DEFAULT_CONCURRENCY,
      async (candidate): Promise<CampaignDraft | null> => {
        const { text: html, finalUrl } = await fetchText(candidate.url, {
          headers: { Referer: 'https://www.bankkart.com.tr/kampanyalar' },
        });
        const extracted = extractSectionTextFromHtml(
          html,
          ['.detail-content', '.subpage-detail', 'main'],
          { excludeSelectors: ['.campaign-slider', '.similar-campaigns', '.share-box'] },
        );
        if (extracted.text.length < 150) return null;

        return {
          bankId: 'ziraat',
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
      note: 'Bankkart JSON API (GetMoreShow) + detay HTML',
      partialFailures,
    };
  });
}
