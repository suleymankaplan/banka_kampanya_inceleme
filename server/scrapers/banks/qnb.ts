import type { SyncBankResult } from '../../../shared/types';
import {
  type CampaignDraft,
  type CandidateItem,
  extractSectionTextFromHtml,
  fetchJson,
  fetchText,
  getBaselineCampaignsForBank,
  htmlToCleanText,
  normalizeUrlForDedup,
  parseTurkishDateToIso,
  runBankSync,
  sanitizePlainText,
  selectDiverseCandidates,
} from '../base';

interface QnbCardApiItem {
  Id?: number;
  Title?: string;
  ShortDescription?: string;
  Content?: string;
  ArchivedUrl?: string;
  CampaignType?: string | { Id?: number; Name?: string };
  StartDate?: string;
  EndDate?: string;
  CampaignUrl?: string;
  SeoProperty?: {
    Name?: string;
  };
}

interface QnbApiResponse {
  Items?: QnbCardApiItem[];
  TotalItems?: number;
}

interface QnbCandidate extends CandidateItem {
  cleanTerms?: string;
}

function extractArchivedEndDate(archivedUrl?: string): string | undefined {
  if (!archivedUrl) return undefined;
  const m = archivedUrl.match(/(\d{4}-\d{2}-\d{2})/);
  return m ? parseTurkishDateToIso(m[1]) : undefined;
}

export async function scrapeQnb(): Promise<SyncBankResult> {
  return runBankSync('qnb', async () => {
    const [p1, p2, p3, p4, mainRes] = await Promise.allSettled([
      fetchJson<QnbApiResponse>('https://www.qnbcard.com.tr/api/Campaigns?isArchived=false', {
        headers: { Page: '1', Referer: 'https://www.qnbcard.com.tr/kampanyalar' },
      }),
      fetchJson<QnbApiResponse>('https://www.qnbcard.com.tr/api/Campaigns?isArchived=false', {
        headers: { Page: '2', Referer: 'https://www.qnbcard.com.tr/kampanyalar' },
      }),
      fetchJson<QnbApiResponse>('https://www.qnbcard.com.tr/api/Campaigns?isArchived=false', {
        headers: { Page: '3', Referer: 'https://www.qnbcard.com.tr/kampanyalar' },
      }),
      fetchJson<QnbApiResponse>('https://www.qnbcard.com.tr/api/Campaigns?isArchived=false', {
        headers: { Page: '4', Referer: 'https://www.qnbcard.com.tr/kampanyalar' },
      }),
      fetchJson<QnbApiResponse>('https://www.qnb.com.tr/api/Campaigns?isArchived=false', {
        headers: { Page: '1', Referer: 'https://www.qnb.com.tr/kampanyalar' },
      }),
    ]);

    const candidates: QnbCandidate[] = [];
    const seen = new Set<string>();

    const ingestApiItems = (items: QnbCardApiItem[] | undefined, baseHost: string) => {
      if (!Array.isArray(items)) return;
      for (const item of items) {
        const title = item.Title?.trim();
        if (!title || title.length < 6) continue;

        const cleanTerms = item.Content ? htmlToCleanText(item.Content) : '';
        if (cleanTerms.length < 120) continue;

        let url = '';
        if (item.CampaignUrl) {
          url = item.CampaignUrl.startsWith('http')
            ? item.CampaignUrl
            : `${baseHost}${item.CampaignUrl.startsWith('/') ? '' : '/'}${item.CampaignUrl}`;
        } else if (item.SeoProperty?.Name) {
          url = `${baseHost}/kampanyalar/${item.SeoProperty.Name}`;
        } else {
          continue;
        }

        const norm = normalizeUrlForDedup(url);
        if (seen.has(norm)) continue;
        seen.add(norm);

        const categoryHint =
          typeof item.CampaignType === 'string'
            ? item.CampaignType
            : item.CampaignType?.Name;

        candidates.push({
          url,
          title: sanitizePlainText(title, 260),
          categoryHint,
          teaser: sanitizePlainText(item.ShortDescription, 500) || undefined,
          startDate: parseTurkishDateToIso(item.StartDate),
          endDate:
            parseTurkishDateToIso(item.EndDate) ??
            extractArchivedEndDate(item.ArchivedUrl),
          cleanTerms,
        });
      }
    };

    for (const r of [p1, p2, p3, p4]) {
      if (r.status === 'fulfilled') ingestApiItems(r.value.Items, 'https://www.qnbcard.com.tr');
    }
    if (mainRes.status === 'fulfilled') {
      ingestApiItems(mainRes.value.Items, 'https://www.qnb.com.tr');
    }

    // Fetch any flagship baseline URL not present in pages 1..4 (e.g. /kartlar/...)
    const baselineUrlsToFetch = getBaselineCampaignsForBank('qnb').filter(
      (b) => !seen.has(normalizeUrlForDedup(b.officialUrl)),
    );

    let partialFailures = 0;
    if (baselineUrlsToFetch.length > 0) {
      const extraSettled = await Promise.allSettled(
        baselineUrlsToFetch.map(async (b) => {
          const { text: html, finalUrl } = await fetchText(b.officialUrl);
          const extracted = extractSectionTextFromHtml(
            html,
            ['.campaign-detail', '.detail-content', 'main', 'article'],
            { excludeSelectors: ['.breadcrumb', '.similar-campaigns', '.share'] },
          );
          if (extracted.text.length < 150) return null;
          return {
            url: finalUrl || b.officialUrl,
            title: extracted.title || b.title,
            categoryHint: b.category,
            startDate: b.startDate,
            endDate: b.endDate,
            cleanTerms: extracted.text,
          } satisfies QnbCandidate;
        }),
      );
      for (const r of extraSettled) {
        if (r.status === 'fulfilled' && r.value) {
          candidates.push(r.value);
        } else if (r.status === 'rejected') {
          partialFailures++;
        }
      }
    }

    const selected = selectDiverseCandidates(candidates, {
      bankId: 'qnb',
      maxCount: 9,
      maxPerCategory: 2,
    });

    const drafts: CampaignDraft[] = selected
      .filter((c) => Boolean(c.cleanTerms && c.cleanTerms.length >= 120))
      .map((c) => ({
        bankId: 'qnb',
        title: c.title,
        teaserText: c.teaser,
        sourceCategoryHint: c.categoryHint,
        startDate: c.startDate,
        endDate: c.endDate,
        officialUrl: c.url,
        rawTermsText: c.cleanTerms!,
        sourceType: 'live_scraped',
      }));

    return {
      drafts,
      note: 'QNBCard & QNB.com.tr canlı JSON API (/api/Campaigns — tam koşullar dahil)',
      partialFailures,
    };
  });
}
