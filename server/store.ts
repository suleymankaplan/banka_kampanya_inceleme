import fs from 'node:fs';
import path from 'node:path';
import { BANK_IDS, BANK_MAP, BANKS } from '../shared/banks';
import type {
  BankDatabaseRecord,
  BankId,
  BankInfo,
  Campaign,
  CampaignCategory,
  CampaignDatabase,
  CampaignQueryParams,
  CampaignsResponse,
  OverviewStats,
  RestrictionCategory,
  SyncAllResult,
  SyncBankResult,
} from '../shared/types';
import { istanbulDay, isCampaignListing, normalizeUrlForDedup } from './scrapers/base';
import { toTurkishLower } from './analyzer/restrictionExtractor';

const ALL_CAMPAIGN_CATEGORIES: readonly CampaignCategory[] = [
  'fatura',
  'market',
  'akaryakit',
  'seyahat',
  'alisveris',
  'yeni_musteri',
  'yeme_icme',
  'saglik_egitim',
  'nakit_kredi',
  'diger',
];

export function getDatabasePath(): string {
  if (process.env.CAMPAIGNS_DB_PATH) {
    return path.resolve(process.env.CAMPAIGNS_DB_PATH);
  }
  return path.resolve(process.cwd(), 'data', 'campaigns.json');
}

export function createEmptyDatabase(): CampaignDatabase {
  const banks = {} as Record<BankId, BankDatabaseRecord>;
  for (const bankId of BANK_IDS) {
    banks[bankId] = {
      syncStatus: 'verified_snapshot',
      lastSyncedAt: null,
      liveCount: 0,
    };
  }
  return {
    updatedAt: '',
    banks,
    campaigns: [],
  };
}

export function readCampaignDatabase(dbPath = getDatabasePath()): CampaignDatabase {
  const fallback = createEmptyDatabase();
  if (!fs.existsSync(dbPath)) {
    return fallback;
  }

  try {
    const raw = fs.readFileSync(dbPath, 'utf-8').trim();
    if (!raw) throw new Error('Kampanya dosyası boş.');
    const parsed = JSON.parse(raw) as Partial<CampaignDatabase>;

    const banks = { ...fallback.banks };
    if (parsed.banks && typeof parsed.banks === 'object') {
      for (const bankId of BANK_IDS) {
        const record = parsed.banks[bankId];
        if (record && typeof record === 'object') {
          banks[bankId] = {
            syncStatus: record.syncStatus ?? 'verified_snapshot',
            lastSyncedAt: record.lastSyncedAt ?? null,
            lastAttemptedAt: record.lastAttemptedAt ?? record.lastSyncedAt ?? null,
            liveCount: typeof record.liveCount === 'number' ? record.liveCount : 0,
            scraperNote: record.scraperNote,
          };
        }
      }
    }

    if (!Array.isArray(parsed.campaigns)) throw new Error('Kampanya dosyası geçersiz.');
    const campaigns = visibleCampaigns(parsed.campaigns);
    return {
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      banks,
      campaigns,
    };
  } catch (err) {
    console.error(`[store] Failed to read ${dbPath}:`, err);
    throw new Error('Kampanya veritabanı okunamadı. Mevcut dosya korundu.');
  }
}

function visibleCampaigns(campaigns: Campaign[]): Campaign[] {
  const today = istanbulDay();
  return campaigns.filter(c => {
    const deadline = c.endDate ?? c.rewardExpiryDate;
    return (!deadline || deadline >= today) && !isCampaignListing(c.rawTermsText);
  });
}

