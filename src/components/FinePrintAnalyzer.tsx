import {
  AlertOctagon,
  CheckCircle2,
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  RotateCcw,
  ScanSearch,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import { RESTRICTION_CATEGORY_META } from '../../shared/banks';
import type { AnalyzeResponse } from '../../shared/types';
import { analyzeCampaign, ApiError } from '../lib/api';
import {
  formatCommitmentLabel,
  hasCommitment,
  formatExpiryLabel,
  formatPercent,
  formatTL,
  formatSpend,
  getRiskTheme,
  sortRestrictionsByImpact,
} from '../lib/format';
import { HighlightedTerms } from './HighlightedTerms';
import { RestrictionIcon, RiskGauge } from './RiskGauge';

interface AnalyzerPreset {
  id: string;
  label: string;
  badge: string;
  badgeColor: string;
  title: string;
  text: string;
}

const PRESETS: AnalyzerPreset[] = [
  {
    id: 'garanti-fatura',
    label: 'Garanti Otomatik Fatura (1 Yıl & Geri Alım)',
    badge: 'KRİTİK TUZAK',
    badgeColor: 'text-red-700 bg-red-50 border-red-200',
    title: 'Garanti BBVA Otomatik Fatura Ödeme Talimatına 750 TL Bonus',
    text: `Kampanya kapsamında Garanti BBVA Mobil veya BonusFlaş üzerinden ilk kez verilecek her yeni otomatik fatura ödeme talimatı için 150 TL, toplamda en fazla 5 yeni fatura talimatına 750 TL bonus kazanılabilir. Kampanyaya katılım için harcama öncesinde BonusFlaş uygulamasından "Hemen Katıl" butonuna tıklanması zorunludur. Verilen otomatik fatura ödeme talimatlarının en az 1 yıl boyunca açık kalması ve iptal edilmemesi gerekmektedir. Fatura talimatının 1 yıl dolmadan iptal edilmesi veya kapatılması durumunda, kampanya kapsamında yüklenen bonus tutarı müşterinin kredi kartına borç olarak geri yansıtılır. Yüklenen bonuslar 30 gün içinde kullanılmalıdır; kullanılmayan bonuslar geri alınacaktır. Ticari kartlar, ek kartlar ve son 6 ay içinde iptal edilip yeniden verilen fatura talimatları kampanyaya dahil değildir.`,
  },
  {
    id: 'short-expiry-market',
    label: 'Kısa Ömürlü Puanlı Market Kampanyası',
    badge: 'YÜKSEK RİSK',
    badgeColor: 'text-amber-700 bg-amber-50 border-amber-200',
    title: 'Seçili Marketlerde 6.000 TL Alışverişe 450 TL Puan',
    text: `Kampanya kapsamında farklı günlerde ve tek seferde yapılacak 1.500 TL ve üzeri 4. market alışverişinizde toplam 450 TL puan hediye! Aynı gün aynı işyerinden yapılacak harcamalardan yalnızca ilki kampanyaya dahil edilecektir. Harcama yapmadan önce mobil uygulamadan "Katıl" butonuna tıklanması veya MARKET yazıp 3340'a SMS gönderilmesi zorunludur. Kazanılan puanlar 10 gün içinde kullanılmalıdır; süresi içinde harcanmayan puanlar otomatik olarak silinir. Kampanya ilk 50.000 katılımcı ile sınırlıdır. Online market, dijital cüzdan, yemek kartı yüklemeleri, sanal kartlar ve ticari kartlarla yapılan işlemler kampanya dışındadır. Sadece fiziki POS üzerinden temassız veya çipli işlemler geçerlidir.`,
  },
  {
    id: 'clean-transparent',
    label: 'Temiz & Şeffaf Düşük Riskli Örnek',
    badge: 'DÜŞÜK RİSK',
    badgeColor: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    title: 'Dijital Müzik ve Kitap Aboneliklerinde %20 Anında Nakit İade',
    text: `Ay boyunca bireysel banka kartınız veya kredi kartınız ile yapacağınız dijital kitap ve müzik platformu abonelik ödemelerinizde %20 oranında, aylık 200 TL anında nakit iade kazanabilirsiniz. Minimum 100 TL harcama yeterlidir. Kazanılan nakit iade doğrudan vadesiz hesabınıza yatırılır.`,
  },
];

export function FinePrintAnalyzer() {
  const [mode, setMode] = useState<'text' | 'url'>('text');
  const [titleInput, setTitleInput] = useState('');
  const [textInput, setTextInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});

  const runAnalysis = async (payload: { text?: string; url?: string; title?: string }) => {
    setError(null);
    setIsAnalyzing(true);
    try {
      const res = await analyzeCampaign(payload);
      setResult(res);
      setCheckedSteps({});
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Analiz sırasında beklenmeyen bir hata oluştu.';
      setError(message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'text') {
      if (textInput.trim().length < 20) {
        setError('Lütfen analiz için en az birkaç cümlelik kampanya metni yapıştırın.');
        return;
      }
      await runAnalysis({
        text: textInput.trim(),
        title: titleInput.trim() || undefined,
      });
    } else {
      const cleanedUrl = urlInput.trim();
      if (!cleanedUrl || !/^https?:\/\//i.test(cleanedUrl)) {
        setError('Lütfen http:// veya https:// ile başlayan geçerli bir banka kampanya linki girin.');
        return;
      }
      await runAnalysis({
        url: cleanedUrl,
        title: titleInput.trim() || undefined,
      });
    }
  };

  const handleApplyPreset = async (preset: AnalyzerPreset) => {
    setMode('text');
    setTitleInput(preset.title);
    setTextInput(preset.text);
    setError(null);
    await runAnalysis({
      title: preset.title,
      text: preset.text,
    });
  };

  const handleReset = () => {
    setTitleInput('');
    setTextInput('');
    setUrlInput('');
    setResult(null);
    setError(null);
    setCheckedSteps({});
  };

  const sortedRestrictions = result
    ? sortRestrictionsByImpact(result.restrictions)
    : [];
  const checklistTotal = result?.checklist.length ?? 0;
  const checklistDone = result
    ? result.checklist.reduce((sum, _, idx) => sum + (checkedSteps[idx] ? 1 : 0), 0)
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600">
          <ScanSearch className="h-3.5 w-3.5 text-slate-900" />
          Canlı Türkçe Kısıtlılık Motoru
        </span>
        <h1 className="mt-2.5 font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          İnce Yazı Dedektörü
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Herhangi bir banka kampanyasının metnini yapıştırın veya resmi linkini girin; geri alım (clawback), süreli taahhüt, kısa puan ömrü ve gizli hariçleri saniyeler içinde çıkaralım.
        </p>
      </div>

      {/* 3 One-Click Example Presets */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="mb-2.5 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-slate-700" />
          <span className="font-display text-xs font-extrabold tracking-wider text-slate-600 uppercase">
            Tek Tıkla Örnek Kampanya Dene
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={isAnalyzing}
              onClick={() => handleApplyPreset(preset)}
              className="group flex flex-col items-start rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition-all hover:border-slate-300 hover:bg-white hover:shadow-xs disabled:opacity-60"
            >
              <span
                className={`rounded border px-1.5 py-0.5 font-mono-num text-[10px] font-bold ${preset.badgeColor}`}
              >
                {preset.badge}
              </span>
              <span className="mt-1.5 font-display text-xs font-bold text-slate-900 group-hover:text-slate-800">
                {preset.label}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Input Card */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6"
      >
        {/* Mode Switcher */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('text');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                mode === 'text'
                  ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="h-4 w-4" />
              Kampanya Metni Yapıştır
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('url');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                mode === 'url'
                  ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Link2 className="h-4 w-4" />
              Resmi Link (URL) Analiz Et
            </button>
          </div>

          {(textInput || urlInput || result) && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Temizle
            </button>
          )}
        </div>

        <div className="space-y-3.5">
          {mode === 'text' ? (
            <>
              <div>
                <label
                  htmlFor="analyzer-title"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Kampanya Başlığı (İsteğe bağlı)
                </label>
                <input
                  id="analyzer-title"
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="Örn: X Bankası Otomatik Fatura Ödeme Kampanyası"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="analyzer-text"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Kampanya Koşulları / İnce Yazı Metni
                </label>
                <textarea
                  id="analyzer-text"
                  rows={7}
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Banka uygulamasından veya web sitesinden kopyaladığınız kampanya detaylarını ve küçük yazıları buraya yapıştırın..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
                />
              </div>
            </>
          ) : (
            <div>
              <label
                htmlFor="analyzer-url"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Resmi Banka Kampanya Sayfası Linki (URL)
              </label>
              <input
                id="analyzer-url"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://www.bonus.com.tr/kampanyalar/..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 font-mono-num text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Not: Bot koruması (Cloudflare/WAF) uygulayan bazı banka sayfaları doğrudan çekilemeyebilir; bu durumda sayfa metnini kopyalayıp “Kampanya Metni Yapıştır” sekmesini kullanabilirsiniz.
              </p>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-500">
              Analiz yalnızca yerel sunucuda yapılır, verileriniz üçüncü taraflarla paylaşılmaz.
            </span>
            <button
              type="submit"
              disabled={isAnalyzing}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  İnce Yazılar Taranıyor...
                </>
              ) : (
                <>
                  <ScanSearch className="h-4 w-4" />
                  Kısıtlılıkları Analiz Et
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* Instant Analysis Results */}
      {result && (
        <div className="animate-slide-up space-y-5">
          {/* Red Clawback / Commitment Warning Banner */}
          {(result.hasClawbackRisk || hasCommitment(result)) && (
            <div className="rounded-2xl border border-red-300 bg-red-50 p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
                  <AlertOctagon className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-extrabold text-red-900">
                    {hasCommitment(result) && !result.commitmentMonths
                      ? (result.hasClawbackRisk ? 'Taahhüt ve geri alım riski' : 'Taahhüt süresi belirtilmemiş')
                      : result.hasClawbackRisk && result.commitmentMonths
                      ? `DİKKAT: ${formatCommitmentLabel(result)} Taahhüt ve Bonus Geri Alım (Clawback) Tuzağı!`
                      : result.hasClawbackRisk
                        ? 'DİKKAT: Kazanılan Bonus / Puan Geri Alınabilir (Clawback)!'
                        : `DİKKAT: ${formatCommitmentLabel(result)} Açık Kalma Taahhüdü Tespit Edildi`}
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-red-800">
                    Katılmadan önce aşağıdaki koşulları ve metinde işaretlenen hükümleri kontrol edin.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Overview Risk & Extracted Metrics */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-extrabold text-slate-900 sm:text-xl">
                  {result.title}
                </h2>
                {result.fetchedFromUrl && (
                  <a
                    href={result.fetchedFromUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 font-mono-num text-xs text-sky-700 hover:underline"
                  >
                    {result.fetchedFromUrl}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono-num text-xs font-semibold text-slate-700">
                {sortedRestrictions.length} Kısıtlılık Bulundu
              </span>
            </div>

            <div className="mt-4 max-w-md">
              <RiskGauge
                score={result.riskScore}
                level={result.riskLevel}
                size="lg"
                showDescription
              />
            </div>

            <p className="mt-3 text-sm leading-relaxed text-slate-700">
              {result.summary}
            </p>

            {/* Key Extracted Metrics */}
            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <span className="block text-[11px] font-medium text-slate-500">Ödül Tutarı</span>
                <span className="mt-0.5 block font-mono-num text-sm font-bold text-slate-900">
                  {formatTL(result.rewardAmountTL)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <span className="block text-[11px] font-medium text-slate-500">Min. Harcama</span>
                <span className="mt-0.5 block font-mono-num text-sm font-bold text-slate-900">
                  {formatSpend(result)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <span className="block text-[11px] font-medium text-slate-500">Efektif Kazanç</span>
                <span className="mt-0.5 block font-mono-num text-sm font-bold text-emerald-700">
                  {formatPercent(result.effectiveReturnPct)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <span className="block text-[11px] font-medium text-slate-500">Taahhüt</span>
                <span
                  className={`mt-0.5 block font-mono-num text-sm font-bold ${
                    hasCommitment(result) ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {formatCommitmentLabel(result)}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 col-span-2 sm:col-span-1">
                <span className="block text-[11px] font-medium text-slate-500">Puan Ömrü</span>
                <span className="mt-0.5 block font-mono-num text-xs font-bold text-slate-800">
                  {formatExpiryLabel(result.bonusExpiryDays)}
                </span>
              </div>
            </div>
          </div>

          {/* Restrictions + Checklist Split */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-7">
              <h3 className="font-display text-xs font-extrabold tracking-wider text-slate-500 uppercase">
                Tespit Edilen Kısıtlılıklar ({sortedRestrictions.length})
              </h3>
              {sortedRestrictions.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                  Bu metinde kritik geri alım, uzun taahhüt veya gizli tuzak tespit edilmedi.
                </div>
              ) : (
                sortedRestrictions.map((r) => {
                  const theme = getRiskTheme(r.severity);
                  const catMeta = RESTRICTION_CATEGORY_META[r.category];
                  return (
                    <div
                      key={r.id}
                      className="rounded-xl border bg-white p-4 shadow-2xs"
                      style={{ borderColor: theme.border }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                            style={{ backgroundColor: theme.bg, color: theme.text }}
                          >
                            <RestrictionIcon category={r.category} className="h-4 w-4" />
                          </span>
                          <div>
                            <h4 className="font-display text-sm font-bold text-slate-900">
                              {r.title}
                            </h4>
                            <p className="text-[11px] text-slate-500">
                              {catMeta?.label ?? r.category}
                            </p>
                          </div>
                        </div>
                        <span
                          className="rounded border px-2 py-0.5 font-mono-num text-[10px] font-bold"
                          style={{
                            color: theme.text,
                            backgroundColor: theme.bg,
                            borderColor: theme.border,
                          }}
                        >
                          {theme.badgeText}
                        </span>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-slate-700">{r.detail}</p>

                      {r.evidenceQuote && (
                        <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                          <span className="block text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                            İnce Yazıdan Kanıt
                          </span>
                          <p className="mt-0.5 text-xs italic text-slate-700">
                            “{r.evidenceQuote}”
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-4 lg:col-span-5">
              {checklistTotal > 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Katılmadan Önce Kontrol Et
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono-num text-xs font-semibold text-slate-700">
                      {checklistDone === checklistTotal && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      )}
                      {checklistDone}/{checklistTotal}
                    </span>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {result.checklist.map((item, idx) => {
                      const checked = Boolean(checkedSteps[idx]);
                      return (
                        <li key={idx}>
                          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg p-1.5 hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCheckedSteps((prev) => ({
                                  ...prev,
                                  [idx]: !prev[idx],
                                }))
                              }
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-slate-900"
                            />
                            <span
                              className={`text-xs leading-relaxed ${
                                checked ? 'text-slate-400 line-through' : 'text-slate-700'
                              }`}
                            >
                              {item}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <HighlightedTerms
                text={result.rawText}
                spans={result.highlightSpans}
                title="İşaretlenmiş İnce Yazı Metni"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
