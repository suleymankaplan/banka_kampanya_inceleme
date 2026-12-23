import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BANK_MAP } from '../shared/banks';
import type {
  BankId,
  BankInfo,
  Campaign,
  OverviewStats,
} from '../shared/types';
import { BankSourcesView } from './components/BankSourcesView';
import { CampaignDetailDrawer } from './components/CampaignDetailDrawer';
import { CompareFloatingBar } from './components/CompareFloatingBar';
import { CompareView } from './components/CompareView';
import { ExplorerView, type ExplorerFilters } from './components/ExplorerView';
import { FinePrintAnalyzer } from './components/FinePrintAnalyzer';
import { Navbar, type AppTab } from './components/Navbar';
import { ToastContainer, type ToastItem } from './components/ToastContainer';
import {
  ApiError,
  fetchBanks,
  fetchCampaignById,
  fetchCampaigns,
  fetchStats,
  syncAllBanks,
  syncSingleBank,
} from './lib/api';
import { selectFeaturedTrapCampaign } from './lib/format';

const COMPARE_STORAGE_KEY = 'kampanya_radari_compare_ids_v1';

const DEFAULT_FILTERS: ExplorerFilters = {
  q: '',
  bank: 'all',
  category: 'all',
  riskLevel: 'all',
  clawbackOnly: false,
  noCommitment: false,
  sort: 'risk_desc',
};

