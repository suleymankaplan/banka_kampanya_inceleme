import {
  ArrowRight,
  Calendar,
  Check,
  ExternalLink,
  GitCompareArrows,
  ShieldCheck,
} from 'lucide-react';
import { BANK_MAP } from '../../shared/banks';
import type { Campaign } from '../../shared/types';
import {
  COMPACT_CATEGORY_LABELS,
  formatDeadlineLabel,
  formatDateTR,
  formatPercent,
  formatTL,
  formatSpend,
  getRestrictionPillLabel,
  getRiskTheme,
  sortRestrictionsByImpact,
} from '../lib/format';
import { BankBadge } from './BankBadge';
import { RestrictionIcon, RiskGauge } from './RiskGauge';

interface CampaignCardProps {
  campaign: Campaign;
  isCompared: boolean;
  onInspect: (campaign: Campaign) => void;
  onToggleCompare: (campaign: Campaign) => void;
}

export function CampaignCard({
  campaign,
  isCompared,
  onInspect,
  onToggleCompare,
}: CampaignCardProps) {
  const bank = BANK_MAP[campaign.bankId];
  const sortedRestrictions = sortRestrictionsByImpact(campaign.restrictions);
  const topRestrictions = sortedRestrictions.slice(0, 3);
  const remainingCount = Math.max(0, sortedRestrictions.length - 3);
  const cardTheme = getRiskTheme(campaign.riskLevel);

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md">
      {/* Subtle top semantic severity indicator strip */}
      <div
        className="h-1 w-full"
        style={{
          backgroundColor:
            campaign.riskLevel === 'critical' || campaign.riskLevel === 'high'
              ? cardTheme.bar
              : bank?.brandColor ?? '#CBD5E1',
          opacity: campaign.riskLevel === 'critical' ? 1 : 0.8,
        }}
      />

      <div className="flex flex-1 flex-col p-5">
        {/* Card Top Row: Bank + Category + Provenance + Compare */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <BankBadge bankId={campaign.bankId} size="sm" />
            <div className="min-w-0">
              <p className="truncate font-display text-xs font-bold text-slate-900">
                {bank?.shortName ?? campaign.bankId}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                  {COMPACT_CATEGORY_LABELS[campaign.category] ?? campaign.category}
                </span>
                {campaign.sourceType === 'live_scraped' ? (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200/80">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Tarandı · {formatDateTR(campaign.lastCheckedAt)}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">
                    <ShieldCheck className="h-2.5 w-2.5 text-slate-500" />
                    Doğrulanmış
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCompare(campaign);
            }}
            aria-pressed={isCompared}
            title={isCompared ? 'Karşılaştırmadan çıkar' : 'Karşılaştırmaya ekle'}
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
              isCompared
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {isCompared ? (
              <>
                <Check className="h-3 w-3" />
                <span>Seçildi</span>
              </>
            ) : (
              <>
                <GitCompareArrows className="h-3 w-3" />
                <span>Karşılaştır</span>
              </>
            )}
          </button>
        </div>

        {/* Campaign Title */}
        <h3 className="mt-3.5 line-clamp-2 font-display text-[15.5px] font-bold leading-snug text-slate-900 group-hover:text-slate-800">
          <button
            type="button"
            onClick={() => onInspect(campaign)}
            className="text-left focus:outline-none"
          >
            {campaign.title}
          </button>
        </h3>

        {/* Prominent Reward Box + Effective Return + Deadline */}
        <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono-num text-[15px] font-bold text-slate-900">
              {campaign.rewardText || formatTL(campaign.rewardAmountTL)}
            </span>
            {campaign.effectiveReturnPct !== null && (
              <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono-num text-[11px] font-bold text-emerald-700">
                {formatPercent(campaign.effectiveReturnPct)} Kazanç
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1 font-mono-num">
              <Calendar className="h-3 w-3 text-slate-400" />
              {formatDeadlineLabel(campaign)}
            </span>
            {campaign.minSpendTL !== null && (
              <span className="font-mono-num text-slate-500">
                Min. {formatSpend(campaign)}
              </span>
            )}
          </div>
        </div>

        {/* Visual Risk Gauge Bar */}
        <div className="mt-3.5">
          <RiskGauge score={campaign.riskScore} level={campaign.riskLevel} size="sm" />
        </div>

        {/* Plain-Turkish 2-line TL;DR */}
        <p className="mt-3 line-clamp-2 text-[13px] leading-relaxed text-slate-600">
          {campaign.shortSummary}
        </p>

        {/* Top 3 Critical Restrictions directly on card */}
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
          {topRestrictions.map((restriction) => {
            const theme = getRiskTheme(restriction.severity);
            return (
              <span
                key={restriction.id}
                title={`${restriction.title}: ${restriction.detail}`}
                className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  color: theme.text,
                  backgroundColor: theme.bg,
                  borderColor: theme.border,
                }}
              >
                <RestrictionIcon category={restriction.category} className="h-3 w-3 shrink-0" />
                <span className="truncate max-w-[165px]">
                  {getRestrictionPillLabel(restriction)}
                </span>
              </span>
            );
          })}
          {remainingCount > 0 && (
            <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-num text-[11px] font-semibold text-slate-600">
              +{remainingCount} kısıtlılık daha
            </span>
          )}
          {topRestrictions.length === 0 && (
            <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              Ağır kısıtlılık tespit edilmedi
            </span>
          )}
        </div>

        {/* Spacer */}
        <div className="mt-auto pt-4" />

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
          <button
            type="button"
            onClick={() => onInspect(campaign)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
          >
            Kısıtlılık Röntgeni
            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
          </button>

          <a
            href={campaign.officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            title="Resmi banka kampanya sayfasına git"
            aria-label={`${campaign.title} resmi banka sayfası`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </article>
  );
}
