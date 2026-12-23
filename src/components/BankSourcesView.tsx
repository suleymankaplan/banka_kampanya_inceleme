import {
  AlertCircle,
  ArrowRight,
  Building2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import type { BankId, BankInfo } from '../../shared/types';
import {
  formatDateTimeTR,
  formatRelativeTimeTR,
  getSyncStatusMeta,
} from '../lib/format';
import { BankBadge } from './BankBadge';

interface BankSourcesViewProps {
  banks: BankInfo[];
  updatedAt: string | null;
  isLoading: boolean;
  isSyncingAll: boolean;
  syncingBankIds: Record<string, boolean>;
  onSyncAll: () => void;
  onSyncBank: (bankId: BankId) => void;
  onFilterByBank: (bankId: BankId) => void;
}

export function BankSourcesView({
  banks,
  updatedAt,
  isLoading,
  isSyncingAll,
  syncingBankIds,
  onSyncAll,
  onSyncBank,
  onFilterByBank,
}: BankSourcesViewProps) {
  const liveBanksCount = banks.filter(
    (b) => b.syncStatus === 'live_scraped' || b.syncStatus === 'partial',
  ).length;
  const totalCampaigns = banks.reduce((sum, b) => sum + b.campaignCount, 0);
  const totalClawback = banks.reduce((sum, b) => sum + b.clawbackCount, 0);

  return (
    <div className="space-y-6">
      {/* Header + Sync All CTA */}
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-600">
            <Building2 className="h-3.5 w-3.5 text-slate-900" />
            10 Büyük Türk Bankası Veri Kaynakları
          </span>
          <h1 className="mt-2.5 font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Banka Kaynakları &amp; Canlı Senkronizasyon
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Her bankanın resmi kampanya portalı canlı taranır; bot koruması (WAF) uygulayan portallar tarihli arşiv kayıtlarıyla desteklenir.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span>
              Son genel güncelleme:{' '}
              <strong className="font-mono-num text-slate-800">
                {formatDateTimeTR(updatedAt)}
              </strong>
            </span>
            <span>•</span>
            <span>
              Canlı kaynak:{' '}
              <strong className="font-mono-num text-emerald-700">
                {liveBanksCount}/{banks.length} banka
              </strong>
            </span>
            <span>•</span>
            <span>
              Toplam:{' '}
              <strong className="font-mono-num text-slate-800">{totalCampaigns}</strong>{' '}
              kampanya ({totalClawback} geri alım riskli)
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onSyncAll}
          disabled={isSyncingAll || Object.keys(syncingBankIds).length > 0}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSyncingAll ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Tüm Bankalar Taranıyor...
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4" />
              Tüm Bankaları Şimdi Tara
            </>
          )}
        </button>
      </div>

      {/* Loading Skeleton */}
      {isLoading && banks.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-56 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="flex items-center gap-3">
                <div className="h-12 w-12 rounded-xl bg-slate-100" />
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-40 rounded bg-slate-100" />
                  <div className="h-3 w-56 rounded bg-slate-100" />
                </div>
              </div>
              <div className="mt-5 grid grid-cols-4 gap-2">
                <div className="h-14 rounded-lg bg-slate-100" />
                <div className="h-14 rounded-lg bg-slate-100" />
                <div className="h-14 rounded-lg bg-slate-100" />
                <div className="h-14 rounded-lg bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {banks.map((bank) => {
            const statusMeta = getSyncStatusMeta(bank.syncStatus);
            const isBankSyncing = isSyncingAll || Boolean(syncingBankIds[bank.id]);
            return (
              <article
                key={bank.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs transition-colors hover:border-slate-300"
              >
                <div>
                  {/* Top Row: Brand Badge + Name + Status */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <BankBadge bankId={bank.id} size="lg" />
                      <div className="min-w-0">
                        <h2 className="truncate font-display text-base font-extrabold text-slate-900">
                          {bank.name}
                        </h2>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {bank.cardBrands.slice(0, 3).map((brand) => (
                            <span
                              key={brand}
                              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600"
                            >
                              {brand}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <span
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold"
                      style={{
                        backgroundColor: statusMeta.bg,
                        color: statusMeta.text,
                        borderColor: statusMeta.border,
                      }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: statusMeta.dot }}
                      />
                      {statusMeta.label}
                    </span>
                  </div>

                  {/* Mobile App & Last Synced */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Smartphone className="h-3.5 w-3.5 text-slate-400" />
                      {bank.mobileApp}
                    </span>
                    <span
                      className="font-mono-num text-[11px]"
                      title={bank.lastSyncedAt ?? undefined}
                    >
                      Son başarılı tarama {formatRelativeTimeTR(bank.lastSyncedAt)}
                      {bank.lastAttemptedAt && bank.lastAttemptedAt !== bank.lastSyncedAt &&
                        ' • Son deneme ' + formatRelativeTimeTR(bank.lastAttemptedAt)}
                    </span>
                  </div>

                  {/* 4 Compact Metrics */}
                  <div className="mt-4 grid grid-cols-4 gap-2">
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2">
                      <span className="block text-[10px] font-semibold text-slate-500 uppercase">
                        Kampanya
                      </span>
                      <span className="mt-0.5 block font-mono-num text-base font-bold text-slate-900">
                        {bank.campaignCount}
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2">
                      <span className="block text-[10px] font-semibold text-slate-500 uppercase">
                        Canlı
                      </span>
                      <span className="mt-0.5 block font-mono-num text-base font-bold text-emerald-700">
                        {bank.liveCount}
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2">
                      <span className="block text-[10px] font-semibold text-slate-500 uppercase">
                        Geri Alım
                      </span>
                      <span
                        className={`mt-0.5 block font-mono-num text-base font-bold ${
                          bank.clawbackCount > 0 ? 'text-red-600' : 'text-slate-700'
                        }`}
                      >
                        {bank.clawbackCount}
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-2.5 py-2">
                      <span className="block text-[10px] font-semibold text-slate-500 uppercase">
                        Ort. Risk
                      </span>
                      <span
                        className={`mt-0.5 block font-mono-num text-base font-bold ${
                          bank.avgRiskScore >= 70
                            ? 'text-red-600'
                            : bank.avgRiskScore >= 45
                              ? 'text-amber-600'
                              : 'text-slate-800'
                        }`}
                      >
                        {bank.avgRiskScore}
                      </span>
                    </div>
                  </div>

                  {/* Scraper Note */}
                  {bank.scraperNote && (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>{bank.scraperNote}</span>
                    </div>
                  )}
                </div>

                {/* Footer Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSyncBank(bank.id)}
                      disabled={isBankSyncing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isBankSyncing ? 'animate-spin' : ''}`}
                      />
                      {isBankSyncing ? 'Taranıyor...' : 'Yenile'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onFilterByBank(bank.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
                    >
                      Kampanyaları Gör
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <a
                    href={bank.portalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 transition-colors hover:text-slate-900"
                  >
                    Resmi Portal
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
