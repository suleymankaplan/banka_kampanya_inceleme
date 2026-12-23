import type {
  BankSyncStatus,
  Campaign,
  CampaignMetrics,
  CampaignCategory,
  Restriction,
  RestrictionCategory,
  RiskLevel,
} from '../../shared/types';

export interface RiskTheme {
  level: RiskLevel;
  badgeText: string;
  label: string;
  text: string;
  bg: string;
  border: string;
  bar: string;
  markBg: string;
  markBorder: string;
  dot: string;
}

export const RISK_THEMES: Record<RiskLevel, RiskTheme> = {
  critical: {
    level: 'critical',
    badgeText: 'KRİTİK',
    label: 'Kritik Risk',
    text: '#DC2626',
    bg: '#FEF2F2',
    border: '#FECACA',
    bar: '#DC2626',
    markBg: '#FEE2E2',
    markBorder: '#DC2626',
    dot: '#DC2626',
  },
  high: {
    level: 'high',
    badgeText: 'YÜKSEK',
    label: 'Yüksek Risk',
    text: '#D97706',
    bg: '#FFFBEB',
    border: '#FDE68A',
    bar: '#D97706',
    markBg: '#FEF3C7',
    markBorder: '#D97706',
    dot: '#D97706',
  },
  medium: {
    level: 'medium',
    badgeText: 'ORTA',
    label: 'Orta Risk',
    text: '#0284C7',
    bg: '#F0F9FF',
    border: '#BAE6FD',
    bar: '#0284C7',
    markBg: '#E0F2FE',
    markBorder: '#0284C7',
    dot: '#0284C7',
  },
  low: {
    level: 'low',
    badgeText: 'DÜŞÜK',
    label: 'Düşük Risk',
    text: '#059669',
    bg: '#ECFDF5',
    border: '#A7F3D0',
    bar: '#059669',
    markBg: '#D1FAE5',
    markBorder: '#059669',
    dot: '#059669',
  },
};

export function getRiskTheme(level: RiskLevel): RiskTheme {
  return RISK_THEMES[level] ?? RISK_THEMES.medium;
}

export const SEVERITY_RANK: Record<RiskLevel, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const RESTRICTION_PRIORITY: Record<RestrictionCategory, number> = {
  clawback: 100,
  commitment: 90,
  expiry: 75,
  fee_interest: 70,
  new_customer_only: 65,
  quota_cap: 60,
  enrollment: 50,
  spend_threshold: 45,
  channel_limit: 40,
  exclusions: 30,
};

export function sortRestrictionsByImpact(restrictions: Restriction[]): Restriction[] {
  return [...restrictions].sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    return (
      (RESTRICTION_PRIORITY[b.category] ?? 0) -
      (RESTRICTION_PRIORITY[a.category] ?? 0)
    );
  });
}

export const COMPACT_CATEGORY_LABELS: Record<CampaignCategory, string> = {
  fatura: 'Fatura',
  market: 'Market',
  akaryakit: 'Akaryakıt',
  alisveris: 'Alışveriş',
  seyahat: 'Seyahat',
  yeni_musteri: 'Yeni Müşteri',
  nakit_kredi: 'Nakit & Kredi',
  yeme_icme: 'Yeme-İçme',
  saglik_egitim: 'Sağlık & Eğitim',
  diger: 'Diğer',
};

export const FILTER_CATEGORIES: readonly CampaignCategory[] = [
  'fatura',
  'market',
  'akaryakit',
  'alisveris',
  'seyahat',
  'yeni_musteri',
  'nakit_kredi',
  'yeme_icme',
  'saglik_egitim',
];

const trNumberFormatter = new Intl.NumberFormat('tr-TR', {
  maximumFractionDigits: 0,
});

const trPercentFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

const trDateFormatter = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const trDateTimeFormatter = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatTL(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return '—';
  }
  return `${trNumberFormatter.format(amount)} TL`;
}

export function formatPercent(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) {
    return '—';
  }
  return `%${trPercentFormatter.format(pct)}`;
}

export function formatDateTR(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) {
    return dateStr;
  }
  return trDateFormatter.format(new Date(parsed));
}

export function formatDateTimeTR(dateStr?: string | null): string {
  if (!dateStr) return 'Henüz taranmadı';
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return dateStr;
  return trDateTimeFormatter.format(new Date(parsed));
}

export function formatRelativeTimeTR(dateStr?: string | null): string {
  if (!dateStr) return 'Henüz taranmadı';
  const ts = Date.parse(dateStr);
  if (Number.isNaN(ts)) return dateStr;

  const diffMs = Date.now() - ts;
  if (diffMs < 0) return formatDateTimeTR(dateStr);

  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Az önce';
  if (minutes < 60) return `${minutes} dk önce`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} sa önce`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} gün önce`;
  return formatDateTR(dateStr);
}

type Commitment = Pick<Campaign, 'commitmentMonths' | 'restrictions'>;

