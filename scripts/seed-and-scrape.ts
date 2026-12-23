import { syncAllBanks } from '../server/scrapers/index';
import {
  getBanksInfo,
  getDatabasePath,
  getOverviewStats,
  mergeAllBanksSyncResult,
} from '../server/store';

function pad(val: string | number, width: number, align: 'left' | 'right' = 'left'): string {
  const s = String(val);
  if (s.length >= width) return s.slice(0, width);
  return align === 'right' ? s.padStart(width, ' ') : s.padEnd(width, ' ');
}

async function main(): Promise<void> {
  console.log('=== KampanyaRadarı — 10 Banka Canlı Tarama & Veri Hattı ===\n');

  const syncResult = await syncAllBanks();
  const db = mergeAllBanksSyncResult(syncResult);
  const banks = getBanksInfo(db);
  const stats = getOverviewStats(db);

  const durationByBank = new Map(
    syncResult.results.map((r) => [r.bankId, r.durationMs]),
  );

  const header = [
    pad('Banka', 22),
    pad('Durum', 18),
    pad('Canlı', 6, 'right'),
    pad('Toplam', 7, 'right'),
    pad('GeriAlım', 9, 'right'),
    pad('OrtRisk', 8, 'right'),
    pad('Süre', 8, 'right'),
  ].join(' | ');

  console.log(header);
  console.log('-'.repeat(header.length));

  for (const bank of banks) {
    const ms = durationByBank.get(bank.id) ?? 0;
    console.log(
      [
        pad(bank.name, 22),
        pad(bank.syncStatus, 18),
        pad(bank.liveCount, 6, 'right'),
        pad(bank.campaignCount, 7, 'right'),
        pad(bank.clawbackCount, 9, 'right'),
        pad(bank.avgRiskScore, 8, 'right'),
        pad(`${(ms / 1000).toFixed(1)}s`, 8, 'right'),
      ].join(' | '),
    );
  }

  console.log('-'.repeat(header.length));
  console.log(
    `\nToplam süre: ${(syncResult.durationMs / 1000).toFixed(2)}s | ` +
      `Canlı bankalar: ${stats.liveScrapedBanks}/${stats.totalBanks} | ` +
      `Toplam kampanya: ${stats.totalCampaigns} (Canlı: ${stats.liveCampaigns}, Arşiv: ${stats.verifiedSnapshotCampaigns})`,
  );
  console.log(
    `Risk dağılımı — Kritik: ${stats.criticalRiskCount}, Yüksek: ${stats.highRiskCount}, Orta: ${stats.mediumRiskCount}, Düşük: ${stats.lowRiskCount} | ` +
      `Geri alım riski: ${stats.clawbackCampaigns}, Taahhütlü: ${stats.commitmentCampaigns} | Ort. Risk: ${stats.avgRiskScore}`,
  );

  const featuredTraps = db.campaigns.filter((c) => c.isFeaturedTrap);
  if (featuredTraps.length > 0) {
    console.log('\nÖne Çıkan Tuzak Kampanyaları:');
    for (const trap of featuredTraps) {
      console.log(
        `  - [${trap.bankId}] ${trap.title} (${trap.sourceType}) => risk=${trap.riskLevel}(${trap.riskScore}), ` +
          `clawback=${trap.hasClawbackRisk}, taahhüt=${trap.commitmentMonths ?? '-'} ay, süre=${trap.bonusExpiryDays ?? '-'} gün`,
      );
    }
  }

  console.log(`\nVeritabanı kaydedildi: ${getDatabasePath()}`);
}

main().catch((err) => {
  console.error('[seed-and-scrape] Kritik hata:', err);
  process.exit(1);
});