function loadSavedCompareIds(): string[] {
  try {
    const raw = window.localStorage.getItem(COMPARE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string').slice(0, 3);
    }
  } catch {
    // Ignore storage read failures
  }
  return [];
}

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('explorer');

  // Core data state
  const [allCampaigns, setAllCampaigns] = useState<Campaign[]>([]);
  const [filteredCampaigns, setFilteredCampaigns] = useState<Campaign[]>([]);
  const [totalCampaigns, setTotalCampaigns] = useState(0);
  const [banks, setBanks] = useState<BankInfo[]>([]);
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  // Loading & error state
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isFiltering, setIsFiltering] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  const overviewVersion = useRef(0);

  // Sync states
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncingBankIds, setSyncingBankIds] = useState<Record<string, boolean>>({});

  // Explorer filters
  const [filters, setFilters] = useState<ExplorerFilters>(DEFAULT_FILTERS);
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // Drawer & Compare state
  const [inspectedCampaign, setInspectedCampaign] = useState<Campaign | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>(() => loadSavedCompareIds());

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const pushToast = useCallback(
    (type: ToastItem['type'], title: string, message?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        toastTimersRef.current.delete(id);
      }, 4800);
      toastTimersRef.current.set(id, timer);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // Persist compare IDs
  useEffect(() => {
    try {
      window.localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(compareIds));
    } catch {
      // Ignore storage write failures
    }
  }, [compareIds]);

  // Debounce text query
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(filters.q);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [filters.q]);

  // Load overview data (all campaigns snapshot, banks, stats)
  const loadOverviewData = useCallback(async (showSpinner = false) => {
    const version = ++overviewVersion.current;
    if (showSpinner) setIsRefreshing(true);
    try {
      const [allRes, banksRes, statsRes] = await Promise.all([
        fetchCampaigns({ sort: 'risk_desc' }),
        fetchBanks(),
        fetchStats(),
      ]);
      if (version !== overviewVersion.current) return allRes.campaigns;
      setAllCampaigns(allRes.campaigns);
      setTotalCampaigns(allRes.total);
      setBanks(banksRes.banks);
      setStats(statsRes);
      setUpdatedAt(banksRes.updatedAt ?? statsRes.lastUpdatedAt ?? allRes.updatedAt);
      setOverviewError(null);
      return allRes.campaigns;
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Sunucu verileri alınırken bir hata oluştu.';
      if (version === overviewVersion.current) setOverviewError(message);
      return null;
    } finally {
      if (version === overviewVersion.current) {
        setIsInitialLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadOverviewData(false);
  }, [loadOverviewData]);

  // Fetch filtered campaigns from API whenever filters change
  useEffect(() => {
    if (isInitialLoading) return;
    if (filters.bank === 'all' && filters.category === 'all' && filters.riskLevel === 'all' &&
        !filters.clawbackOnly && !filters.noCommitment && !debouncedQuery && filters.sort === 'risk_desc') {
      setFilteredCampaigns(allCampaigns);
      setFilterError(null);
      setIsFiltering(false);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;

    const loadFiltered = async () => {
      setIsFiltering(true);
      try {
        const res = await fetchCampaigns(
          {
            bank: filters.bank,
            category: filters.category,
            riskLevel: filters.riskLevel,
            clawbackOnly: filters.clawbackOnly || undefined,
            noCommitment: filters.noCommitment || undefined,
            q: debouncedQuery || undefined,
            sort: filters.sort,
          },
          controller.signal,
        );
        if (!cancelled) {
          setFilteredCampaigns(res.campaigns);
          setTotalCampaigns(res.total);
          setFilterError(null);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const message =
          err instanceof ApiError
            ? err.message
            : 'Kampanyalar filtrelenirken bir hata oluştu.';
        setFilteredCampaigns([]);
        setFilterError(message);
      } finally {
        if (!cancelled) {
          setIsFiltering(false);
        }
      }
    };

    void loadFiltered();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    filters.bank,
    filters.category,
    filters.riskLevel,
    filters.clawbackOnly,
    filters.noCommitment,
    filters.sort,
    debouncedQuery,
    isInitialLoading,
    allCampaigns,
  ]);

  // Clean out stale compare IDs once campaigns are loaded
  useEffect(() => {
    if (isInitialLoading || overviewError) return;
    const validIds = new Set(allCampaigns.map((c) => c.id));
    setCompareIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [allCampaigns, isInitialLoading, overviewError]);

  // Derived data
  const featuredTrap = useMemo(
    () => selectFeaturedTrapCampaign(allCampaigns),
    [allCampaigns],
  );

  const comparedIdsSet = useMemo(() => new Set(compareIds), [compareIds]);

  const selectedCompareCampaigns = useMemo(() => {
    const byId = new Map(allCampaigns.map((c) => [c.id, c]));
    return compareIds
      .map((id) => byId.get(id))
      .filter((c): c is Campaign => Boolean(c));
  }, [allCampaigns, compareIds]);

  // Handlers
  const handleFiltersChange = useCallback((patch: Partial<ExplorerFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
    setDebouncedQuery('');
  }, []);

  const handleInspectCampaign = useCallback((campaign: Campaign) => {
    setInspectedCampaign(campaign);
    // Refresh exact detail from GET /api/campaigns/:id in background
    void fetchCampaignById(campaign.id)
      .then((fresh) => {
        setInspectedCampaign((current) =>
          current && current.id === fresh.id ? fresh : current,
        );
      })
      .catch(() => {
        // Already displaying complete local campaign object
      });
  }, []);

  const handleToggleCompare = useCallback(
    (campaign: Campaign) => {
      setCompareIds((prev) => {
        if (prev.includes(campaign.id)) {
          return prev.filter((id) => id !== campaign.id);
        }
        if (prev.length >= 3) {
          pushToast(
            'warning',
            'Karşılaştırma listesi dolu',
            'En fazla 3 kampanyayı aynı anda karşılaştırabilirsiniz. Önce birini çıkarın.',
          );
          return prev;
        }
        pushToast(
          'info',
          'Karşılaştırmaya eklendi',
          `${BANK_MAP[campaign.bankId]?.shortName ?? ''} — ${campaign.title}`,
        );
        return [...prev, campaign.id];
      });
    },
    [pushToast],
  );

  const handleRemoveCompare = useCallback((id: string) => {
    setCompareIds((prev) => prev.filter((item) => item !== id));
  }, []);

  const handleClearCompare = useCallback(() => {
    setCompareIds([]);
  }, []);

  const handleSelectComparePreset = useCallback(
    (ids: string[]) => {
      setCompareIds(ids.slice(0, 3));
    },
    [],
  );

  const handleRefresh = useCallback(async () => {
    const loaded = await loadOverviewData(true);
    if (loaded) {
      pushToast('success', 'Veriler güncellendi', `${loaded.length} kampanya yüklendi.`);
    } else {
      pushToast('error', 'Yenileme başarısız', 'API sunucusuna ulaşılamadı.');
    }
  }, [loadOverviewData, pushToast]);

  const handleSyncAll = useCallback(async () => {
    setIsSyncingAll(true);
    pushToast(
      'info',
      'Canlı banka taraması başlatıldı',
      '10 büyük bankanın resmi kampanya portalları taranıyor...',
    );
    try {
      const result = await syncAllBanks();
      const loaded = await loadOverviewData(false);
      const failed = result.results.filter(r => r.error || !r.liveCount).length;
      const partial = result.results.filter(r => r.syncStatus === 'partial').length;
      if (!loaded) {
        pushToast('error', 'Tarama sonrası veriler yüklenemedi');
      } else if (failed || partial) {
        pushToast(
          failed === result.results.length ? 'error' : 'warning',
          failed === result.results.length ? 'Canlı tarama başarısız' : 'Tarama kısmen tamamlandı',
          `${failed} banka taranamadı, ${partial} banka kısmen tarandı. ${loaded.length} kampanya listeleniyor.`,
        );
      } else {
        pushToast('success', 'Tüm bankalar güncellendi', `${loaded.length} kampanya listeleniyor.`);
      }
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Banka taraması sırasında bir hata oluştu.';
      pushToast('error', 'Tarama tamamlanamadı', message);
    } finally {
      setIsSyncingAll(false);
    }
  }, [loadOverviewData, pushToast]);

  const handleSyncBank = useCallback(
    async (bankId: BankId) => {
      const bankName = BANK_MAP[bankId]?.shortName ?? bankId;
      setSyncingBankIds((prev) => ({ ...prev, [bankId]: true }));
      try {
        const result = await syncSingleBank(bankId);
        const loaded = await loadOverviewData(false);
        if (!loaded) {
          pushToast('error', 'Tarama sonrası veriler yüklenemedi');
        } else if (result.error || !result.liveCount) {
          pushToast('error', bankName + ' taranamadı', 'Önceki kayıtlar veya mevcut arşiv gösteriliyor.');
        } else {
          const partial = result.syncStatus === 'partial';
          pushToast(partial ? 'warning' : 'success',
            bankName + (partial ? ' kısmen güncellendi' : ' güncellendi'),
            result.liveCount + ' kampanya canlı tarandı.');
        }
      } catch (err) {
        const message =
          err instanceof ApiError
            ? err.message
            : `${bankName} taranırken bir hata oluştu.`;
        pushToast('error', `${bankName} taranamadı`, message);
      } finally {
        setSyncingBankIds((prev) => {
          const next = { ...prev };
          delete next[bankId];
          return next;
        });
      }
    },
    [loadOverviewData, pushToast],
  );

  const handleFilterByBankFromSources = useCallback((bankId: BankId) => {
    setFilters({ ...DEFAULT_FILTERS, bank: bankId });
    setDebouncedQuery('');
    setActiveTab('explorer');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const displayedCampaigns =
    isInitialLoading && filteredCampaigns.length === 0
      ? allCampaigns
      : filteredCampaigns;

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F8FA] text-[#0F172A]">
      <Navbar
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        compareCount={compareIds.length}
        lastUpdatedAt={updatedAt}
        totalCampaigns={stats?.totalCampaigns ?? totalCampaigns}
        isRefreshing={isRefreshing}
        onRefresh={handleRefresh}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-24 sm:px-6 lg:px-8">
        {activeTab === 'explorer' && (
          <ExplorerView
            campaigns={displayedCampaigns}
            totalCount={totalCampaigns}
            featuredTrap={featuredTrap}
            stats={stats}
            banks={banks}
            filters={filters}
            isLoading={isInitialLoading || isFiltering}
            error={overviewError ?? filterError}
            comparedIds={comparedIdsSet}
            onFiltersChange={handleFiltersChange}
            onResetFilters={handleResetFilters}
            onInspectCampaign={handleInspectCampaign}
            onToggleCompare={handleToggleCompare}
            onRetry={() => void loadOverviewData(true)}
            onGoToSources={() => setActiveTab('sources')}
          />
        )}

        {activeTab === 'analyzer' && <FinePrintAnalyzer />}

        {activeTab === 'compare' && (
          <CompareView
            selectedCampaigns={selectedCompareCampaigns}
            allCampaigns={allCampaigns}
            onSelectPreset={handleSelectComparePreset}
            onAddCampaign={handleToggleCompare}
            onRemoveCampaign={handleRemoveCompare}
            onClearAll={handleClearCompare}
            onInspectCampaign={handleInspectCampaign}
          />
        )}

        {activeTab === 'sources' && (
          <BankSourcesView
            banks={banks}
            updatedAt={updatedAt}
            isLoading={isInitialLoading}
            isSyncingAll={isSyncingAll}
            syncingBankIds={syncingBankIds}
            onSyncAll={handleSyncAll}
            onSyncBank={handleSyncBank}
            onFilterByBank={handleFilterByBankFromSources}
          />
        )}
      </main>

      {/* Editorial Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <div>
            <p className="font-display font-bold text-slate-800">
              KampanyaRadarı — Bağımsız İnce Yazı &amp; Kısıtlılık Dedektörü
            </p>
            <p className="mt-0.5">
              Kampanya koşulları bankalar tarafından güncellenebilir; katılmadan önce her zaman resmi banka bağlantısını kontrol ediniz.
            </p>
          </div>
          <p className="shrink-0 font-mono-num text-[11px] text-slate-400">
            10 Büyük Türk Bankası • Şeffaf Tüketici Rehberi
          </p>
        </div>
      </footer>

      {/* Floating Compare Dock (shown only on Kampanyalar explorer tab) */}
      {activeTab === 'explorer' && (
        <CompareFloatingBar
          campaigns={selectedCompareCampaigns}
          onRemove={handleRemoveCompare}
          onClear={handleClearCompare}
          onOpenCompare={() => {
            setActiveTab('compare');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {/* Campaign X-Ray Detail Drawer */}
      <CampaignDetailDrawer
        campaign={inspectedCampaign}
        isCompared={
          inspectedCampaign ? comparedIdsSet.has(inspectedCampaign.id) : false
        }
        onClose={() => setInspectedCampaign(null)}
        onToggleCompare={handleToggleCompare}
      />

      {/* Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
