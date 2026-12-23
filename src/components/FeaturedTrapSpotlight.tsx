import {
  AlertOctagon,
  ArrowRight,
  CalendarClock,
  Check,
  ExternalLink,
  GitCompareArrows,
  ShieldAlert,
} from 'lucide-react';
import { BANK_MAP, CAMPAIGN_CATEGORY_LABELS } from '../../shared/banks';
import type { Campaign } from '../../shared/types';
import {
  formatCommitmentLabel,
  hasCommitment,
  formatDeadlineLabel,
  formatTL,
  formatSpend,
  sortRestrictionsByImpact,
} from '../lib/format';
import { BankBadge } from './BankBadge';
import { RiskGauge } from './RiskGauge';

interface FeaturedTrapSpotlightProps {
  campaign: Campaign;
  isCompared: boolean;
  onInspect: (campaign: Campaign) => void;
  onToggleCompare: (campaign: Campaign) => void;
}

export function FeaturedTrapSpotlight({
  campaign,
  isCompared,
  onInspect,
  onToggleCompare,
}: FeaturedTrapSpotlightProps) {
  const bank = BANK_MAP[campaign.bankId];
  const topTraps = sortRestrictionsByImpact(campaign.restrictions).slice(0, 2);
  const primaryEvidence = topTraps.find((r) => r.evidenceQuote)?.evidenceQuote;

  return (
    <section
      aria-label="Dikkat Çeken İnce Yazı Tuzağı"
      className="overflow-hidden rounded-2xl border border-red-200/90 bg-white shadow-xs"
    >
      {/* Editorial Top Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-100 bg-red-50/80 px-5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-red-600 text-white">
            <ShieldAlert className="h-3.5 w-3.5" />
          </span>
          <span className="font-display text-xs font-extrabold tracking-wider text-red-700 uppercase">
            Dikkat Çeken İnce Yazı Tuzağı
          </span>
          <span className="hidden text-xs text-red-600/80 sm:inline">
            • Vitrindeki ödül ile sözleşme gerçeği yan yana
          </span>
        </div>

        <div className="flex items-center gap-2">
          {campaign.hasClawbackRisk && (
            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-red-700">
              <AlertOctagon className="h-3 w-3" />
              Geri Alma (Clawback) Riski
            </span>
          )}
          {hasCommitment(campaign) && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono-num text-[11px] font-semibold text-amber-800">
              <CalendarClock className="h-3 w-3" />
              {formatCommitmentLabel(campaign)}{campaign.commitmentMonths ? ' Taahhüt' : ''}
            </span>
          )}
        </div>
      </div>

      {/* Side-by-Side Comparison: Vitrin vs İnce Yazı */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Left: What the Bank Advertises */}
        <div className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-6">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <BankBadge bankId={campaign.bankId} size="md" />
                <div>
                  <p className="font-display text-sm font-bold text-slate-900">
                    {bank?.name ?? campaign.bankId}
                  </p>
                  <p className="text-xs text-slate-500">
                    {CAMPAIGN_CATEGORY_LABELS[campaign.category]} •{' '}
                    {formatDeadlineLabel(campaign)}
                  </p>
                </div>
              </div>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                Vitrindeki Vaat
              </span>
            </div>

            <h2 className="font-display text-lg font-extrabold leading-snug text-slate-900 sm:text-xl">
              {campaign.title}
            </h2>

            <div className="mt-4 flex flex-wrap items-baseline gap-3 rounded-xl border border-slate-200/90 bg-slate-50/80 px-4 py-3">
              <div>
                <span className="block text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  Vaat Edilen Ödül
                </span>
                <span className="font-mono-num text-xl font-bold text-slate-900 sm:text-2xl">
                  {campaign.rewardText || formatTL(campaign.rewardAmountTL)}
                </span>
              </div>
              {campaign.minSpendTL !== null && (
                <div className="border-l border-slate-200 pl-3">
                  <span className="block text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                    Min. Harcama
                  </span>
                  <span className="font-mono-num text-sm font-semibold text-slate-700">
                    {formatSpend(campaign)}
                  </span>
                </div>
              )}
            </div>

            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              {campaign.shortSummary}
            </p>
          </div>

          <div className="mt-5 max-w-sm">
            <RiskGauge score={campaign.riskScore} level={campaign.riskLevel} size="md" showDescription />
          </div>
        </div>

        {/* Right: What's Buried in the Fine Print */}
        <div className="flex flex-col justify-between bg-red-50/30 p-5 sm:p-6 lg:col-span-6">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="font-display text-xs font-extrabold tracking-wider text-red-700 uppercase">
                İnce Yazıda Gizlenen Kritik Şartlar
              </span>
              <span className="font-mono-num text-xs font-semibold text-red-700">
                {campaign.restrictions.length} kısıtlılık tespit edildi
              </span>
            </div>

            <div className="space-y-2.5">
              {topTraps.map((trap) => (
                <div
                  key={trap.id}
                  className="rounded-xl border border-red-200/80 bg-white p-3.5 shadow-2xs"
                >
                  <p className="text-sm font-bold text-slate-900">{trap.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {trap.detail}
                  </p>
                </div>
              ))}
            </div>

            {primaryEvidence && (
              <blockquote className="mt-3 rounded-lg border-l-3 border-red-500 bg-white/90 px-3.5 py-2.5 text-xs italic leading-relaxed text-slate-700">
                <span className="not-italic font-semibold text-red-700">
                  İnce yazıdan birebir:{' '}
                </span>
                “{primaryEvidence}”
              </blockquote>
            )}
          </div>

          {/* Actions */}
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onInspect(campaign)}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
            >
              Röntgenini İncele
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onToggleCompare(campaign)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                isCompared
                  ? 'border-slate-900 bg-slate-900/5 text-slate-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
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
                  Karşılaştır
                </>
              )}
            </button>

            <a
              href={campaign.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-slate-600 transition-colors hover:text-slate-900"
            >
              Resmi Sayfa
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
