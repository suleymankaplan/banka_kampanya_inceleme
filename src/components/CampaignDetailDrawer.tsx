import {
  AlertOctagon,
  CalendarClock,
  Check,
  CheckCircle2,
  ExternalLink,
  GitCompareArrows,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  BANK_MAP,
  CAMPAIGN_CATEGORY_LABELS,
  RESTRICTION_CATEGORY_META,
} from '../../shared/banks';
import type { Campaign } from '../../shared/types';
import {
  formatCommitmentLabel,
  hasCommitment,
  formatDeadlineLabel,
  formatDateTR,
  formatExpiryLabel,
  formatPercent,
  formatRelativeTimeTR,
  formatTL,
  formatSpend,
  getRiskTheme,
  sortRestrictionsByImpact,
} from '../lib/format';
import { BankBadge } from './BankBadge';
import { HighlightedTerms } from './HighlightedTerms';
import { RestrictionIcon, RiskGauge } from './RiskGauge';

interface CampaignDetailDrawerProps {
  campaign: Campaign | null;
  isCompared: boolean;
  onClose: () => void;
  onToggleCompare: (campaign: Campaign) => void;
}

export function CampaignDetailDrawer({
  campaign,
  isCompared,
  onClose,
  onToggleCompare,
}: CampaignDetailDrawerProps) {
  // Store checked checklist indices per campaign ID
  const [checkedMap, setCheckedMap] = useState<Record<string, Record<number, boolean>>>({});

  // ESC key handler & clean scroll lock
  useEffect(() => {
    if (!campaign) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [campaign, onClose]);

  const sortedRestrictions = useMemo(
    () => (campaign ? sortRestrictionsByImpact(campaign.restrictions) : []),
    [campaign],
  );

  if (!campaign) return null;

  const bank = BANK_MAP[campaign.bankId];
  const checkedForCampaign = checkedMap[campaign.id] ?? {};
  const checklistTotal = campaign.checklist.length;
  const checklistDone = campaign.checklist.reduce(
    (sum, _, idx) => sum + (checkedForCampaign[idx] ? 1 : 0),
    0,
  );
  const checklistPct =
    checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : 0;

  const toggleCheckItem = (idx: number) => {
    setCheckedMap((prev) => ({
      ...prev,
      [campaign.id]: {
        ...(prev[campaign.id] ?? {}),
        [idx]: !prev[campaign.id]?.[idx],
      },
    }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-campaign-title"
    >
      {/* Backdrop */}
      <div
        className="animate-fade-in fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]"
        onClick={onClose}
      />

      {/* Slide-Over Panel */}
      <div className="animate-slide-in-right relative z-10 flex h-full w-full max-w-2xl flex-col bg-[#F7F8FA] shadow-2xl">
        {/* Sticky Top Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <BankBadge bankId={campaign.bankId} size="sm" showName />
              <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                {CAMPAIGN_CATEGORY_LABELS[campaign.category]}
              </span>
              {campaign.sourceType === 'live_scraped' ? (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  Canlı Çekildi
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
                  <ShieldCheck className="h-3 w-3 text-slate-500" />
                  Doğrulanmış
                </span>
              )}
            </div>
            <h2
              id="drawer-campaign-title"
              className="mt-2.5 font-display text-lg font-extrabold leading-snug text-slate-900 sm:text-xl"
            >
              {campaign.title}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Son kontrol: {formatRelativeTimeTR(campaign.lastCheckedAt)} • Kampanya Röntgeni
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Röntgeni kapat"
            className="shrink-0 rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6 scrollbar-subtle">
          {/* High-Visibility Red Clawback / Commitment Alert Banner */}
          {(campaign.hasClawbackRisk || hasCommitment(campaign)) && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white">
                  <AlertOctagon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-extrabold text-red-900">
                    {hasCommitment(campaign) && !campaign.commitmentMonths
                      ? (campaign.hasClawbackRisk ? 'Taahhüt ve geri alım riski' : 'Taahhüt süresi belirtilmemiş')
                      : campaign.hasClawbackRisk && campaign.commitmentMonths
                      ? `Kritik Uyarı: ${formatCommitmentLabel(campaign)} Taahhüt & Ödül Geri Alım (Clawback) Riski`
                      : campaign.hasClawbackRisk
                        ? 'Kritik Uyarı: Verilen Ödül / Bonus Geri Alınabilir (Clawback)'
                        : `Dikkat: ${formatCommitmentLabel(campaign)} Açık Kalma Taahhüdü`}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-red-800">
                    {hasCommitment(campaign) && !campaign.commitmentMonths
                      ? 'Açık kalma veya ödeme şartının ne kadar sürdüğünü bankadan teyit edin.'
                      : campaign.hasClawbackRisk && campaign.commitmentMonths
                      ? `Bu kampanyada verilen ödülü korumak için ilgili talimatı veya ürünü en az ${campaign.commitmentMonths} ay boyunca iptal etmeden aktif tutmanız gerekiyor. Erken iptal durumunda kazandığınız bonus/puan karta borç olarak geri yansıtılır.`
                      : campaign.hasClawbackRisk
                        ? 'İşlem iptali, ürün iadesi veya kampanya şartlarının bozulması halinde kazanılan ödül/puan tutarı bankanız tarafından geri alınabilir ya da kart ekstrenize borç yazılabilir.'
                        : `Kampanya kapsamında en az ${campaign.commitmentMonths} ay boyunca açık kalma / devamlılık şartı bulunuyor.`}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Risk Gauge & Plain-Turkish Summary */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <RiskGauge
              score={campaign.riskScore}
              level={campaign.riskLevel}
              size="lg"
              showDescription
            />
            <p className="mt-3 text-sm leading-relaxed text-slate-700">
              {campaign.shortSummary}
            </p>
          </div>

          {/* 8-Tile Key Facts Grid */}
          <section aria-label="Kampanya temel bilgileri">
            <h3 className="mb-2.5 font-display text-xs font-extrabold tracking-wider text-slate-500 uppercase">
              Temel Kampanya Verileri
            </h3>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="block text-[11px] font-medium text-slate-500">Ödül</span>
                <span className="mt-1 block font-mono-num text-sm font-bold text-slate-900">
                  {campaign.rewardText || formatTL(campaign.rewardAmountTL)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="block text-[11px] font-medium text-slate-500">
                  Min. Harcama
                </span>
                <span className="mt-1 block font-mono-num text-sm font-bold text-slate-900">
                  {campaign.minSpendTL !== null
                    ? formatSpend(campaign)
                    : 'Koşula Bağlı'}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="block text-[11px] font-medium text-slate-500">
                  Efektif Kazanç
                </span>
                <span className="mt-1 block font-mono-num text-sm font-bold text-emerald-700">
                  {formatPercent(campaign.effectiveReturnPct)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="block text-[11px] font-medium text-slate-500">
                  Taahhüt Süresi
                </span>
                <span
                  className={`mt-1 block font-mono-num text-sm font-bold ${
                    hasCommitment(campaign) ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {formatCommitmentLabel(campaign)}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="block text-[11px] font-medium text-slate-500">
                  Puan Ömrü
                </span>
                <span
                  className={`mt-1 block font-mono-num text-xs font-bold ${
                    campaign.bonusExpiryDays && campaign.bonusExpiryDays <= 30
                      ? 'text-amber-700'
                      : 'text-slate-800'
                  }`}
                >
                  {formatExpiryLabel(campaign.bonusExpiryDays)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="block text-[11px] font-medium text-slate-500">
                  Katılım Yöntemi
                </span>
                <span className="mt-1 block text-xs font-semibold text-slate-800">
                  {campaign.participationMethod || bank?.mobileApp || 'Mobil Uygulama'}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="block text-[11px] font-medium text-slate-500">
                  Geçerli Kartlar
                </span>
                <span className="mt-1 block text-xs font-semibold text-slate-800">
                  {campaign.cardBrands.length > 0
                    ? campaign.cardBrands.join(', ')
                    : bank?.cardBrands.join(', ') ?? '—'}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <span className="block text-[11px] font-medium text-slate-500">
                  Son Tarih
                </span>
                <span className="mt-1 block font-mono-num text-xs font-bold text-slate-800">
                  {formatDeadlineLabel(campaign)}
                  {campaign.rewardLoadDate && <span className="block">Ödül yükleme {formatDateTR(campaign.rewardLoadDate)}</span>}
                  {campaign.rewardExpiryDate && <span className="block">Son kullanım {formatDateTR(campaign.rewardExpiryDate)}</span>}
                </span>
              </div>
            </div>
          </section>

          {/* Categorized Restrictions Breakdown */}
          <section aria-label="Tespit edilen kısıtlılıklar">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="font-display text-xs font-extrabold tracking-wider text-slate-500 uppercase">
                Tespit Edilen Kısıtlılıklar ({sortedRestrictions.length})
              </h3>
            </div>

            {sortedRestrictions.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-800">
                Bu kampanya metninde kritik geri alım, taahhüt veya ağır kısıtlılık tespit edilmedi.
              </div>
            ) : (
              <div className="space-y-3">
                {sortedRestrictions.map((restriction) => {
                  const theme = getRiskTheme(restriction.severity);
                  const catMeta = RESTRICTION_CATEGORY_META[restriction.category];
                  return (
                    <div
                      key={restriction.id}
                      className="rounded-xl border bg-white p-4 shadow-2xs"
                      style={{ borderColor: theme.border }}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                            style={{
                              backgroundColor: theme.bg,
                              color: theme.text,
                            }}
                          >
                            <RestrictionIcon
                              category={restriction.category}
                              className="h-4 w-4"
                            />
                          </span>
                          <div>
                            <h4 className="font-display text-sm font-bold text-slate-900">
                              {restriction.title}
                            </h4>
                            <p className="text-[11px] font-medium text-slate-500">
                              {catMeta?.label ?? restriction.category}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {restriction.numericValue !== undefined && restriction.unit && (
                            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-num text-[11px] font-semibold text-slate-700">
                              {restriction.numericValue} {restriction.unit}
                            </span>
                          )}
                          <span
                            className="rounded-md border px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase"
                            style={{
                              color: theme.text,
                              backgroundColor: theme.bg,
                              borderColor: theme.border,
                            }}
                          >
                            {theme.badgeText}
                          </span>
                        </div>
                      </div>

                      <p className="mt-2.5 text-[13px] leading-relaxed text-slate-700">
                        {restriction.detail}
                      </p>

                      {restriction.evidenceQuote && (
                        <div className="mt-3 rounded-lg border border-slate-200/90 bg-slate-50 px-3 py-2">
                          <span className="block text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                            İnce Yazıdan Kanıt
                          </span>
                          <p className="mt-0.5 text-xs italic leading-relaxed text-slate-700">
                            “{restriction.evidenceQuote}”
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Interactive Pre-Participation Checklist */}
          {checklistTotal > 0 && (
            <section
              aria-label="Katılmadan önce kontrol listesi"
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-slate-700" />
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    Katılmadan Önce Kontrol Et
                  </h3>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono-num text-xs font-semibold ${
                    checklistPct === 100
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {checklistPct === 100 && <CheckCircle2 className="h-3.5 w-3.5" />}
                  {checklistDone}/{checklistTotal} kontrol tamamlandı
                </span>
              </div>

              {/* Readiness Progress Bar */}
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${checklistPct}%`,
                    backgroundColor: checklistPct === 100 ? '#059669' : '#0F172A',
                  }}
                />
              </div>

              <ul className="mt-3 space-y-2">
                {campaign.checklist.map((item, idx) => {
                  const isChecked = Boolean(checkedForCampaign[idx]);
                  return (
                    <li key={idx}>
                      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-transparent px-2 py-1.5 transition-colors hover:border-slate-200 hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleCheckItem(idx)}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-slate-900"
                        />
                        <span
                          className={`text-[13px] leading-snug ${
                            isChecked
                              ? 'text-slate-400 line-through'
                              : 'text-slate-700'
                          }`}
                        >
                          {item}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Highlighted Original Terms Text */}
          <HighlightedTerms
            text={campaign.rawTermsText}
            spans={campaign.highlightSpans}
            title="Orijinal Kampanya Metni"
          />
        </div>

        {/* Sticky Footer CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={() => onToggleCompare(campaign)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors sm:text-sm ${
              isCompared
                ? 'border-slate-900 bg-slate-900/5 text-slate-900'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {isCompared ? (
              <>
                <Check className="h-4 w-4 text-emerald-600" />
                Karşılaştırmada
              </>
            ) : (
              <>
                <GitCompareArrows className="h-4 w-4 text-slate-500" />
                Karşılaştırmaya Ekle
              </>
            )}
          </button>

          <a
            href={campaign.officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 sm:text-sm"
          >
            Resmi Banka Sayfasına Git
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>
    </div>
  );
}
