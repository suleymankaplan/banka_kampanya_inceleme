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
  runBankSync,
  selectDiverseCandidates,
} from '../base';

interface ParafAemItem {
  url?: string;
  title?: string;
  description?: string;
  teaserDescription?: string;
  teaserTitle?: string;
  path?: string;
}

export async function scrapeHalkbank(): Promise<SyncBankResult> {
  return runBankSync('halkbank', async () => {
    const endpoints = [
      'https://www.paraf.com.tr/content/parafcard/tr/kampanyalar/_jcr_content/root/responsivegrid/filter.filtercampaigns.all.json',
      'https://www.parafly.com.tr/content/parafly/tr/kampanyalar/_jcr_content/root/responsivegrid/filter.filtercampaigns.all.json',
    ];

    const feedResults = await Promise.allSettled(
      endpoints.map((ep) => fetchJson<ParafAemItem[]>(ep)),
    );

    const candidates: CandidateItem[] = [];
    const seenPaths = new Set<string>();

    // Seed verified flagship URLs first so their exact canonical Paraf/Parafly URLs take precedence
    for (const base of getBaselineCampaignsForBank('halkbank')) {
      try {
        seenPaths.add(new URL(base.officialUrl).pathname.toLowerCase());
      } catch {
        // ignore
      }
      candidates.push({
        url: base.officialUrl,
        title: base.title,
        categoryHint: base.category,
        startDate: base.startDate,
        endDate: base.endDate,
      });
    }

    for (const res of feedResults) {
      if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
      for (const item of res.value) {
        if (!item.url || !(item.title || item.teaserTitle)) continue;
        const url = item.url.startsWith('http')
          ? item.url
          : `https://www.paraf.com.tr${item.url.startsWith('/') ? '' : '/'}${item.url}`;

        // Deduplicate identical campaign paths mirrored across paraf.com.tr and parafly.com.tr
        try {
          const pathname = new URL(url).pathname.toLowerCase();
          if (seenPaths.has(pathname)) continue;
          seenPaths.add(pathname);
        } catch {
          // ignore
        }

        const pathParts = (item.path || url).split('/');
        const catHint = pathParts[pathParts.length - 2] || '';

        candidates.push({
          url,
          title: (item.title || item.teaserTitle || '').trim(),
          categoryHint: catHint,
          teaser: (item.description || item.teaserDescription || '').trim(),
        });
      }
    }

    const selected = selectDiverseCandidates(candidates, {
      bankId: 'halkbank',
      maxCount: 9,
      maxPerCategory: 2,
    });

    const settled = await mapWithConcurrency(
      selected,
      DEFAULT_CONCURRENCY,
      async (candidate): Promise<CampaignDraft | null> => {
        const { text: html, finalUrl } = await fetchText(candidate.url);
        const extracted = extractSectionTextFromHtml(
          html,
          ['.container--sub-page-content .cmp-text', '.cmp-text', 'main'],
          { excludeSelectors: ['.breadcrumb', '.social-share', '.related-campaigns'] },
        );
        if (extracted.text.length < 150) return null;

        return {
          bankId: 'halkbank',
          title: candidate.title || extracted.title,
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
      note: 'Paraf & Parafly AEM JSON (filtercampaigns.all.json) + detay HTML',
      partialFailures,
    };
  });
}
