import { BANK_IDS } from '../../shared/banks';
import type {
  BankId,
  BankScraperModule,
  SyncAllResult,
  SyncBankResult,
} from '../../shared/types';
import { scrapeAkbank } from './banks/akbank';
import { scrapeDenizbank } from './banks/denizbank';
import { scrapeGaranti } from './banks/garanti';
import { scrapeHalkbank } from './banks/halkbank';
import { scrapeIsbank } from './banks/isbank';
import { scrapeQnb } from './banks/qnb';
import { scrapeTeb } from './banks/teb';
import { scrapeVakifbank } from './banks/vakifbank';
import { scrapeYapikredi } from './banks/yapikredi';
import { scrapeZiraat } from './banks/ziraat';
import { mergeLiveWithBaseline } from './base';

export const BANK_SCRAPERS: Record<BankId, () => Promise<SyncBankResult>> = {
  garanti: scrapeGaranti,
  yapikredi: scrapeYapikredi,
  isbank: scrapeIsbank,
  akbank: scrapeAkbank,
  qnb: scrapeQnb,
  ziraat: scrapeZiraat,
  vakifbank: scrapeVakifbank,
  halkbank: scrapeHalkbank,
  denizbank: scrapeDenizbank,
  teb: scrapeTeb,
};

export async function syncSingleBank(bankId: BankId): Promise<SyncBankResult> {
  const scraper = BANK_SCRAPERS[bankId];
  if (!scraper) {
    throw new Error(`Desteklenmeyen banka kimliği: ${bankId}`);
  }
  return scraper();
}

export async function syncAllBanks(): Promise<SyncAllResult> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();

  const settled = await Promise.allSettled(
    BANK_IDS.map((bankId) => syncSingleBank(bankId)),
  );

  const results: SyncBankResult[] = settled.map((entry, idx) => {
    const bankId = BANK_IDS[idx];
    if (entry.status === 'fulfilled') {
      return entry.value;
    }

    const checkedAt = new Date().toISOString();
    const errorMsg =
      entry.reason instanceof Error ? entry.reason.message : String(entry.reason);
    const fallback = mergeLiveWithBaseline(bankId, [], checkedAt);

    return {
      bankId,
      syncStatus: fallback.campaigns.length > 0 ? 'verified_snapshot' : 'error',
      liveCount: fallback.liveCount,
      snapshotCount: fallback.snapshotCount,
      totalCount: fallback.campaigns.length,
      campaigns: fallback.campaigns,
      lastAttemptedAt: checkedAt,
      lastSyncedAt: null,
      durationMs: Date.now() - startedMs,
      scraperNote: `Beklenmeyen tarayıcı hatası: ${errorMsg}`,
      error: errorMsg,
    };
  });

  const completedMs = Date.now();
  const completedAt = new Date(completedMs).toISOString();
  const totalCampaigns = results.reduce((sum, r) => sum + r.totalCount, 0);
  const totalLiveCount = results.reduce((sum, r) => sum + r.liveCount, 0);

  return {
    startedAt,
    completedAt,
    durationMs: completedMs - startedMs,
    totalCampaigns,
    totalLiveCount,
    results,
  };
}

const scraperModule: BankScraperModule = {
  syncAllBanks,
  syncSingleBank,
};

export default scraperModule;