export function hasCommitment(item: Commitment): boolean {
  return item.commitmentMonths !== null || item.restrictions.some(r => r.category === 'commitment');
}

export function formatSpend(item: CampaignMetrics): string {
  const { minSpendTL, transactionCount, perTransactionTL } = item;
  const total = formatTL(minSpendTL);
  return transactionCount && perTransactionTL
    ? total + ' (' + transactionCount + ' × ' + formatTL(perTransactionTL) + ')'
    : total;
}

export function formatCommitmentLabel(item: Commitment): string {
  const months = item.commitmentMonths;
  if (!months && hasCommitment(item)) return 'Taahhüt var, süre belirsiz';
  if (!months || months <= 0) return 'Taahhüt Yok';
  if (months === 12) return '12 Ay (1 Yıl)';
  if (months === 24) return '24 Ay (2 Yıl)';
  return `${months} Ay`;
}

export function formatExpiryLabel(days: number | null | undefined): string {
  if (!days || days <= 0) return 'Standart / Belirtilmemiş';
  return `${days} Gün İçinde Harcanmalı`;
}

export function formatDeadlineLabel(campaign: Campaign): string {
  if (campaign.endDate) {
    return `Son: ${formatDateTR(campaign.endDate)}`;
  }
  if (campaign.isOngoing) {
    return 'Devam Ediyor';
  }
  return 'Bitiş tarihi belirtilmemiş';
}

export function getSyncStatusMeta(status: BankSyncStatus): {
  label: string;
  bg: string;
  text: string;
  border: string;
  dot: string;
} {
  switch (status) {
    case 'live_scraped':
      return {
        label: 'Canlı Çekildi',
        bg: '#ECFDF5',
        text: '#047857',
        border: '#A7F3D0',
        dot: '#059669',
      };
    case 'partial':
      return {
        label: 'Kısmi Canlı',
        bg: '#F0F9FF',
        text: '#0369A1',
        border: '#BAE6FD',
        dot: '#0284C7',
      };
    case 'error':
      return {
        label: 'Tarama başarısız',
        bg: '#FEF2F2',
        text: '#B91C1C',
        border: '#FECACA',
        dot: '#DC2626',
      };
    case 'verified_snapshot':
    default:
      return {
        label: 'Doğrulanmış',
        bg: '#F8FAFC',
        text: '#475569',
        border: '#CBD5E1',
        dot: '#64748B',
      };
  }
}

export function getRestrictionPillLabel(r: Restriction): string {
  if (r.category === 'clawback') return 'Geri Alma Riski';
  if (r.category === 'commitment') {
    if (r.numericValue && r.unit) {
      return `${r.numericValue} ${r.unit} Taahhüt`;
    }
    return 'Taahhüt Şartı';
  }
  if (r.category === 'expiry') {
    if (r.numericValue && r.unit) {
      return `${r.numericValue} ${r.unit} Puan Ömrü`;
    }
    return 'Puan Silinir';
  }
  if (r.category === 'enrollment') return 'Ön Katılım Zorunlu';
  if (r.category === 'new_customer_only') return 'Yeni Müşteri';
  if (r.category === 'quota_cap') return 'Kontenjan Sınırlı';
  if (r.category === 'fee_interest') return 'Ek Ücret / Aidat';
  if (r.category === 'channel_limit') return 'Kanal / POS Kısıtı';
  if (r.category === 'spend_threshold') return 'Harcama Eşiği';
  if (r.category === 'exclusions') return 'Kart/Sektör Hariç';
  return r.title;
}

export function selectFeaturedTrapCampaign(campaigns: Campaign[]): Campaign | null {
  if (campaigns.length === 0) return null;

  // 1. Prioritize Garanti BBVA Automatic Bill Payment trap (1-year retention + clawback)
  const garantiBillTrap = campaigns.find(
    (c) =>
      c.bankId === 'garanti' &&
      c.category === 'fatura' &&
      c.hasClawbackRisk &&
      (c.commitmentMonths ?? 0) >= 12,
  );
  if (garantiBillTrap) return garantiBillTrap;

  // 2. Any featured trap from Garanti BBVA
  const garantiFeatured = campaigns.find(
    (c) => c.bankId === 'garanti' && c.isFeaturedTrap,
  );
  if (garantiFeatured) return garantiFeatured;

  // 3. Any featured trap with highest risk score
  const featured = campaigns
    .filter((c) => c.isFeaturedTrap)
    .sort((a, b) => b.riskScore - a.riskScore);
  if (featured.length > 0) return featured[0];

  // 4. Highest risk campaign with clawback + commitment
  const clawbackCommitment = campaigns
    .filter((c) => c.hasClawbackRisk && (c.commitmentMonths ?? 0) > 0)
    .sort((a, b) => b.riskScore - a.riskScore);
  if (clawbackCommitment.length > 0) return clawbackCommitment[0];

  // 5. Highest risk campaign overall
  return [...campaigns].sort((a, b) => b.riskScore - a.riskScore)[0] ?? null;
}