// API reads share one immutable snapshot. Atomic replacements and local midnight
// both invalidate it, even when the separate CLI scraper wrote the file.
let cached: { key: string; db: CampaignDatabase } | undefined;
export async function getApiDatabase(): Promise<CampaignDatabase> {
  const dbPath = getDatabasePath();
  const stat = await fs.promises.stat(dbPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const key = [dbPath, stat?.ino, stat?.mtimeMs, stat?.size, istanbulDay()].join('|');
  if (cached?.key !== key) cached = { key, db: readCampaignDatabase(dbPath) };
  return cached.db;
}

export function writeCampaignDatabase(
  db: CampaignDatabase,
  dbPath = getDatabasePath(),
): void {
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${dbPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(db, null, 2)}\n`, 'utf-8');
  fs.renameSync(tempPath, dbPath);
  cached = undefined;
}

function applySync(db: CampaignDatabase, result: SyncBankResult): boolean {
  const { bankId, lastAttemptedAt } = result;
  const previous = db.banks[bankId];
  const existing = db.campaigns.filter(c => c.bankId === bankId);
  const incoming = visibleCampaigns(result.campaigns.filter(c => c.bankId === bankId));
  const live = incoming.filter(c => c.sourceType === 'live_scraped');
  const failed = !!result.error || !live.length || result.syncStatus === 'error' ||
    result.syncStatus === 'verified_snapshot';
  const partial = result.syncStatus === 'partial';
  // Preserve previous detail pages on incomplete scans. Snapshots only fill gaps.
  const selected: Campaign[] = [];
  const ids = new Set<string>();
  const urls = new Set<string>();
  const add = (campaign: Campaign) => {
    const url = normalizeUrlForDedup(campaign.officialUrl);
    if (ids.has(campaign.id) || urls.has(url)) return;
    ids.add(campaign.id);
    urls.add(url);
    selected.push(campaign);
  };
  if (failed && existing.length) {
    db.banks[bankId] = {
      ...previous, syncStatus: 'error', lastAttemptedAt, liveCount: 0,
      scraperNote: 'Tarama başarısız. Son kayıtlar korundu. ' + (result.error ?? ''),
    };
    return false;
  }
  if (!failed) live.forEach(add);
  if (partial) existing.forEach(add);
  incoming.filter(c => c.sourceType === 'verified_snapshot').forEach(add);
  db.campaigns = [...db.campaigns.filter(c => c.bankId !== bankId), ...selected];
  db.banks[bankId] = {
    syncStatus: failed ? (selected.length ? 'verified_snapshot' : 'error') : result.syncStatus,
    lastAttemptedAt,
    lastSyncedAt: failed ? previous.lastSyncedAt : result.lastSyncedAt,
    liveCount: failed ? 0 : live.length,
    scraperNote: result.scraperNote ?? result.error,
  };
  return !failed;
}

export function mergeSingleBankSyncResult(
  result: SyncBankResult,
  dbPath = getDatabasePath(),
): CampaignDatabase {
  const db = readCampaignDatabase(dbPath);
  if (applySync(db, result)) db.updatedAt = result.lastSyncedAt ?? result.lastAttemptedAt;
  writeCampaignDatabase(db, dbPath);
  return db;
}

export function mergeAllBanksSyncResult(
  result: SyncAllResult,
  dbPath = getDatabasePath(),
): CampaignDatabase {
  const db = readCampaignDatabase(dbPath);
  let updated = false;
  for (const bank of result.results) {
    if (applySync(db, bank)) updated = true;
  }
  if (updated) db.updatedAt = result.completedAt;
  writeCampaignDatabase(db, dbPath);
  return db;
}

export function persistedSyncReport(result: SyncBankResult, db: CampaignDatabase): SyncBankResult {
  const bank = db.banks[result.bankId];
  const campaigns = db.campaigns.filter(c => c.bankId === result.bankId);
  return {
    ...result,
    ...bank,
    lastAttemptedAt: result.lastAttemptedAt,
    campaigns,
    totalCount: campaigns.length,
    snapshotCount: campaigns.filter(c => c.sourceType === 'verified_snapshot').length,
  };
}

export function getBanksInfo(db = readCampaignDatabase()): BankInfo[] {
  return BANKS.map((meta) => {
    const bankRecord = db.banks[meta.id] ?? {
      syncStatus: 'verified_snapshot' as const,
      lastSyncedAt: null,
      liveCount: 0,
    };
    const bankCampaigns = db.campaigns.filter((c) => c.bankId === meta.id);
    const liveCampaignCount = bankCampaigns.filter(
      (c) => c.sourceType === 'live_scraped',
    ).length;
    const clawbackCount = bankCampaigns.filter((c) => c.hasClawbackRisk).length;
    const avgRiskScore =
      bankCampaigns.length > 0
        ? Math.round(
            bankCampaigns.reduce((acc, c) => acc + c.riskScore, 0) /
              bankCampaigns.length,
          )
        : 0;

    return {
      ...meta,
      syncStatus: bankRecord.syncStatus,
      lastSyncedAt: bankRecord.lastSyncedAt,
      campaignCount: bankCampaigns.length,
      lastAttemptedAt: bankRecord.lastAttemptedAt,
      liveCount: Math.min(liveCampaignCount, bankRecord.liveCount),
      clawbackCount,
      avgRiskScore,
      scraperNote: bankRecord.scraperNote,
    };
  });
}

function hasCommitmentRestriction(campaign: Campaign): boolean {
  return (
    campaign.commitmentMonths !== null ||
    campaign.restrictions.some((r) => r.category === 'commitment')
  );
}

function parseSortableDate(dateStr?: string): number {
  if (!dateStr) return Number.POSITIVE_INFINITY;
  const ts = Date.parse(dateStr);
  return Number.isNaN(ts) ? Number.POSITIVE_INFINITY : ts;
}

export function queryCampaigns(
  params: CampaignQueryParams = {},
  db = readCampaignDatabase(),
): CampaignsResponse {
  const total = db.campaigns.length;
  let list = [...db.campaigns];

  if (params.bank && params.bank !== 'all') {
    const bankSet = new Set(
      String(params.bank)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );
    list = list.filter((c) => bankSet.has(c.bankId));
  }

  if (params.category && params.category !== 'all') {
    list = list.filter((c) => c.category === params.category);
  }

  if (params.riskLevel && params.riskLevel !== 'all') {
    list = list.filter((c) => c.riskLevel === params.riskLevel);
  }

  if (params.restriction && params.restriction !== 'all') {
    list = list.filter((c) =>
      c.restrictions.some((r) => r.category === params.restriction),
    );
  }

  if (params.clawbackOnly) {
    list = list.filter((c) => c.hasClawbackRisk);
  }

  if (params.noCommitment) {
    list = list.filter((c) => !hasCommitmentRestriction(c));
  }

  if (params.q && params.q.trim().length > 0) {
    const tokens = toTurkishLower(params.q.trim())
      .split(/\s+/)
      .filter(Boolean);

    list = list.filter((c) => {
      const bankMeta = BANK_MAP[c.bankId];
      const haystack = toTurkishLower(
        [
          c.title,
          c.shortSummary,
          c.rewardText,
          c.rawTermsText,
          c.participationMethod,
          c.cardBrands.join(' '),
          bankMeta?.name ?? '',
          bankMeta?.shortName ?? '',
          ...c.restrictions.map((r) => `${r.title} ${r.detail}`),
        ].join(' '),
      );
      return tokens.every((tok) => haystack.includes(tok));
    });
  }

  const sort = params.sort ?? 'risk_desc';
  list.sort((a, b) => {
    switch (sort) {
      case 'risk_asc':
        if (a.riskScore !== b.riskScore) return a.riskScore - b.riskScore;
        return (b.rewardAmountTL ?? 0) - (a.rewardAmountTL ?? 0);

      case 'reward_desc': {
        const diff = (b.rewardAmountTL ?? -1) - (a.rewardAmountTL ?? -1);
        if (diff !== 0) return diff;
        return b.riskScore - a.riskScore;
      }

      case 'return_desc': {
        const diff = (b.effectiveReturnPct ?? -1) - (a.effectiveReturnPct ?? -1);
        if (diff !== 0) return diff;
        return (b.rewardAmountTL ?? -1) - (a.rewardAmountTL ?? -1);
      }

      case 'newest': {
        const tsA = Date.parse(a.lastCheckedAt || '') || 0;
        const tsB = Date.parse(b.lastCheckedAt || '') || 0;
        if (tsB !== tsA) return tsB - tsA;
        return b.riskScore - a.riskScore;
      }

      case 'expiring_soon': {
        const dateDiff =
          parseSortableDate(a.endDate) - parseSortableDate(b.endDate);
        if (dateDiff) return dateDiff;
        const expA = a.bonusExpiryDays ?? Number.POSITIVE_INFINITY;
        const expB = b.bonusExpiryDays ?? Number.POSITIVE_INFINITY;
        if (expA !== expB) return expA - expB;
        return b.riskScore - a.riskScore;
      }

      case 'risk_desc':
      default: {
        if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
        const trapDiff = Number(Boolean(b.isFeaturedTrap)) - Number(Boolean(a.isFeaturedTrap));
        if (trapDiff !== 0) return trapDiff;
        const clawDiff = Number(b.hasClawbackRisk) - Number(a.hasClawbackRisk);
        if (clawDiff !== 0) return clawDiff;
        return (b.rewardAmountTL ?? 0) - (a.rewardAmountTL ?? 0);
      }
    }
  });

  return {
    total,
    filtered: list.length,
    updatedAt: db.updatedAt || null,
    campaigns: list,
  };
}

export function getCampaignById(
  id: string,
  db = readCampaignDatabase(),
): Campaign | null {
  return db.campaigns.find((c) => c.id === id) ?? null;
}

export function getOverviewStats(db = readCampaignDatabase()): OverviewStats {
  const campaigns = db.campaigns;
  const banks = getBanksInfo(db);

  const categoryCounts = {} as Record<CampaignCategory, number>;
  for (const cat of ALL_CAMPAIGN_CATEGORIES) {
    categoryCounts[cat] = 0;
  }

  const restrictionCounts = new Map<RestrictionCategory, number>();
  const liveCampaigns = banks.reduce((sum, b) => sum + b.liveCount, 0);
  let verifiedSnapshotCampaigns = 0;
  let clawbackCampaigns = 0;
  let commitmentCampaigns = 0;
  let criticalRiskCount = 0;
  let highRiskCount = 0;
  let mediumRiskCount = 0;
  let lowRiskCount = 0;
  let riskSum = 0;

  for (const c of campaigns) {
    if (c.sourceType === 'verified_snapshot') verifiedSnapshotCampaigns++;

    if (c.hasClawbackRisk) clawbackCampaigns++;
    if (hasCommitmentRestriction(c)) commitmentCampaigns++;

    if (c.riskLevel === 'critical') criticalRiskCount++;
    else if (c.riskLevel === 'high') highRiskCount++;
    else if (c.riskLevel === 'medium') mediumRiskCount++;
    else lowRiskCount++;

    riskSum += c.riskScore;

    if (c.category in categoryCounts) {
      categoryCounts[c.category]++;
    } else {
      categoryCounts.diger++;
    }

    const uniqueCats = new Set<RestrictionCategory>(
      c.restrictions.map((r) => r.category),
    );
    for (const rCat of uniqueCats) {
      restrictionCounts.set(rCat, (restrictionCounts.get(rCat) ?? 0) + 1);
    }
  }

  const topRestrictionCategories = Array.from(restrictionCounts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);

  const liveScrapedBanks = banks.filter(
    (b) => b.syncStatus === 'live_scraped' || b.syncStatus === 'partial',
  ).length;

  return {
    totalCampaigns: campaigns.length,
    totalBanks: BANKS.length,
    liveScrapedBanks,
    liveCampaigns,
    verifiedSnapshotCampaigns,
    clawbackCampaigns,
    commitmentCampaigns,
    criticalRiskCount,
    highRiskCount,
    mediumRiskCount,
    lowRiskCount,
    avgRiskScore:
      campaigns.length > 0 ? Math.round(riskSum / campaigns.length) : 0,
    topRestrictionCategories,
    categoryCounts,
    lastUpdatedAt: db.updatedAt || null,
  };
}
