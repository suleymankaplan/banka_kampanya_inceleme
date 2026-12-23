import { ArrowRight, GitCompareArrows, Trash2, X } from 'lucide-react';
import type { Campaign } from '../../shared/types';
import { BankBadge } from './BankBadge';

interface CompareFloatingBarProps {
  campaigns: Campaign[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onOpenCompare: () => void;
}

export function CompareFloatingBar({
  campaigns,
  onRemove,
  onClear,
  onOpenCompare,
}: CompareFloatingBarProps) {
  if (campaigns.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 sm:bottom-4 sm:px-4">
      <div className="pointer-events-auto animate-slide-up flex w-full max-w-4xl items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white/95 px-3 py-2.5 shadow-xl ring-1 ring-slate-900/5 backdrop-blur-md sm:flex-wrap sm:gap-3 sm:px-4 sm:py-3">
        <div className="flex min-w-0 items-center gap-2.5 sm:flex-wrap">
          <div className="flex shrink-0 items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <GitCompareArrows className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <p className="font-display text-xs font-extrabold text-slate-900">
                Karşılaştır
              </p>
              <p className="font-mono-num text-[11px] text-slate-500">
                {campaigns.length}/3 seçili
              </p>
            </div>
          </div>

          <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
            {campaigns.map((campaign) => (
              <span
                key={campaign.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 py-1 pr-1.5 pl-2 text-xs font-medium text-slate-800"
              >
                <BankBadge bankId={campaign.bankId} size="xs" />
                <span className="max-w-[140px] truncate">{campaign.title}</span>
                <button
                  type="button"
                  onClick={() => onRemove(campaign.id)}
                  aria-label={`${campaign.title} kampanyasını çıkar`}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onClear}
            aria-label="Karşılaştırma listesini temizle"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Temizle</span>
          </button>
          <button
            type="button"
            onClick={onOpenCompare}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 sm:px-4"
          >
            Karşılaştır ({campaigns.length})
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
