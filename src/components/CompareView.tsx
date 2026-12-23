import {
  AlertOctagon,
  CheckCircle2,
  ExternalLink,
  Flame,
  GitCompareArrows,
  Plus,
  ReceiptText,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { BANK_MAP, CAMPAIGN_CATEGORY_LABELS } from '../../shared/banks';
import type { Campaign } from '../../shared/types';
import {
  formatCommitmentLabel,
  hasCommitment,
  formatExpiryLabel,
  formatPercent,
  formatTL,
  formatSpend,
  getRestrictionPillLabel,
  getRiskTheme,
  sortRestrictionsByImpact,
} from '../lib/format';
import { BankBadge } from './BankBadge';
import { RestrictionIcon, RiskGauge } from './RiskGauge';

interface CompareViewProps {
  selectedCampaigns: Campaign[];
  allCampaigns: Campaign[];
  onSelectPreset: (ids: string[]) => void;
  onAddCampaign: (campaign: Campaign) => void;
  onRemoveCampaign: (id: string) => void;
  onClearAll: () => void;
  onInspectCampaign: (campaign: Campaign) => void;
}

export function CompareView({
  selectedCampaigns,
  allCampaigns,
  onSelectPreset,
  onAddCampaign,
  onRemoveCampaign,
  onClearAll,
  onInspectCampaign,
}: CompareViewProps) {
  const [pickerValue, setPickerValue] = useState('');

  const availableToAdd = useMemo(() => {
    const selectedIds = new Set(selectedCampaigns.map((c) => c.id));
    return allCampaigns.filter((c) => !selectedIds.has(c.id));
  }, [allCampaigns, selectedCampaigns]);

  const handleBillPayPreset = () => {
    const fatura = allCampaigns
      .filter((c) => c.category === 'fatura')
      .sort((a, b) => {
        // Put Garanti BBVA automatic bill payment trap first, then highest risk
        const garantiDiff =
          Number(b.bankId === 'garanti') - Number(a.bankId === 'garanti');
        if (garantiDiff !== 0) return garantiDiff;
        return b.riskScore - a.riskScore;
      })
      .slice(0, 3);
    if (fatura.length > 0) {
      onSelectPreset(fatura.map((c) => c.id));
    }
  };

  const handleRiskiestPreset = () => {
    const top3 = [...allCampaigns]
      .sort((a, b) => b.riskScore - a.riskScore)
      .slice(0, 3);
    if (top3.length > 0) {
      onSelectPreset(top3.map((c) => c.id));
    }
  };

  const handleSafestPreset = () => {
    const safest3 = [...allCampaigns]
      .sort((a, b) => a.riskScore - b.riskScore)
      .slice(0, 3);
    if (safest3.length > 0) {
      onSelectPreset(safest3.map((c) => c.id));
    }
  };

  const handlePickerAdd = () => {
    if (!pickerValue) return;
    const found = allCampaigns.find((c) => c.id === pickerValue);
    if (found) {
      onAddCampaign(found);
      setPickerValue('');
    }
  };

  // Compute best values for subtle editorial highlights
  const bestReturnPct = useMemo(() => {
    const values = selectedCampaigns
      .map((c) => c.effectiveReturnPct)
      .filter((v): v is number => v !== null);
    return values.length > 1 ? Math.max(...values) : null;
  }, [selectedCampaigns]);

  const lowestRiskScore = useMemo(() => {
    if (selectedCampaigns.length < 2) return null;
    return Math.min(...selectedCampaigns.map((c) => c.riskScore));
  }, [selectedCampaigns]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600">
            <GitCompareArrows className="h-3.5 w-3.5 text-slate-900" />
            Yan Yana Kısıtlılık Karşılaştırması
          </span>
          <h1 className="mt-2.5 font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Kampanya Karşılaştır
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            En fazla 3 banka kampanyasının ödül, efektif kazanç, geri alım riski ve ince yazı şartlarını yan yana inceleyin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedCampaigns.length < 3 && availableToAdd.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={pickerValue}
                onChange={(e) => setPickerValue(e.target.value)}
                aria-label="Karşılaştırmaya kampanya ekle"
                className="h-9 max-w-[240px] rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-slate-400 focus:outline-none sm:max-w-[280px]"
              >
                <option value="">+ Listeden kampanya seç...</option>
                {availableToAdd.map((c) => (
                  <option key={c.id} value={c.id}>
                    {BANK_MAP[c.bankId]?.shortName} — {c.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handlePickerAdd}
                disabled={!pickerValue}
                className="inline-flex h-9 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Ekle
              </button>
            </div>
          )}

          {selectedCampaigns.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Tümünü Temizle
            </button>
          )}
        </div>
      </div>

      {/* Empty State with 1-Click Presets */}
      {selectedCampaigns.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xs sm:p-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
            <GitCompareArrows className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-extrabold text-slate-900">
            Henüz karşılaştırmak için kampanya seçmediniz
          </h2>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">
            Kampanyalar ekranındaki kartlardan <strong>“Karşılaştır”</strong> butonuna tıklayabilir ya da aşağıdaki tek tık hazır senaryolardan birini açabilirsiniz.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleBillPayPreset}
              disabled={allCampaigns.filter((c) => c.category === 'fatura').length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 disabled:opacity-50"
            >
              <ReceiptText className="h-4 w-4 text-emerald-400" />
              Otomatik Fatura Kampanyalarını Karşılaştır
            </button>

            <button
              type="button"
              onClick={handleRiskiestPreset}
              disabled={allCampaigns.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
            >
              <Flame className="h-4 w-4" />
              En Riskli 3 Kampanyayı Karşılaştır
            </button>

            <button
              type="button"
              onClick={handleSafestPreset}
              disabled={allCampaigns.length === 0}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              En Şeffaf 3 Kampanyayı Karşılaştır
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Quick Preset Switcher Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Hızlı Karşılaştırmalar:</span>
            <button
              type="button"
              onClick={handleBillPayPreset}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Otomatik Fatura Kampanyaları
            </button>
            <button
              type="button"
              onClick={handleRiskiestPreset}
              className="rounded-lg border border-red-200 bg-red-50/70 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              En Riskli 3 Kampanya
            </button>
            <button
              type="button"
              onClick={handleSafestPreset}
              className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              En Düşük Riskli 3 Kampanya
            </button>
          </div>

          {/* Comparison Table (Horizontal scroll on small screens) */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs scrollbar-subtle">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70">
                  <th className="w-48 p-4 align-bottom text-xs font-extrabold tracking-wider text-slate-500 uppercase">
                    Karşılaştırma Kriteri
                  </th>
                  {selectedCampaigns.map((campaign) => {
                    const bank = BANK_MAP[campaign.bankId];
                    return (
                      <th key={campaign.id} className="w-1/3 p-4 align-top">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <BankBadge bankId={campaign.bankId} size="sm" />
                            <div>
                              <span className="block font-display text-xs font-bold text-slate-900">
                                {bank?.name ?? campaign.bankId}
                              </span>
                              <span className="text-[11px] font-medium text-slate-500">
                                {CAMPAIGN_CATEGORY_LABELS[campaign.category]}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRemoveCampaign(campaign.id)}
                            aria-label={`${campaign.title} kampanyasını kaldır`}
                            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <p className="mt-2.5 font-display text-sm font-extrabold leading-snug text-slate-900">
                          {campaign.title}
                        </p>

                        <div className="mt-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onInspectCampaign(campaign)}
                            className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            Röntgenini Aç
                          </button>
                          <a
                            href={campaign.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          >
                            Resmi Link
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200/90 text-sm">
                {/* Ödül */}
                <tr>
                  <td className="bg-slate-50/40 p-4 text-xs font-bold text-slate-600">
                    Ödül
                  </td>
                  {selectedCampaigns.map((c) => (
                    <td key={c.id} className="p-4">
                      <span className="font-mono-num text-base font-bold text-slate-900">
                        {c.rewardText || formatTL(c.rewardAmountTL)}
                      </span>
                    </td>
                  ))}
                </tr>

                {/* Min. Harcama */}
                <tr>
                  <td className="bg-slate-50/40 p-4 text-xs font-bold text-slate-600">
                    Min. Harcama
                  </td>
                  {selectedCampaigns.map((c) => (
                    <td key={c.id} className="p-4 font-mono-num text-sm font-semibold text-slate-700">
                      {c.minSpendTL !== null ? formatSpend(c) : 'Harcama / Talimat Koşullu'}
                    </td>
                  ))}
                </tr>

                {/* Efektif Kazanç % */}
                <tr>
                  <td className="bg-slate-50/40 p-4 text-xs font-bold text-slate-600">
                    Efektif Kazanç %
                  </td>
                  {selectedCampaigns.map((c) => {
                    const isBest =
                      bestReturnPct !== null && c.effectiveReturnPct === bestReturnPct;
                    return (
                      <td key={c.id} className="p-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono-num text-sm font-bold ${
                            isBest
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'text-slate-800'
                          }`}
                        >
                          {formatPercent(c.effectiveReturnPct)}
                          {isBest && (
                            <span className="text-[10px] font-sans font-semibold uppercase">
                              En Yüksek
                            </span>
                          )}
                        </span>
                      </td>
                    );
                  })}
                </tr>

                {/* Risk Skoru */}
                <tr>
                  <td className="bg-slate-50/40 p-4 text-xs font-bold text-slate-600">
                    Risk Skoru
                  </td>
                  {selectedCampaigns.map((c) => {
                    const isSafest =
                      lowestRiskScore !== null && c.riskScore === lowestRiskScore;
                    return (
                      <td key={c.id} className="p-4">
                        <RiskGauge score={c.riskScore} level={c.riskLevel} size="sm" />
                        {isSafest && (
                          <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Seçenekler arasında en düşük riskli
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>

                {/* Geri Alma (Clawback) Riski */}
                <tr>
                  <td className="bg-slate-50/40 p-4 text-xs font-bold text-slate-600">
                    Geri Alma (Clawback) Riski
                  </td>
                  {selectedCampaigns.map((c) => (
                    <td key={c.id} className="p-4">
                      {c.hasClawbackRisk ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700">
                          <AlertOctagon className="h-3.5 w-3.5" />
                          VAR — Bonus geri alınabilir
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Tespit Edilmedi
                        </span>
                      )}
                    </td>
                  ))}
                </tr>

                {/* Taahhüt Süresi */}
                <tr>
                  <td className="bg-slate-50/40 p-4 text-xs font-bold text-slate-600">
                    Taahhüt Süresi
                  </td>
                  {selectedCampaigns.map((c) => (
                    <td key={c.id} className="p-4">
                      <span
                        className={`font-mono-num text-sm font-bold ${
                          hasCommitment(c) ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatCommitmentLabel(c)}
                      </span>
                    </td>
                  ))}
                </tr>

                {/* Puan Geçerliliği */}
                <tr>
                  <td className="bg-slate-50/40 p-4 text-xs font-bold text-slate-600">
                    Puan Geçerliliği
                  </td>
                  {selectedCampaigns.map((c) => (
                    <td key={c.id} className="p-4">
                      <span
                        className={`font-mono-num text-xs font-semibold ${
                          c.bonusExpiryDays && c.bonusExpiryDays <= 30
                            ? 'text-amber-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {formatExpiryLabel(c.bonusExpiryDays)}
                      </span>
                    </td>
                  ))}
                </tr>

                {/* Ön Katılım Şartı */}
                <tr>
                  <td className="bg-slate-50/40 p-4 text-xs font-bold text-slate-600">
                    Ön Katılım Şartı
                  </td>
                  {selectedCampaigns.map((c) => {
                    const needsEnrollment = c.restrictions.some(
                      (r) => r.category === 'enrollment',
                    );
                    return (
                      <td key={c.id} className="p-4">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${
                            needsEnrollment
                              ? 'border border-amber-200 bg-amber-50 text-amber-800'
                              : 'border border-slate-200 bg-slate-50 text-slate-600'
                          }`}
                        >
                          {needsEnrollment ? 'Zorunlu (Harcama Öncesi)' : 'Standart / Otomatik'}
                        </span>
                        <p className="mt-1 text-xs text-slate-500">
                          {c.participationMethod}
                        </p>
                      </td>
                    );
                  })}
                </tr>

                {/* Tüm Kısıtlılıklar */}
                <tr>
                  <td className="bg-slate-50/40 p-4 align-top text-xs font-bold text-slate-600">
                    Tüm Kısıtlılıklar
                  </td>
                  {selectedCampaigns.map((c) => {
                    const sorted = sortRestrictionsByImpact(c.restrictions);
                    return (
                      <td key={c.id} className="p-4 align-top">
                        {sorted.length === 0 ? (
                          <span className="text-xs font-medium text-emerald-700">
                            Kritik kısıtlılık bulunmadı.
                          </span>
                        ) : (
                          <div className="space-y-1.5">
                            {sorted.map((r) => {
                              const theme = getRiskTheme(r.severity);
                              return (
                                <div
                                  key={r.id}
                                  className="flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs"
                                  style={{
                                    color: theme.text,
                                    backgroundColor: theme.bg,
                                    borderColor: theme.border,
                                  }}
                                >
                                  <RestrictionIcon
                                    category={r.category}
                                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                  />
                                  <div>
                                    <span className="font-bold">
                                      {getRestrictionPillLabel(r)}
                                    </span>
                                    <p className="text-[11px] leading-snug text-slate-700">
                                      {r.title}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
