import type { SyncBankResult } from '../../../shared/types';
import {
  type CampaignDraft,
  type CandidateItem,
  fetchJson,
  htmlToCleanText,
  parseTurkishDateToIso,
  runBankSync,
  selectDiverseCandidates,
} from '../base';

interface TebSoapResponse {
  d?: string;
}

interface TebCampaignItem {
  title?: string;
  startDate?: string;
  endDate?: string;
  mobilTarih?: string;
  webCategory?: string;
  webSector?: string;
  sectors?: string;
  category?: string;
  weblink?: string;
  listeMetin?: string;
  meta_description?: string;
  content?: string;
  mobilContent?: string;
}

interface TebCandidate extends CandidateItem {
  rawItem: TebCampaignItem;
  cleanTerms: string;
}

export async function scrapeTeb(): Promise<SyncBankResult> {
  return runBankSync('teb', async () => {
    const resp = await fetchJson<TebSoapResponse>(
      'https://www.teb.com.tr/teb/asmx/TebPublicServiceProxy.asmx/GetFirsatlarWeb',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: 'https://www.teb.com.tr/sizin-icin/kampanyalar/',
        },
        body: '{}',
      },
    );

    if (!resp.d || typeof resp.d !== 'string') {
      throw new Error('TEB GetFirsatlarWeb boş yanıt döndürdü.');
    }

    const items = JSON.parse(resp.d) as TebCampaignItem[];
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('TEB kampanya listesi çözümlenemedi.');
    }

    const candidates: TebCandidate[] = [];
    for (const item of items) {
      const title = item.title?.trim();
      if (!title || title.length < 6) continue;

      const rawHtml =
        (item.content && item.content.length >= (item.mobilContent?.length ?? 0)
          ? item.content
          : item.mobilContent) || '';
      const cleanTerms = htmlToCleanText(rawHtml);
      if (cleanTerms.length < 140) continue;

      const weblink = item.weblink?.trim();
      const url = weblink
        ? weblink.startsWith('http')
          ? weblink
          : `https://www.teb.com.tr${weblink.startsWith('/') ? '' : '/'}${weblink}`
        : `https://www.teb.com.tr/sizin-icin/kampanyalar/`;

      const endDate =
        parseTurkishDateToIso(item.endDate) ||
        parseTurkishDateToIso(item.mobilTarih);

      candidates.push({
        url,
        title,
        categoryHint: [item.webSector, item.sectors, item.webCategory, item.category]
          .filter(Boolean)
          .join(' '),
        startDate: parseTurkishDateToIso(item.startDate),
        endDate,
        teaser: item.meta_description?.trim() || item.listeMetin?.trim(),
        rawItem: item,
        cleanTerms,
      });
    }

    const selected = selectDiverseCandidates(candidates, {
      bankId: 'teb',
      maxCount: 9,
      maxPerCategory: 2,
    });

    const drafts: CampaignDraft[] = selected.map((cand) => ({
      bankId: 'teb',
      title: cand.title,
      teaserText: cand.teaser,
      sourceCategoryHint: cand.categoryHint,
      startDate: cand.startDate,
      endDate: cand.endDate,
      officialUrl: cand.url,
      rawTermsText: cand.cleanTerms,
      sourceType: 'live_scraped',
    }));

    return {
      drafts,
      note: 'TEB tek-çağrı JSON API (GetFirsatlarWeb — tam ince punto HTML dahil)',
    };
  });
}
