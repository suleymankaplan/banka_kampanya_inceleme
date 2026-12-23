import {
  AlertOctagon,
  ArrowUpDown,
  Building2,
  CalendarClock,
  FileSearch,
  FilterX,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { BANKS } from '../../shared/banks';
import type {
  BankId,
  BankInfo,
  Campaign,
  CampaignCategory,
  CampaignSortOption,
  OverviewStats,
  RiskLevel,
} from '../../shared/types';
import { COMPACT_CATEGORY_LABELS, FILTER_CATEGORIES } from '../lib/format';
import { CampaignCard } from './CampaignCard';
import { FeaturedTrapSpotlight } from './FeaturedTrapSpotlight';

export interface ExplorerFilters {
  q: string;
  bank: BankId | 'all';
  category: CampaignCategory | 'all';
  riskLevel: RiskLevel | 'all';
  clawbackOnly: boolean;
  noCommitment: boolean;
  sort: CampaignSortOption;
}

interface ExplorerViewProps {
  campaigns: Campaign[];
  totalCount: number;
  featuredTrap: Campaign | null;
  stats: OverviewStats | null;
  banks: BankInfo[];
  filters: ExplorerFilters;
  isLoading: boolean;
  error: string | null;
  comparedIds: Set<string>;
  onFiltersChange: (patch: Partial<ExplorerFilters>) => void;
  onResetFilters: () => void;
  onInspectCampaign: (campaign: Campaign) => void;
  onToggleCompare: (campaign: Campaign) => void;
  onRetry: () => void;
  onGoToSources: () => void;
}

const SEARCH_SUGGESTIONS = [
  'geri alınır',
  '1 yıl',
  'fatura',
  'puan silinir',
  'ilk kez',
  'akaryakıt',
] as const;

const RISK_OPTIONS: Array<{ value: RiskLevel | 'all'; label: string }> = [
  { value: 'all', label: 'Tümü' },
  { value: 'critical', label: 'Kritik' },
  { value: 'high', label: 'Yüksek' },
  { value: 'medium', label: 'Orta' },
  { value: 'low', label: 'Düşük' },
];

const SORT_OPTIONS: Array<{ value: CampaignSortOption; label: string }> = [
  { value: 'risk_desc', label: 'En Yüksek Risk' },
  { value: 'risk_asc', label: 'En Düşük Risk' },
  { value: 'reward_desc', label: 'En Yüksek Ödül' },
  { value: 'return_desc', label: 'En Yüksek Efektif Kazanç' },
  { value: 'expiring_soon', label: 'Son Tarihi Yaklaşanlar' },
];

export function ExplorerView({
  campaigns,
  totalCount,
  featuredTrap,
  stats,
  banks,
  filters,
  isLoading,
  error,
  comparedIds,
  onFiltersChange,
  onResetFilters,
  onInspectCampaign,
  onToggleCompare,
  onRetry,
  onGoToSources,
}: ExplorerViewProps) {
  const bankCountMap = new Map<BankId, number>(
    banks.map((b) => [b.id, b.campaignCount]),
  );

  const hasActiveFilters =
    filters.q.trim().length > 0 ||
    filters.bank !== 'all' ||
    filters.category !== 'all' ||
    filters.riskLevel !== 'all' ||
    filters.clawbackOnly ||
    filters.noCommitment;

  const hasDigerCategory = (stats?.categoryCounts?.diger ?? 0) > 0;

  return (
    <div className="space-y-6">
      {/* Hero & Live Search */}
      <section className="rounded-2xl border border-slate-200 bg-white px-5 py-6 shadow-2xs sm:px-8 sm:py-8">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
            <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
            Türkiye’nin 10 Büyük Bankası • Otomatik İnce Yazı Taraması
          </div>

          <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-4xl sm:leading-[1.15]">
            Banka kampanyalarındaki küçük yazıları sizin yerinize okuyoruz
          </h1>

          <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-[15px]">
            Otomatik fatura talimatındaki 1 yıl geri alım tuzağından, 10 günde silinen puanlara kadar tüm gizli kısıtlılıkları tek ekranda görün.
          </p>
        </div>

        {/* Live Search Input */}
        <div className="mt-5 max-w-3xl">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 h-4.5 w-4.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={filters.q}
              onChange={(e) => onFiltersChange({ q: e.target.value })}
              placeholder="Kampanya, banka, ödül veya kısıtlılık ara (örn: geri alınır, 1 yıl, fatura, Garanti)..."
              aria-label="Kampanya ve ince yazı ara"
              className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50/50 pr-10 pl-11 text-sm text-slate-900 shadow-2xs transition-colors placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
            {filters.q && (
              <button
                type="button"
                onClick={() => onFiltersChange({ q: '' })}
                aria-label="Aramayı temizle"
                className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Clickable Search Suggestion Chips */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-slate-500">Hızlı arama:</span>
            {SEARCH_SUGGESTIONS.map((term) => {
              const isSelected = filters.q.trim().toLowerCase() === term.toLowerCase();
              return (
                <button
                  key={term}
                  type="button"
                  onClick={() =>
                    onFiltersChange({ q: isSelected ? '' : term })
                  }
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  {term}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4-Card Overview Stats Strip */}
      <section aria-label="Genel istatistikler" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Toplam Kampanya</span>
            <FileSearch className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-2 font-mono-num text-2xl font-bold text-slate-900 sm:text-3xl">
            {stats ? stats.totalCampaigns : '—'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {stats
              ? [
                  stats.liveCampaigns + ' canlı',
                  stats.verifiedSnapshotCampaigns + ' arşiv',
                  stats.totalCampaigns > stats.liveCampaigns + stats.verifiedSnapshotCampaigns
                    ? (stats.totalCampaigns - stats.liveCampaigns - stats.verifiedSnapshotCampaigns) + ' önceki taramadan'
                    : null,
                ].filter(Boolean).join(' • ')
              : 'Yükleniyor...'}
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            onFiltersChange({ clawbackOnly: !filters.clawbackOnly })
          }
          className={`rounded-2xl border p-4 text-left shadow-2xs transition-all ${
            filters.clawbackOnly
              ? 'border-red-400 bg-red-50/70 ring-1 ring-red-300'
              : 'border-slate-200 bg-white hover:border-red-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-red-700">
              Geri Alma (Clawback) Riskli
            </span>
            <AlertOctagon className="h-4 w-4 text-red-600" />
          </div>
          <p className="mt-2 font-mono-num text-2xl font-bold text-red-600 sm:text-3xl">
            {stats ? stats.clawbackCampaigns : '—'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            İptalde bonus geri alınanlar (filtrelemek için tıkla)
          </p>
        </button>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-700">Uzun Taahhütlü</span>
            <CalendarClock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono-num text-2xl font-bold text-amber-600 sm:text-3xl">
            {stats ? stats.commitmentCampaigns : '—'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Açık kalma / süre şartı içeren kampanyalar
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToSources}
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-2xs transition-colors hover:border-slate-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              Kapsanan Büyük Banka
            </span>
            <Building2 className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-2 font-mono-num text-2xl font-bold text-slate-900 sm:text-3xl">
            {stats ? stats.totalBanks : 10}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {stats
              ? `${stats.liveScrapedBanks} canlı tarama aktif • Kaynakları gör →`
              : 'Kaynak durumunu incele →'}
          </p>
        </button>
      </section>

      {/* Featured Trap Spotlight (shown on default explorer view) */}
      {featuredTrap && !hasActiveFilters && (
        <FeaturedTrapSpotlight
          campaign={featuredTrap}
          isCompared={comparedIds.has(featuredTrap.id)}
          onInspect={onInspectCampaign}
          onToggleCompare={onToggleCompare}
        />
      )}

      {/* 10-Bank Horizontal Filter Strip */}
      <section aria-label="Banka filtresi" className="space-y-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1.5 scrollbar-subtle">
          <button
            type="button"
            onClick={() => onFiltersChange({ bank: 'all' })}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all ${
              filters.bank === 'all'
                ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <span>Tüm Bankalar</span>
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono-num text-[11px] font-bold ${
                filters.bank === 'all'
                  ? 'bg-white/15 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {stats?.totalCampaigns ?? totalCount}
            </span>
          </button>

          {BANKS.map((bank) => {
            const isSelected = filters.bank === bank.id;
            const count = bankCountMap.get(bank.id) ?? 0;
            return (
              <button
                key={bank.id}
                type="button"
                onClick={() =>
                  onFiltersChange({ bank: isSelected ? 'all' : bank.id })
                }
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                  isSelected
                    ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10"
                  style={{ backgroundColor: bank.brandColor }}
                />
                <span>{bank.shortName}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono-num text-[10px] font-bold ${
                    isSelected
                      ? 'bg-white/15 text-white'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Category Pills + Trap Filters + Risk + Sort Panel */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3.5">
          {/* Category Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onFiltersChange({ category: 'all' })}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                filters.category === 'all'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:bg-white hover:text-slate-900'
              }`}
            >
              Tümü
            </button>
            {[
              ...FILTER_CATEGORIES,
              ...(hasDigerCategory ? (['diger'] as const) : []),
            ].map((cat) => {
              const isSelected = filters.category === cat;
              const catCount = stats?.categoryCounts?.[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() =>
                    onFiltersChange({ category: isSelected ? 'all' : cat })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  <span>{COMPACT_CATEGORY_LABELS[cat]}</span>
                  {typeof catCount === 'number' && catCount > 0 && (
                    <span
                      className={`font-mono-num text-[10px] ${
                        isSelected ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {catCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="h-px bg-slate-100" />

          {/* Trap Toggles + Risk Level + Sort */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {/* Clawback Only Toggle */}
              <button
                type="button"
                aria-pressed={filters.clawbackOnly}
                onClick={() =>
                  onFiltersChange({ clawbackOnly: !filters.clawbackOnly })
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filters.clawbackOnly
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <AlertOctagon className="h-3.5 w-3.5" />
                Sadece Geri Alma (Clawback) Riskli
              </button>

              {/* No Commitment Toggle */}
              <button
                type="button"
                aria-pressed={filters.noCommitment}
                onClick={() =>
                  onFiltersChange({ noCommitment: !filters.noCommitment })
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filters.noCommitment
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Taahhütsüz Kampanyalar
              </button>

              {/* Risk Level Segmented Control */}
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <span className="hidden items-center gap-1 px-2 text-[11px] font-semibold text-slate-500 xl:inline-flex">
                  <SlidersHorizontal className="h-3 w-3" />
                  Risk:
                </span>
                {RISK_OPTIONS.map((opt) => {
                  const isActive = filters.riskLevel === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onFiltersChange({ riskLevel: opt.value })}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'bg-white text-slate-900 shadow-2xs ring-1 ring-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sort Dropdown */}
            <div className="flex items-center gap-2 ml-auto">
              <label
                htmlFor="campaign-sort"
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                Sırala:
              </label>
              <select
                id="campaign-sort"
                value={filters.sort}
                onChange={(e) =>
                  onFiltersChange({ sort: e.target.value as CampaignSortOption })
                }
                className="h-8.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-slate-400 focus:outline-none"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Results Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          <strong className="font-mono-num font-bold text-slate-900">
            {campaigns.length}
          </strong>{' '}
          {hasActiveFilters && totalCount > 0 ? `/ ${totalCount} ` : ''}
          kampanya listeleniyor
        </p>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <FilterX className="h-3.5 w-3.5" />
            Filtreleri Temizle
          </button>
        )}
      </div>

      {/* API Error State */}
      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50/70 p-6 text-center">
          <p className="font-display text-base font-bold text-red-900">
            Kampanyalar yüklenirken bir sorun oluştu
          </p>
          <p className="mt-1 text-sm text-red-700">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Tekrar Dene
          </button>
        </div>
      )}

      {/* Loading Skeleton Grid */}
      {isLoading && campaigns.length === 0 && !error && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="flex h-[360px] animate-pulse flex-col rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-slate-100" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-28 rounded bg-slate-100" />
                  <div className="h-3 w-36 rounded bg-slate-100" />
                </div>
              </div>
              <div className="mt-4 h-5 w-4/5 rounded bg-slate-100" />
              <div className="mt-2 h-4 w-3/5 rounded bg-slate-100" />
              <div className="mt-4 h-16 rounded-xl bg-slate-100" />
              <div className="mt-4 h-5 w-32 rounded bg-slate-100" />
              <div className="mt-2 h-2 w-full rounded-full bg-slate-100" />
              <div className="mt-4 flex gap-2">
                <div className="h-6 w-24 rounded-md bg-slate-100" />
                <div className="h-6 w-24 rounded-md bg-slate-100" />
              </div>
              <div className="mt-auto h-9 w-36 rounded-lg bg-slate-100" />
            </div>
          ))}
        </div>
      )}

      {/* Empty States */}
      {!isLoading && !error && campaigns.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-2xs">
          <FileSearch className="mx-auto h-10 w-10 text-slate-400" />
          <h3 className="mt-3 font-display text-base font-extrabold text-slate-900">
            {hasActiveFilters
              ? 'Filtrelerinize uygun kampanya bulunamadı'
              : 'Henüz kayıtlı kampanya bulunmuyor'}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            {hasActiveFilters
              ? 'Arama teriminizi değiştirerek veya seçili risk/banka filtrelerini kaldırarak daha fazla kampanya görüntüleyebilirsiniz.'
              : 'Banka kaynaklarından canlı tarama başlatarak 10 büyük bankanın güncel kampanyalarını hemen çekebilirsiniz.'}
          </p>
          <div className="mt-5 flex justify-center gap-2.5">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <FilterX className="h-4 w-4" />
                Tüm Filtreleri Temizle
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoToSources}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <RefreshCw className="h-4 w-4" />
                Banka Kaynaklarına Git
              </button>
            )}
          </div>
        </div>
      )}

      {/* Responsive 1 / 2 / 3 Column Campaign Cards Grid */}
      {!error && campaigns.length > 0 && (
        <div
          className={`grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 transition-opacity ${
            isLoading ? 'opacity-65' : 'opacity-100'
          }`}
        >
          {campaigns.map((campaign) => (
            <CampaignCard
              key={campaign.id}
              campaign={campaign}
              isCompared={comparedIds.has(campaign.id)}
              onInspect={onInspectCampaign}
              onToggleCompare={onToggleCompare}
            />
          ))}
        </div>
      )}
    </div>
  );
}
