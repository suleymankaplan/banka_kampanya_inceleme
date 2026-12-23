export type BankId =
  | 'garanti'
  | 'yapikredi'
  | 'isbank'
  | 'akbank'
  | 'qnb'
  | 'ziraat'
  | 'vakifbank'
  | 'halkbank'
  | 'denizbank'
  | 'teb';

export type BankSyncStatus =
  | 'live_scraped'
  | 'partial'
  | 'verified_snapshot'
  | 'error';

export interface BankMetadata {
  id: BankId;
  name: string;
  shortName: string;
  cardBrands: string[];
  brandColor: string;
  brandAccentColor: string;
  portalUrl: string;
  mobileApp: string;
}

export interface BankInfo extends BankMetadata {
  syncStatus: BankSyncStatus;
  lastSyncedAt: string | null;
  campaignCount: number;
  liveCount: number;
  clawbackCount: number;
  avgRiskScore: number;
  scraperNote?: string;
}

export type CampaignCategory =
  | 'fatura'
  | 'market'
  | 'akaryakit'
  | 'seyahat'
  | 'alisveris'
  | 'yeni_musteri'
  | 'yeme_icme'
  | 'saglik_egitim'
  | 'nakit_kredi'
  | 'diger';

export type RestrictionCategory =
  | 'clawback'
  | 'commitment'
  | 'expiry'
  | 'enrollment'
  | 'spend_threshold'
  | 'exclusions'
  | 'new_customer_only'
  | 'fee_interest'
  | 'channel_limit'
  | 'quota_cap';

export type RiskLevel = 'critical' | 'high' | 'medium' | 'low';

export interface Restriction {
  id: string;
  category: RestrictionCategory;
  severity: RiskLevel;
  title: string;
  detail: string;
  evidenceQuote?: string;
  numericValue?: number;
  unit?: string;
}

export interface HighlightSpan {
  start: number;
  end: number;
  severity: RiskLevel;
  category: RestrictionCategory;
  label: string;
}

export interface Campaign {
  id: string;
  bankId: BankId;
  title: string;
  shortSummary: string;
  rewardText: string;
  rewardAmountTL: number | null;
  minSpendTL: number | null;
  effectiveReturnPct: number | null;
  category: CampaignCategory;
  startDate?: string;
  endDate?: string;
  isOngoing?: boolean;
  officialUrl: string;
  cardBrands: string[];
  participationMethod: string;
  hasClawbackRisk: boolean;
  commitmentMonths: number | null;
  bonusExpiryDays: number | null;
  riskScore: number;
  riskLevel: RiskLevel;
  restrictions: Restriction[];
  checklist: string[];
  rawTermsText: string;
  highlightSpans: HighlightSpan[];
  sourceType: 'live_scraped' | 'verified_snapshot';
  lastCheckedAt: string;
  isFeaturedTrap?: boolean;
}

export interface BankDatabaseRecord {
  syncStatus: BankInfo['syncStatus'];
  lastSyncedAt: string | null;
  liveCount: number;
  scraperNote?: string;
}

export interface CampaignDatabase {
  updatedAt: string;
  banks: Record<BankId, BankDatabaseRecord>;
  campaigns: Campaign[];
}

export interface AnalyzeRequest {
  text?: string;
  url?: string;
  title?: string;
  bankId?: BankId;
}

export interface AnalyzeResponse {
  title: string;
  summary: string;
  riskScore: number;
  riskLevel: RiskLevel;
  hasClawbackRisk: boolean;
  commitmentMonths: number | null;
  bonusExpiryDays: number | null;
  rewardAmountTL: number | null;
  minSpendTL: number | null;
  effectiveReturnPct: number | null;
  restrictions: Restriction[];
  checklist: string[];
  highlightSpans: HighlightSpan[];
  rawText: string;
  fetchedFromUrl?: string;
}

export interface OverviewStats {
  totalCampaigns: number;
  totalBanks: number;
  liveScrapedBanks: number;
  liveCampaigns: number;
  verifiedSnapshotCampaigns: number;
  clawbackCampaigns: number;
  commitmentCampaigns: number;
  criticalRiskCount: number;
  highRiskCount: number;
  mediumRiskCount: number;
  lowRiskCount: number;
  avgRiskScore: number;
  topRestrictionCategories: Array<{
    category: RestrictionCategory;
    count: number;
  }>;
  categoryCounts: Record<CampaignCategory, number>;
  lastUpdatedAt: string | null;
}

export interface SyncBankResult {
  bankId: BankId;
  syncStatus: BankInfo['syncStatus'];
  liveCount: number;
  snapshotCount: number;
  totalCount: number;
  campaigns: Campaign[];
  lastSyncedAt: string;
  durationMs: number;
  scraperNote?: string;
  error?: string;
}

export interface SyncAllResult {
  startedAt: string;
  completedAt: string;
  durationMs: number;
  totalCampaigns: number;
  totalLiveCount: number;
  results: SyncBankResult[];
}

export interface BankScraperModule {
  syncAllBanks: () => Promise<SyncAllResult>;
  syncSingleBank: (bankId: BankId) => Promise<SyncBankResult>;
}

export type CampaignSortOption =
  | 'risk_desc'
  | 'risk_asc'
  | 'reward_desc'
  | 'return_desc'
  | 'newest'
  | 'expiring_soon';

export interface CampaignQueryParams {
  bank?: BankId | 'all';
  category?: CampaignCategory | 'all';
  riskLevel?: RiskLevel | 'all';
  restriction?: RestrictionCategory | 'all';
  clawbackOnly?: boolean;
  noCommitment?: boolean;
  q?: string;
  sort?: CampaignSortOption;
}

export interface CampaignsResponse {
  total: number;
  filtered: number;
  updatedAt: string | null;
  campaigns: Campaign[];
}

export interface BanksResponse {
  updatedAt: string | null;
  banks: BankInfo[];
}
