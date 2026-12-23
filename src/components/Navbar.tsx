import {
  Building2,
  GitCompareArrows,
  LayoutGrid,
  Radar,
  RefreshCw,
  ScanSearch,
} from 'lucide-react';
import { formatRelativeTimeTR } from '../lib/format';

export type AppTab = 'explorer' | 'analyzer' | 'compare' | 'sources';

interface NavbarProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  compareCount: number;
  lastUpdatedAt: string | null;
  totalCampaigns: number;
  isRefreshing: boolean;
  onRefresh: () => void;
}

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'explorer', label: 'Kampanyalar', shortLabel: 'Kampanyalar', icon: LayoutGrid },
  {
    id: 'analyzer',
    label: 'İnce Yazı Dedektörü',
    shortLabel: 'Dedektör',
    icon: ScanSearch,
  },
  { id: 'compare', label: 'Karşılaştır', shortLabel: 'Karşılaştır', icon: GitCompareArrows },
  {
    id: 'sources',
    label: 'Banka Kaynakları',
    shortLabel: 'Kaynaklar',
    icon: Building2,
  },
];

export function Navbar({
  activeTab,
  onTabChange,
  compareCount,
  lastUpdatedAt,
  totalCampaigns,
  isRefreshing,
  onRefresh,
}: NavbarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-4">
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => onTabChange('explorer')}
            className="group flex items-center gap-3 text-left focus:outline-none"
          >
            <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs transition-transform group-hover:scale-[1.02]">
              <Radar className="h-5 w-5 text-emerald-400" strokeWidth={2.2} />
              <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-red-500" />
            </span>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-[17px] font-extrabold tracking-tight text-slate-900">
                  KampanyaRadarı
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500">
                İnce Yazı &amp; Kısıtlılık Dedektörü
              </p>
            </div>
          </button>

          {/* Desktop Navigation Tabs */}
          <nav
            aria-label="Ana gezinme"
            className="hidden items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-50/80 p-1 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`relative inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-all ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200/90'
                      : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${isActive ? 'text-slate-900' : 'text-slate-400'}`}
                  />
                  <span>{item.label}</span>
                  {item.id === 'compare' && compareCount > 0 && (
                    <span
                      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono-num text-[11px] font-bold ${
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'bg-red-600 text-white'
                      }`}
                    >
                      {compareCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Status & Quick Refresh */}
          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs text-slate-600 lg:flex">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              <span className="font-mono-num font-semibold text-slate-800">
                {totalCampaigns}
              </span>
              <span className="text-slate-500">kampanya</span>
              {lastUpdatedAt && (
                <>
                  <span className="text-slate-300">•</span>
                  <span className="text-slate-500" title={lastUpdatedAt}>
                    {formatRelativeTimeTR(lastUpdatedAt)}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              title="Verileri yenile"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-slate-900' : 'text-slate-500'}`}
              />
              <span className="hidden sm:inline">Yenile</span>
            </button>
          </div>
        </div>

        {/* Mobile Navigation Strip — 4-column grid so all 4 tabs stay fully visible at 390px */}
        <nav
          aria-label="Mobil gezinme"
          className="grid grid-cols-4 gap-1 pb-2.5 md:hidden"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1.5 text-[11px] font-semibold leading-tight transition-colors ${
                  isActive
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-full truncate">{item.shortLabel}</span>
                {item.id === 'compare' && compareCount > 0 && (
                  <span
                    className={`absolute top-1 right-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono-num text-[9px] font-bold ${
                      isActive ? 'bg-white text-slate-900' : 'bg-red-600 text-white'
                    }`}
                  >
                    {compareCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
