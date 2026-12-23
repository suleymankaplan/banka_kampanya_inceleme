import fs from 'node:fs';
import { fetchPublicText } from '../publicHttp';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { BANK_MAP } from '../../shared/banks';
import type {
  BankId,
  BankSyncStatus,
  Campaign,
  CampaignCategory,
  SyncBankResult,
} from '../../shared/types';
import {
  analyzeCampaignText,
  effectiveReturn,
  parseTurkishNumber,
  toTurkishLower,
} from '../analyzer/restrictionExtractor';

export const SCRAPER_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

export const DEFAULT_TIMEOUT_MS = 9_000;
export const DEFAULT_CONCURRENCY = 4;

export interface FetchOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface CampaignDraft {
  id?: string;
  bankId: BankId;
  title: string;
  shortSummary?: string;
  teaserText?: string;
  rewardText?: string;
  rewardAmountTL?: number | null;
  minSpendTL?: number | null;
  category?: CampaignCategory;
  sourceCategoryHint?: string;
  startDate?: string;
  endDate?: string;
  isOngoing?: boolean;
  officialUrl: string;
  cardBrands?: string[];
  participationMethod?: string;
  rawTermsText: string;
  sourceType: 'live_scraped' | 'verified_snapshot';
  isFeaturedTrap?: boolean;
}

export interface ResearchCampaignItem {
  researchedAt: string;
  id: string;
  bankId: BankId;
  title: string;
  shortSummary: string;
  rewardText: string;
  rewardAmountTL: number | null;
  minSpendTL: number | null;
  category: CampaignCategory;
  startDate?: string;
  endDate?: string;
  isOngoing?: boolean;
  officialUrl: string;
  cardBrands: string[];
  participationMethod: string;
  rawTermsText: string;
  keyRestrictions?: string[];
  isFeaturedTrap?: boolean;
}

export interface LiveAdapterResult {
  drafts: CampaignDraft[];
  note?: string;
  partialFailures?: number;
}

export interface CandidateItem {
  url: string;
  title: string;
  categoryHint?: string;
  startDate?: string;
  endDate?: string;
  teaser?: string;
}

const WAF_MARKERS = [
  'request rejected',
  'sayfaya erişim engellendi',
  'attention required! | cloudflare',
  'just a moment...',
  'checking your browser before accessing',
  'incapsula incident',
  'access denied',
  'errors.edgesuite.net',
  'bot protection',
];

export function isLikelyWafChallenge(body: string): boolean {
  const sample = body.slice(0, 6_000).toLowerCase();
  if (sample.length < 40) return false;
  return WAF_MARKERS.some((marker) => sample.includes(marker));
}

export async function fetchText(
  url: string,
  options: FetchOptions = {},
): Promise<{ text: string; status: number; finalUrl: string }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    const response = await fetchPublicText(url, {
      method: options.method ?? 'GET',
      timeoutMs,
      maxBytes: 8_000_000,
      headers: {
        'User-Agent': SCRAPER_USER_AGENT,
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.5',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.7,en;q=0.5',
        'Cache-Control': 'no-cache',
        ...options.headers,
      },
      body: options.body,
    });

    const { text } = response;
    if (isLikelyWafChallenge(text)) {
      throw new Error(`WAF/bot koruması engeli (${url})`);
    }

    return response;
  } catch (err) {
    if (err instanceof Error && ['AbortError', 'TimeoutError'].includes(err.name)) {
      throw new Error(`İstek zaman aşımına uğradı (${timeoutMs}ms): ${url}`);
    }
    throw err;
  }
}

export async function fetchJson<T>(
  url: string,
  options: FetchOptions = {},
): Promise<T> {
  const { text } = await fetchText(url, {
    ...options,
    headers: {
      Accept: 'application/json, text/plain, */*',
      ...options.headers,
    },
  });

  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith('<')) {
    throw new Error(`JSON yerine HTML/boş yanıt döndü (${url})`);
  }

  return JSON.parse(trimmed) as T;
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<Array<PromiseSettledResult<R>>> {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let cursor = 0;

  async function runSlot(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      try {
        const value = await worker(items[idx], idx);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runSlot()));
  return results;
}

export function cleanTextWhitespace(input: string): string {
  return input
    .replace(/\u00A0/g, ' ')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length >= 2)
    .reduce<string[]>((acc, line) => {
      if (acc[acc.length - 1] !== line) {
        acc.push(line);
      }
      return acc;
    }, [])
    .join('\n')
    .trim();
}

export function htmlToCleanText(html: string, maxLength = 10_000): string {
  if (!html) return '';
  const $ = cheerio.load(`<div id="__root__">${html}</div>`);
  const root = $('#__root__');
  root
    .find(
      'script, style, noscript, svg, iframe, canvas, template, nav, footer, header, aside, input, select, textarea',
    )
    .remove();
  root.find('br').replaceWith('\n');
  root.find('p, li, h1, h2, h3, h4, h5, h6, tr, div, section, article').each((_, el) => {
    $(el).append('\n');
  });
  return cleanTextWhitespace(root.text()).slice(0, maxLength);
}

export function extractSectionTextFromHtml(
  html: string,
  selectors: string[],
  options?: {
    excludeSelectors?: string[];
    minChars?: number;
    maxLength?: number;
  },
): { title: string; text: string } {
  const $ = cheerio.load(html);
  const title = cleanTextWhitespace(
    $('h1').first().text() ||
      $('meta[property="og:title"]').attr('content') ||
      $('title').first().text() ||
      '',
  )
    .replace(/\s*\|\s*[^|]+$/, '')
    .trim();

  $(
    'script, style, noscript, svg, iframe, canvas, template, nav, footer, header, aside',
  ).remove();

  if (options?.excludeSelectors?.length) {
    for (const sel of options.excludeSelectors) {
      $(sel).remove();
    }
  }

  const minChars = options?.minChars ?? 160;
  const maxLength = options?.maxLength ?? 10_000;

  let chosenHtml = '';
  for (const selector of selectors) {
    const matched = $(selector);
    if (matched.length === 0) continue;

    // Combine matched elements if selector targets multiple text blocks (e.g. .cmp-text)
    const parts: string[] = [];
    matched.each((_, el) => {
      const snippet = $(el).html() || '';
      if (snippet.trim()) parts.push(snippet);
    });
    const combined = htmlToCleanText(parts.join('\n'), maxLength);
    if (combined.length >= minChars) {
      chosenHtml = combined;
      break;
    }
  }

  if (!chosenHtml) {
    chosenHtml = htmlToCleanText($('body').html() || '', maxLength);
  }

  return { title, text: chosenHtml };
}

const TURKISH_MONTHS: Record<string, number> = {
  ocak: 1,
  şubat: 2,
  mart: 3,
  nisan: 4,
  mayıs: 5,
  haziran: 6,
  temmuz: 7,
  ağustos: 8,
  eylül: 9,
  ekim: 10,
  kasım: 11,
  aralık: 12,
};

function formatIsoDate(year: number, month: number, day: number): string | undefined {
  if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }
  if (new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day) return undefined;
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function parseTurkishDateToIso(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const input = raw.trim();
  if (!input) return undefined;

  // ISO YYYY-MM-DD...
  const isoMatch = input.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return formatIsoDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3]),
    );
  }

  // .NET /Date(1767214800000)/
  const dotnetMatch = input.match(/\/Date\((\d+)\)\//);
  if (dotnetMatch) {
    const d = new Date(Number(dotnetMatch[1]));
    if (!Number.isNaN(d.getTime())) {
      return istanbulDay(d.getTime());
    }
  }

  // DD.MM.YYYY or DD/MM/YYYY
  const dmyMatch = input.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (dmyMatch) {
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;
    return formatIsoDate(year, Number(dmyMatch[2]), Number(dmyMatch[1]));
  }

  // Verbal Turkish date: "31 Aralık 2026"
  const lower = toTurkishLower(input);
  const verbal = lower.match(
    /(\d{1,2})\s+(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+(\d{4})/,
  );
  if (verbal) {
    const month = TURKISH_MONTHS[verbal[2]];
    if (month) {
      return formatIsoDate(Number(verbal[3]), month, Number(verbal[1]));
    }
  }

  return undefined;
}

export function extractDateRangeFromText(text: string): {
  startDate?: string;
  endDate?: string;
} {
  const lower = toTurkishLower(text.slice(0, 5000));
  // Prefer an explicit participation window over dates in a points/settlement clause.
  const explicit = lower.split(/\n|[.!?]\s+/)
    .find(line => /kampanya.{0,100}tarihleri\s+arasında\s+geçerli/.test(line));
  const window = parseWindow(explicit ?? lower);
  if (!window || (window.startDate && window.endDate && window.startDate > window.endDate)) return {};
  return window;
}

function parseWindow(lower: string): { startDate?: string; endDate?: string } | undefined {

  // Pattern 1: "1 - 31 Aralık 2026"
  const sameMonth = lower.match(
    /(?<!\d)(\d{1,2})\s*[-–]\s*(\d{1,2})\s+(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+(\d{4})/,
  );
  if (sameMonth) {
    const month = TURKISH_MONTHS[sameMonth[3]];
    const year = Number(sameMonth[4]);
    return {
      startDate: formatIsoDate(year, month, Number(sameMonth[1])),
      endDate: formatIsoDate(year, month, Number(sameMonth[2])),
    };
  }

  // Pattern 2: "16 Kasım - 31 Aralık 2026" or "21 Aralık 2026 - 6 Ocak 2027"
  const twoVerbal = lower.match(
    /(\d{1,2})\s+(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(?:\s+(\d{4}))?\s*[-–]\s*(\d{1,2})\s+(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+(\d{4})/,
  );
  if (twoVerbal) {
    const m1 = TURKISH_MONTHS[twoVerbal[2]];
    const m2 = TURKISH_MONTHS[twoVerbal[5]];
    const y2 = Number(twoVerbal[6]);
    const y1 = twoVerbal[3] ? Number(twoVerbal[3]) : m1 > m2 ? y2 - 1 : y2;
    return {
      startDate: formatIsoDate(y1, m1, Number(twoVerbal[1])),
      endDate: formatIsoDate(y2, m2, Number(twoVerbal[4])),
    };
  }

  // Pattern 3: "01.12.2026 - 31.12.2026"
  const twoNumeric = lower.match(
    /(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\s*[-–]\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/,
  );
  if (twoNumeric) {
    return {
      startDate: parseTurkishDateToIso(twoNumeric[1]),
      endDate: parseTurkishDateToIso(twoNumeric[2]),
    };
  }

  // Pattern 4: "31 Aralık 2026 tarihine kadar"
  const until = /(\d{1,2}\s+(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+\d{4})\s*tarihine\s+kadar/g;
  for (const match of lower.matchAll(until)) {
    const before = lower.slice(Math.max(0, match.index - 65), match.index);
    const after = lower.slice(match.index + match[0].length).split(/[.!?\n]/)[0].slice(0, 180);
    if (/yüklen|kullanılma|harcanma|açık kal|geri alın|devam ettir|yansıtıl/.test(after)) continue;
    if (/kampanya.{0,65}$/.test(before) || /katıl|başvur|geçerli fırsat/.test(after)) {
      return { endDate: parseTurkishDateToIso(match[1]) };
    }
  }

  return undefined;
}

const turkeyDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function istanbulDay(now = Date.now()): string {
  return turkeyDate.format(now);
}

export function isCampaignExpired(endDate?: string, now = Date.now()): boolean {
  return Boolean(endDate && endDate < istanbulDay(now));
}

function rewardDates(terms: string) {
  let rewardLoadDate: string | undefined;
  let rewardExpiryDate: string | undefined;
  const date = String.raw`(?:\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\s+[a-zçğıöşü]+\s+\d{4})`;
  const load = new RegExp(String.raw`(${date})(?:\s+tarihin(?:de|e kadar)|['’]?[dt][ae])[^.;\n]{0,90}?(?:yüklenecek|yüklenir|yansıyacak|yansıtılacak|yatırılacak)`);
  const expiry = new RegExp(String.raw`(?:son kullan(?:ım|ma) tarihi\s*:?\s*(${date})|(${date})(?:\s+tarihine|['’]?y?[ae]) kadar (?:kullanıl|harcan))`);
  for (const clause of toTurkishLower(terms).split(/\n|[;.!?]\s+/)) {
    if (!/\d/.test(clause) || /ilave\s+\w*puan/.test(clause)) continue;
    const end = clause.match(expiry);
    rewardExpiryDate ??= parseTurkishDateToIso(end?.[1] ?? end?.[2]);
    if (!/(?:borç|iptal|iade edil)/.test(clause)) {
      rewardLoadDate ??= parseTurkishDateToIso(clause.match(load)?.[1]);
    }
  }
  return { rewardLoadDate, rewardExpiryDate };
}

export function isCampaignListing(terms: string): boolean {
  const lower = toTurkishLower(terms);
  return lower.includes('kampanyalarda ara') && lower.includes('kampanyaları filtrele') &&
    !/(?:kampanya koşulları|katılım koşulları|kampanya detayları)/.test(lower);
}

export function slugifyTurkish(input: string): string {
  return toTurkishLower(input)
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function normalizeUrlForDedup(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = parsed.pathname.toLowerCase().replace(/\/+$/, '');
    return `${host}${pathname}`;
  } catch {
    return rawUrl.trim().toLowerCase().replace(/\/+$/, '');
  }
}

const STOP_WORDS = new Set([
  've',
  'ile',
  'icin',
  'ozel',
  'varan',
  'tl',
  'tlye',
  'kampanya',
  'kampanyasi',
  'firsati',
  'harcamalariniza',
  'alisverislerinize',
  'uzeri',
  'kazan',
  'kazanin',
  'toplam',
]);

export function tokenizeTurkishTitle(title: string): Set<string> {
  const slug = slugifyTurkish(title);
  const tokens = slug
    .split('-')
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
  return new Set(tokens);
}

export function areTitlesSimilar(a: string, b: string): boolean {
  const normA = slugifyTurkish(a);
  const normB = slugifyTurkish(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  // Guard: if both titles state distinct explicit TL amounts (e.g. 2.000 TL vs 10.000 TL), treat as distinct campaigns
  const numsA = [...toTurkishLower(a).matchAll(/(\d[\d.,]*)\s*tl/g)]
    .map((m) => parseTurkishNumber(m[1]))
    .filter((n): n is number => n !== null);
  const numsB = [...toTurkishLower(b).matchAll(/(\d[\d.,]*)\s*tl/g)]
    .map((m) => parseTurkishNumber(m[1]))
    .filter((n): n is number => n !== null);
  if (numsA.length > 0 && numsB.length > 0) {
    const maxA = Math.max(...numsA);
    const maxB = Math.max(...numsB);
    if (maxA !== maxB && Math.abs(maxA - maxB) / Math.max(maxA, maxB) >= 0.25) {
      return false;
    }
  }

  if (
    normA.length >= 18 &&
    normB.length >= 18 &&
    (normA.includes(normB) || normB.includes(normA))
  ) {
    return true;
  }

  const tokA = tokenizeTurkishTitle(a);
  const tokB = tokenizeTurkishTitle(b);
  if (tokA.size === 0 || tokB.size === 0) return false;

  let overlap = 0;
  for (const tok of tokA) {
    if (tokB.has(tok)) overlap++;
  }
  const minSize = Math.min(tokA.size, tokB.size);
  const unionSize = tokA.size + tokB.size - overlap;
  const jaccard = overlap / unionSize;
  const containment = overlap / minSize;
  return jaccard >= 0.62 || (minSize >= 4 && containment >= 0.85);
}

function classifyFromText(lower: string): CampaignCategory | null {
  if (
    /(?:otomatik\s+fatura|fatura\s+(?:ödeme\s+)?talimat|cep\s+telefonu\s+otomatik\s+fatura|fatura\s+kampanyas|fatura\s+ödemelerin)/.test(
      lower,
    )
  ) {
    return 'fatura';
  }
  if (
    /(?:akaryakıt|otogaz|yakıt|opet|sunpet|shell|petrol\s+ofisi|totalenergies|aytemiz|tp\s+petrol|şarj\s+istasyon|elektrikli\s+araç\s+şarj|utts)/.test(
      lower,
    )
  ) {
    return 'akaryakit';
  }
  if (
    /(?:ilk\s+(?:kez|defa)\s+(?:müşteri|kart|bankkart|kredi\s+kart|axess|wings|qnb|yapı\s+kredi|garanti|denizbank|teb|paraf)|yeni\s+müşteri|müşteri\s+olanlara|uzaktan\s+müşteri|ilk\s+bankkart|ilk\s+kredi\s+kart)/.test(
      lower,
    )
  ) {
    return 'yeni_musteri';
  }
  if (
    /(?:market|süpermarket|gıda\s+alışveriş|migros|carrefour|a101|bim|şok\s+market|macrocenter|file\s+market|getir\s*büyük|pazarama\s+market|bakkal|manav)/.test(
      lower,
    )
  ) {
    return 'market';
  }
  if (
    /(?:seyahat|otel|tatil|uçak\s+bileti|havayolu|hava\s+yolu|pegasus|thy|turkish\s+airlines|ajet|jolly|setur|etstur|ets\s+|tatilbudur|tatilsepeti|konaklama|araç\s+kiralama|mil\s+puan|uçuş|tur\s+rezervasyon|yurt\s*dışı\s+harcama)/.test(
      lower,
    )
  ) {
    return 'seyahat';
  }
  if (
    /(?:restoran|kafe|cafe|yeme[\s-]içme|yemeksepeti|getiryemek|trendyol\s+yemek|kahve|fast\s+food|lokanta)/.test(
      lower,
    )
  ) {
    return 'yeme_icme';
  }
  if (
    /(?:eğitim|okul|üniversite|hastane|sağlık|eczane|diş|klinik|kırtasiye|kurs|özel\s+okul)/.test(
      lower,
    )
  ) {
    return 'saglik_egitim';
  }
  if (
    /(?:taksitli\s+nakit\s+avans|faizsiz\s+kredi|ihtiyaç\s+kredisi|nakit\s+avans|taksitli\s+avans|kmh|kurtaran\s+hesap|ek\s+hesap|%0\s+faizli\s+nakit)/.test(
      lower,
    )
  ) {
    return 'nakit_kredi';
  }
  if (
    /(?:e-ticaret|eticaret|trendyol|hepsiburada|amazon|n11|pazarama|çiçeksepeti|turkcell\s+pasaj|giyim|kozmetik|elektronik|beyaz\s+eşya|mobilya|zara|inditex|boyner|teknosa|mediamarkt|vatan\s+bilgisayar|alışveriş|yılbaşı\s+alışveriş|yeni\s+yıl\s+alışveriş)/.test(
      lower,
    )
  ) {
    return 'alisveris';
  }
  return null;
}

export function classifyCampaignCategory(
  title: string,
  sourceCategoryHint?: string,
  fallbackText?: string,
): CampaignCategory {
  // Prioritize title first so boilerplate exclusions in rawTermsText never misclassify
  const safeTitle = typeof title === 'string' ? title : '';
  const titleMatch = classifyFromText(toTurkishLower(safeTitle));
  if (titleMatch) return titleMatch;

  if (typeof sourceCategoryHint === 'string' && sourceCategoryHint.trim()) {
    const hintMatch = classifyFromText(toTurkishLower(sourceCategoryHint));
    if (hintMatch) return hintMatch;
  }

  if (typeof fallbackText === 'string' && fallbackText.trim()) {
    // Only scan the opening 350 chars of terms (typically the main offer, before exclusions)
    const lead = toTurkishLower(fallbackText.slice(0, 350));
    const leadMatch = classifyFromText(lead);
    if (leadMatch) return leadMatch;
  }

  return 'diger';
}

const BANK_DEFAULT_REWARD_UNIT: Record<BankId, string> = {
  garanti: 'Bonus',
  yapikredi: 'Worldpuan',
  isbank: 'MaxiPuan',
  akbank: 'Chip-Para',
  qnb: 'ParaPuan',
  ziraat: 'Jest Lira',
  vakifbank: 'Worldpuan',
  halkbank: 'ParafPara',
  denizbank: 'MaxiPuan',
  teb: 'İndirim',
};

export function extractRewardText(
  bankId: BankId,
  title: string,
  rawTermsText: string,
  rewardAmountTL: number | null,
): string {
  const titleClean = title.trim();
  const titleLower = toTurkishLower(titleClean);

  // 1. Check title first for explicit % discount (e.g. "%10 indirim") when title has no TL amount
  if (!/\d[\d.,]*\s*tl/i.test(titleClean)) {
    const titlePct = titleLower.match(
      /%\s*(\d+(?:[.,]\d+)?)(?:['’]?(?:ye|ya)?\s*varan)?\s*(?:ek\s+|anında\s+|nakit\s+)?(indirim|iade|puan|bonus)/,
    );
    if (titlePct) {
      return `%${titlePct[1]} ${titlePct[2].charAt(0).toLocaleUpperCase('tr-TR') + titlePct[2].slice(1)}`;
    }
    const titleTaksit = titleClean.match(
      /(?:peşin\s+fiyatına\s+|vade\s+farksız\s+|\+\s*)?(\d+)\s*(?:aya\s+varan\s+)?taksit/i,
    );
    if (titleTaksit) {
      return titleTaksit[0].trim();
    }
  }

  const combined = `${titleClean}\n${rawTermsText.slice(0, 500)}`;
  const lower = toTurkishLower(combined);

  // Check %0 interest loan / TNA offers
  const zeroInterest = combined.match(
    /([\d.,]+(?:\s*bin)?)\s*TL(?:['’]?(?:ye|ya)\s*(?:varan|kadar))?\s*(?:%0|sıfır|faizsiz)[^.\n]{0,30}(?:kredi|taksitli\s+nakit\s+avans|taksitli\s+avans|nakit\s+avans|nakit)/i,
  );
  if (zeroInterest) {
    return `${zeroInterest[1]} TL %0 Faizli Nakit / TNA`;
  }
  const zeroInterestRev = combined.match(
    /(?:%0\s+faizli|faizsiz)[^.\n]{0,25}([\d.,]+(?:\s*bin)?)\s*TL(?:['’]?(?:ye|ya)\s*(?:varan|kadar))?\s*(?:kredi|taksitli\s+nakit\s+avans|taksitli\s+avans|nakit)/i,
  );
  if (zeroInterestRev) {
    return `${zeroInterestRev[1]} TL %0 Faizli Nakit / TNA`;
  }

  // Check explicit currency/point unit in title first, then lead terms
  const unitRegex =
    /([\d.,]+(?:\s*bin)?)\s*TL(?:['’]?(?:ye|ya)\s*(?:varan|kadar))?\s*(Bonus|Worldpuan|MaxiPuan|PazaramaPuan|Opet\s+Puan|Chip-?Para|ParafPara|ParaPuan|Jest\s+Lira|Bankkart\s+Lira|Nakit\s+İade|İade|İndirim|Mil\s+Puan|Puan)/i;
  const unitMatch = titleClean.match(unitRegex) ?? combined.match(unitRegex);
  if (unitMatch) {
    const num = parseTurkishNumber(unitMatch[1]);
    const formatted = num ? num.toLocaleString('tr-TR') : unitMatch[1];
    if (rewardAmountTL && num !== rewardAmountTL) {
      return rewardAmountTL.toLocaleString('tr-TR') + ' TL ' + unitMatch[2];
    }
    const hasVaran = /varan|kadar/i.test(unitMatch[0]);
    return `${formatted} TL${hasVaran ? "'ye varan" : ''} ${unitMatch[2].replace(/\s+/g, ' ').trim()}`;
  }

  if (rewardAmountTL && rewardAmountTL > 0) {
    const unit = BANK_DEFAULT_REWARD_UNIT[bankId];
    return `${rewardAmountTL.toLocaleString('tr-TR')} TL ${unit}`;
  }

  // Percentage discount in lead terms
  const pctMatch = lower.match(/%\s*(\d+(?:[.,]\d+)?)(?:['’]?(?:ye|ya)?\s*varan)?\s*(?:ek\s+|anında\s+|nakit\s+)?(indirim|iade|puan|bonus)/);
  if (pctMatch) {
    return `%${pctMatch[1]} ${pctMatch[2].charAt(0).toLocaleUpperCase('tr-TR') + pctMatch[2].slice(1)}`;
  }

  // Installment offer
  const taksitMatch = combined.match(/(?:peşin\s+fiyatına\s+|vade\s+farksız\s+|\+\s*)?(\d+)\s*(?:aya\s+varan\s+)?taksit/i);
  if (taksitMatch) {
    return taksitMatch[0].trim();
  }

  return `${BANK_MAP[bankId].shortName} Kampanya Avantajı`;
}

const EXTRA_CARD_KEYWORDS: Record<BankId, string[]> = {
  garanti: ['Bonus', 'Bonus Genç', 'Money Bonus', 'Bonus Troy', 'Paracard Bonus', 'Flexi', 'Shop&Fly', 'Miles&Smiles', 'American Express'],
  yapikredi: ['Worldcard', 'World Gold', 'World Platinum', 'TLcard', 'Adios', 'Crystal', 'Play', 'Chippin', 'TROY'],
  isbank: ['Maximum', 'Maximiles', 'Privia', 'Bankamatik Kartı', 'MaxiPara', 'İşCep'],
  akbank: ['Axess', 'Axess Troy', 'Wings', 'Free', 'Akbank Kart', 'Juzdan'],
  qnb: ['QNB Kredi Kartı', 'CardFinans', 'QNB First', 'QNB Xtra', 'QNB Nakit', 'Fix Card', 'QNB Miles&Smiles'],
  ziraat: ['Bankkart', 'Bankkart Jest', 'Bankkart Prestij', 'Bankkart Genç', 'Bankkart Combo'],
  vakifbank: ['VakıfBank Worldcard', 'TROY Worldcard', 'Platinum Plus', 'Rail&Miles'],
  halkbank: ['Paraf', 'Parafly', 'Paraf Premium', 'Parafree'],
  denizbank: ['DenizBank Maximum', 'DenizKartım', 'Net Kart', 'MobilDeniz', 'DenizBonus'],
  teb: ['TEB Bonus', 'CEPTETEB Kredi Kartı', 'TEB Sade Kart', 'TEB Banka Kartı', 'Yıldız Priority'],
};

export function extractCardBrands(
  bankId: BankId,
  title: string,
  rawTermsText: string,
): string[] {
  const haystack = toTurkishLower(`${title} ${rawTermsText.slice(0, 1800)}`);
  const found: string[] = [];

  for (const brand of EXTRA_CARD_KEYWORDS[bankId]) {
    const needle = toTurkishLower(brand);
    // Avoid tagging excluded cards if they only appear right before "hariç" or "dahil değil"
    const idx = haystack.indexOf(needle);
    if (idx === -1) continue;
    const after = haystack.slice(idx, idx + needle.length + 70);
    if (/(?:hariç|dahil\s+değil|kapsam\s+dışı)/.test(after) && !toTurkishLower(title).includes(needle)) {
      continue;
    }
    found.push(brand);
    if (found.length >= 4) break;
  }

  if (found.length === 0) {
    return [BANK_MAP[bankId].cardBrands[0]];
  }
  return found;
}

export function extractParticipationMethod(
  bankId: BankId,
  rawTermsText: string,
): string {
  const lower = toTurkishLower(rawTermsText);
  const bankMeta = BANK_MAP[bankId];

  const smsMatch = rawTermsText.match(
    /([A-ZÇĞİÖŞÜ0-9]{3,20})\s+yaz(?:ıp|arak)\s+(\d{4})['’]?[ae]\s*(?:SMS|mesaj)/i,
  );
  const hasAppJoin =
    /(?:hemen\s+katıl|katıl\s+buton|uygulama(?:sından|dan)\s+katıl|kartınla\s+kazan|bonusflaş|juzdan|world\s+mobil|maximum\s+mobil|işcep|bankkart\s+mobil|paraf\s+mobil|denizkartım|cepteteb\s+mobil|qnb\s+mobil)/.test(
      lower,
    );

  if (hasAppJoin && smsMatch) {
    return `Harcama öncesi ${bankMeta.mobileApp} 'Hemen Katıl' veya ${smsMatch[1]} yazıp ${smsMatch[2]}'e SMS`;
  }
  if (hasAppJoin) {
    return `Harcama öncesi ${bankMeta.mobileApp} üzerinden 'Hemen Katıl'`;
  }
  if (smsMatch) {
    return `Harcama öncesi ${smsMatch[1]} yazıp ${smsMatch[2]}'e SMS gönderimi`;
  }
  if (/otomatik\s+fatura|talimat/.test(lower)) {
    return `${bankMeta.mobileApp} üzerinden yeni otomatik fatura ödeme talimatı tanımlama`;
  }
  if (/müşteri\s+ol|uzaktan\s+müşteri/.test(lower)) {
    return `${bankMeta.mobileApp} üzerinden uzaktan yeni müşteri başvurusu`;
  }
  return `${bankMeta.mobileApp} / ${bankMeta.shortName} kanallarından katılım`;
}

export function sanitizePlainText(input?: string | null, maxLength = 2_000): string {
  if (!input || typeof input !== 'string') return '';
  // Always decode HTML tags and entities (e.g. <h2>, &rsquo;, &amp;, &#39;, &nbsp;)
  const hasHtmlOrEntity = /<[a-z/!][^>]*>|&(?:#\d+|#x[\da-f]+|[a-z]{2,10});/i.test(input);
  const cleaned = hasHtmlOrEntity
    ? htmlToCleanText(input, maxLength)
    : cleanTextWhitespace(input).slice(0, maxLength);
  return cleaned.replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function buildShortSummary(
  draft: CampaignDraft,
  analyzedSummary: string,
): string {
  const sanitizedCurated = sanitizePlainText(draft.shortSummary, 450);
  if (sanitizedCurated.length >= 30) {
    return sanitizedCurated;
  }

  const sanitizedTeaser = sanitizePlainText(draft.teaserText, 500);
  const candidateLead =
    sanitizedTeaser.length >= 25
      ? sanitizedTeaser
      : sanitizePlainText(
          draft.rawTermsText.split('\n').find((line) => line.length >= 45) ||
            draft.title,
          500,
        );

  // Extract first crisp sentence up to ~175 chars
  const firstSentenceMatch = candidateLead.match(/^(.{35,190}?[.!?])(?:\s|$)/);
  let lead = firstSentenceMatch
    ? firstSentenceMatch[1].trim()
    : candidateLead.slice(0, 170).trim();
  if (lead.length >= 168 && !/[.!?]$/.test(lead)) {
    lead = `${lead.replace(/\s+\S*$/, '')}...`;
  }

  if (analyzedSummary && !lead.toLowerCase().includes('kritik tuzak')) {
    const shortRiskNote = analyzedSummary.split('.')[0]?.trim();
    if (shortRiskNote && lead.length + shortRiskNote.length <= 295) {
      return `${lead} ${shortRiskNote}.`;
    }
  }

  return lead;
}

export function buildCampaign(
  draft: CampaignDraft,
  checkedAt = new Date().toISOString(),
): Campaign {
  const cleanTerms = cleanTextWhitespace(
    /<[a-z/!][^>]*>|&(?:#\d+|#x[\da-f]+|[a-z]{2,10});/i.test(draft.rawTermsText)
      ? htmlToCleanText(draft.rawTermsText, 12_000)
      : draft.rawTermsText,
  ).slice(0, 12_000);
  const title = sanitizePlainText(draft.title, 260);
  const dateRange = extractDateRangeFromText(cleanTerms);
  let { rewardLoadDate, rewardExpiryDate } = rewardDates(cleanTerms);
  const useWindow = (rewardLoadDate && draft.endDate === rewardLoadDate) ||
    (rewardExpiryDate && draft.endDate === rewardExpiryDate) ||
    /kampanya.{0,100}tarihleri\s+arasında\s+geçerli/.test(toTurkishLower(cleanTerms));
  const endDate = (useWindow && dateRange.endDate) || draft.endDate || dateRange.endDate;
  const start = (useWindow && dateRange.startDate) || draft.startDate || dateRange.startDate;
  const startDate = endDate && start && start > endDate ? undefined : start;

  if (startDate && rewardLoadDate && rewardLoadDate < startDate) rewardLoadDate = undefined;
  if (startDate && rewardExpiryDate && rewardExpiryDate < startDate) rewardExpiryDate = undefined;
  const analyzed = analyzeCampaignText(cleanTerms, { title, startDate, endDate });

  const rewardAmountTL =
    draft.rewardAmountTL !== undefined
      ? draft.rewardAmountTL
      : analyzed.rewardAmountTL;
  // Prefer analyzer's total/multi-step minSpendTL when available so single-tx research hints
  // never inflate effectiveReturnPct; fall back to draft.minSpendTL only when analyzer returns null
  const minSpendTL =
    analyzed.minSpendTL !== null
      ? analyzed.minSpendTL
      : (draft.minSpendTL ?? null);

  const { perTransactionTL, transactionCount, discountPct } = analyzed;
  const effectiveReturnPct = effectiveReturn(rewardAmountTL, minSpendTL, discountPct);

  const category =
    draft.category ??
    classifyCampaignCategory(title, draft.sourceCategoryHint, cleanTerms);

  const id =
    draft.id?.trim() || `${draft.bankId}-${slugifyTurkish(title).slice(0, 52)}`;

  const rewardText =
    sanitizePlainText(draft.rewardText, 120) ||
    extractRewardText(draft.bankId, title, cleanTerms, rewardAmountTL);

  const cardBrands =
    draft.cardBrands && draft.cardBrands.length > 0
      ? draft.cardBrands
      : extractCardBrands(draft.bankId, title, cleanTerms);

  const participationMethod =
    sanitizePlainText(draft.participationMethod, 240) ||
    extractParticipationMethod(draft.bankId, cleanTerms);

  const shortSummary = buildShortSummary(draft, analyzed.summary);

  return {
    id,
    bankId: draft.bankId,
    title,
    shortSummary,
    rewardText,
    rewardAmountTL,
    minSpendTL,
    perTransactionTL,
    transactionCount,
    discountPct,
    effectiveReturnPct,
    category,
    startDate,
    endDate,
    rewardLoadDate,
    rewardExpiryDate,
    isOngoing: !endDate && draft.isOngoing === true,
    officialUrl: draft.officialUrl.trim(),
    cardBrands,
    participationMethod,
    hasClawbackRisk: analyzed.hasClawbackRisk,
    commitmentMonths: analyzed.commitmentMonths,
    bonusExpiryDays: analyzed.bonusExpiryDays,
    riskScore: analyzed.riskScore,
    riskLevel: analyzed.riskLevel,
    restrictions: analyzed.restrictions,
    checklist: analyzed.checklist,
    rawTermsText: cleanTerms,
    highlightSpans: analyzed.highlightSpans,
    sourceType: draft.sourceType,
    lastCheckedAt: checkedAt,
    ...(draft.isFeaturedTrap ? { isFeaturedTrap: true } : {}),
  };
}

// ---------------------------------------------------------------------------
// Baseline Verified Research Loader (data/research/*.json)
// ---------------------------------------------------------------------------

interface ResearchFileSchema {
  researchedAt?: string;
  campaigns?: ResearchCampaignItem[];
}

let cachedResearchByBank: Map<BankId, ResearchCampaignItem[]> | null = null;

function loadAllResearchFiles(): Map<BankId, ResearchCampaignItem[]> {
  if (cachedResearchByBank) return cachedResearchByBank;

  const map = new Map<BankId, ResearchCampaignItem[]>();
  const researchDir = path.resolve(process.cwd(), 'data', 'research');

  if (fs.existsSync(researchDir)) {
    const files = fs
      .readdirSync(researchDir)
      .filter((name) => name.endsWith('.json'))
      .sort();

    for (const file of files) {
      try {
        const raw = fs.readFileSync(path.join(researchDir, file), 'utf-8');
        const parsed = JSON.parse(raw) as ResearchFileSchema;
        if (!Array.isArray(parsed.campaigns)) continue;

        for (const item of parsed.campaigns) {
          if (!item?.bankId || !item?.title || !item?.rawTermsText) continue;
          const existing = map.get(item.bankId) ?? [];
          const researchedAt = item.researchedAt || parsed.researchedAt;
          if (!researchedAt || !Number.isFinite(Date.parse(researchedAt))) continue;
          existing.push({ ...item, researchedAt });
          map.set(item.bankId, existing);
        }
      } catch (err) {
        console.error(`[scraper/base] Research dosyası okunamadı (${file}):`, err);
      }
    }
  }

  cachedResearchByBank = map;
  return map;
}

export function getBaselineCampaignsForBank(
  bankId: BankId,
): ResearchCampaignItem[] {
  return loadAllResearchFiles().get(bankId) ?? [];
}

// ---------------------------------------------------------------------------
// Diverse High-Signal Candidate Selector
// ---------------------------------------------------------------------------

const CATEGORY_PRIORITY: Record<CampaignCategory, number> = {
  fatura: 100,
  yeni_musteri: 92,
  market: 88,
  akaryakit: 86,
  alisveris: 80,
  seyahat: 78,
  nakit_kredi: 72,
  yeme_icme: 65,
  saglik_egitim: 60,
  diger: 30,
};

export function selectDiverseCandidates<T extends CandidateItem>(
  candidates: T[],
  options: {
    bankId: BankId;
    maxCount?: number;
    maxPerCategory?: number;
  },
): T[] {
  const maxCount = options.maxCount ?? 9;
  const maxPerCategory = options.maxPerCategory ?? 2;
  const baseline = getBaselineCampaignsForBank(options.bankId);
  const baselineUrls = new Set(
    baseline.map((b) => normalizeUrlForDedup(b.officialUrl)),
  );

  // Deduplicate candidates by normalized URL first
  const seenUrls = new Set<string>();
  const unique: T[] = [];
  for (const item of candidates) {
    if (!item.url || !item.title || item.title.trim().length < 6) continue;
    if (isCampaignExpired(item.endDate)) continue;
    const normUrl = normalizeUrlForDedup(item.url);
    if (seenUrls.has(normUrl)) continue;
    seenUrls.add(normUrl);
    unique.push(item);
  }

  const scored = unique.map((item) => {
    const normUrl = normalizeUrlForDedup(item.url);
    const matchesBaseline =
      baselineUrls.has(normUrl) ||
      baseline.some((b) => areTitlesSimilar(b.title, item.title));
    const category = classifyCampaignCategory(
      item.title,
      item.categoryHint,
      item.teaser,
    );
    const lowerTitle = toTurkishLower(item.title);
    let score = CATEGORY_PRIORITY[category] ?? 30;
    if (matchesBaseline) score += 200;
    if (/otomatik\s+fatura|talimat/.test(lowerTitle)) score += 60;
    if (/\d[\d.,]*\s*tl/.test(lowerTitle)) score += 18;
    if (/taksit/.test(lowerTitle) && !/\d[\d.,]*\s*tl/.test(lowerTitle)) score -= 12;
    if (/çekiliş|hediye\s+çeki/.test(lowerTitle)) score -= 15;
    return { item, category, score, matchesBaseline };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected: T[] = [];
  const catCounts = new Map<CampaignCategory, number>();

  // Pass 1: Respect per-category diversity cap (baseline matches bypass cap so flagship campaigns refresh live)
  for (const entry of scored) {
    if (selected.length >= maxCount) break;
    const count = catCounts.get(entry.category) ?? 0;
    if (!entry.matchesBaseline && count >= maxPerCategory) continue;
    selected.push(entry.item);
    catCounts.set(entry.category, count + 1);
  }

  // Pass 2: Fill remaining slots if still under target
  if (selected.length < maxCount) {
    const pickedUrls = new Set(selected.map((s) => normalizeUrlForDedup(s.url)));
    for (const entry of scored) {
      if (selected.length >= maxCount) break;
      const norm = normalizeUrlForDedup(entry.item.url);
      if (pickedUrls.has(norm)) continue;
      selected.push(entry.item);
      pickedUrls.add(norm);
    }
  }

  return selected;
}

// ---------------------------------------------------------------------------
// Deduplication & Merge Engine (Live + Verified Research Baseline)
// ---------------------------------------------------------------------------

export function mergeLiveWithBaseline(
  bankId: BankId,
  liveDrafts: CampaignDraft[],
  checkedAt: string,
): { campaigns: Campaign[]; liveCount: number; snapshotCount: number } {
  const baselineItems = getBaselineCampaignsForBank(bankId);
  const matchedBaselineIds = new Set<string>();
  const finalCampaigns: Campaign[] = [];
  const usedIds = new Set<string>();
  const usedUrls = new Set<string>();

  const ensureUniqueId = (baseId: string): string => {
    let candidate = baseId;
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${baseId}-${suffix++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  // Pre-filter valid unique live drafts
  const validLive: Array<{ draft: CampaignDraft; cleanTerms: string; normUrl: string }> = [];
  const seenDraftUrls = new Set<string>();
  for (const draft of liveDrafts) {
    const cleanTerms = cleanTextWhitespace(draft.rawTermsText);
    if (cleanTerms.length < 120 || isCampaignListing(cleanTerms)) continue;
    const normUrl = normalizeUrlForDedup(draft.officialUrl);
    if (seenDraftUrls.has(normUrl)) continue;
    seenDraftUrls.add(normUrl);
    validLive.push({ draft, cleanTerms, normUrl });
  }

  // Pass 1: Match live drafts to baseline by EXACT normalized URL first
  const baselineMatchByDraftIdx = new Map<number, ResearchCampaignItem>();
  for (let i = 0; i < validLive.length; i++) {
    const { normUrl } = validLive[i];
    const exactMatch = baselineItems.find(
      (b) => !matchedBaselineIds.has(b.id) && normalizeUrlForDedup(b.officialUrl) === normUrl,
    );
    if (exactMatch) {
      matchedBaselineIds.add(exactMatch.id);
      baselineMatchByDraftIdx.set(i, exactMatch);
    }
  }

  // Pass 2: Fallback fuzzy title matching only for still-unmatched drafts & baselines with compatible categories
  for (let i = 0; i < validLive.length; i++) {
    if (baselineMatchByDraftIdx.has(i)) continue;
    const { draft, cleanTerms } = validLive[i];
    const draftCat =
      draft.category ??
      classifyCampaignCategory(draft.title, draft.sourceCategoryHint, cleanTerms);
    const fuzzyMatch = baselineItems.find(
      (b) =>
        !matchedBaselineIds.has(b.id) &&
        (b.category === draftCat || draftCat === 'diger') &&
        areTitlesSimilar(b.title, draft.title),
    );
    if (fuzzyMatch) {
      matchedBaselineIds.add(fuzzyMatch.id);
      baselineMatchByDraftIdx.set(i, fuzzyMatch);
    }
  }

  // 1. Build live-scraped campaigns, enriching with curated baseline metadata when matched
  for (let i = 0; i < validLive.length; i++) {
    const { draft, cleanTerms, normUrl } = validLive[i];
    if (usedUrls.has(normUrl)) continue;

    const baselineMatch = baselineMatchByDraftIdx.get(i);
    if (baselineMatch) {
      const window = extractDateRangeFromText(cleanTerms);
      const exactUrl = normUrl === normalizeUrlForDedup(baselineMatch.officialUrl);
      const samePeriod = exactUrl && !isCampaignExpired(baselineMatch.endDate, Date.parse(checkedAt)) &&
        (!draft.startDate || draft.startDate === baselineMatch.startDate) &&
        (!draft.endDate || draft.endDate === baselineMatch.endDate) &&
        (!window.startDate || window.startDate === baselineMatch.startDate) &&
        (!window.endDate || window.endDate === baselineMatch.endDate);
      const mergedDraft: CampaignDraft = {
        ...draft,
        id: ensureUniqueId(baselineMatch.id),
        startDate: draft.startDate ?? window.startDate ?? (samePeriod ? baselineMatch.startDate : undefined),
        endDate: draft.endDate ?? window.endDate ?? (samePeriod ? baselineMatch.endDate : undefined),
        // A recurring URL identifies a campaign, but terms and amounts can change.
        category: draft.category ?? classifyCampaignCategory(
          draft.title, draft.sourceCategoryHint ?? baselineMatch.category, cleanTerms,
        ),
        rawTermsText: cleanTerms,
        sourceType: 'live_scraped',
        isFeaturedTrap: draft.isFeaturedTrap ?? baselineMatch.isFeaturedTrap,
      };

      usedUrls.add(normUrl);
      const live = buildCampaign(mergedDraft, checkedAt);
      if (exactUrl && !live.endDate && isCampaignExpired(baselineMatch.endDate, Date.parse(checkedAt))) continue;
      if (!live.hasClawbackRisk) delete live.isFeaturedTrap;
      finalCampaigns.push(live);
    } else {
      const draftCat =
        draft.category ??
        classifyCampaignCategory(draft.title, draft.sourceCategoryHint, cleanTerms);
      const dupLive = finalCampaigns.some(
        (c) => c.category === draftCat && areTitlesSimilar(c.title, draft.title),
      );
      if (dupLive) continue;

      const uniqueId = ensureUniqueId(
        draft.id || `${bankId}-${slugifyTurkish(draft.title).slice(0, 52)}`,
      );
      usedUrls.add(normUrl);
      finalCampaigns.push(
        buildCampaign(
          {
            ...draft,
            id: uniqueId,
            rawTermsText: cleanTerms,
            sourceType: 'live_scraped',
          },
          checkedAt,
        ),
      );
    }
  }

  // 2. Append any unmatched verified baseline campaigns honestly as 'verified_snapshot'
  for (const base of baselineItems) {
    if (matchedBaselineIds.has(base.id)) continue;
    const normUrl = normalizeUrlForDedup(base.officialUrl);
    if (usedUrls.has(normUrl)) continue;

    usedUrls.add(normUrl);
    finalCampaigns.push(
      buildCampaign(
        {
          id: ensureUniqueId(base.id),
          bankId,
          title: base.title,
          shortSummary: base.shortSummary,
          rewardText: base.rewardText,
          rewardAmountTL: base.rewardAmountTL,
          minSpendTL: base.minSpendTL,
          category: base.category,
          startDate: base.startDate,
          endDate: base.endDate,
          isOngoing: base.isOngoing,
          officialUrl: base.officialUrl,
          cardBrands: base.cardBrands,
          participationMethod: base.participationMethod,
          rawTermsText: base.rawTermsText,
          sourceType: 'verified_snapshot',
          isFeaturedTrap: base.isFeaturedTrap,
        },
        base.researchedAt,
      ),
    );
  }

  const now = Date.parse(checkedAt);
  const active = finalCampaigns.filter(c => !isCampaignExpired(c.endDate ?? c.rewardExpiryDate, now));

  // Sort: featured traps & higher risk first for crisp default ordering
  active.sort((a, b) => {
    const trapDiff = Number(Boolean(b.isFeaturedTrap)) - Number(Boolean(a.isFeaturedTrap));
    if (trapDiff !== 0) return trapDiff;
    if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
    return (b.rewardAmountTL ?? 0) - (a.rewardAmountTL ?? 0);
  });

  const liveCount = active.filter((c) => c.sourceType === 'live_scraped').length;
  const snapshotCount = active.length - liveCount;

  return { campaigns: active, liveCount, snapshotCount };
}

// ---------------------------------------------------------------------------
// Standardized Bank Adapter Execution Wrapper
// ---------------------------------------------------------------------------

export async function runBankSync(
  bankId: BankId,
  adapter: () => Promise<LiveAdapterResult>,
): Promise<SyncBankResult> {
  const startedMs = Date.now();
  try {
    const liveResult = await adapter();
    const checkedAt = new Date().toISOString();
    const { campaigns, liveCount, snapshotCount } = mergeLiveWithBaseline(
      bankId,
      liveResult.drafts,
      checkedAt,
    );

    let syncStatus: BankSyncStatus;
    if (liveCount > 0 && snapshotCount === 0 && !liveResult.partialFailures) {
      syncStatus = 'live_scraped';
    } else if (liveCount > 0) {
      syncStatus = 'partial';
    } else if (campaigns.length > 0) {
      syncStatus = 'verified_snapshot';
    } else {
      syncStatus = 'error';
    }

    const noteParts: string[] = [];
    if (liveResult.note) noteParts.push(liveResult.note);
    if (liveCount > 0) {
      noteParts.push(`${liveCount} canlı kampanya tarandı`);
    }
    if (snapshotCount > 0) {
      noteParts.push(`${snapshotCount} doğrulanmış referans kayıt eklendi`);
    }
    if (liveResult.partialFailures && liveResult.partialFailures > 0) {
      noteParts.push(`${liveResult.partialFailures} kaynak veya detay sayfasına ulaşılamadı`);
    }

    return {
      bankId,
      syncStatus,
      liveCount,
      snapshotCount,
      totalCount: campaigns.length,
      campaigns,
      lastAttemptedAt: checkedAt,
      lastSyncedAt: liveCount > 0 ? checkedAt : null,
      durationMs: Date.now() - startedMs,
      scraperNote: noteParts.join(' • ') || undefined,
      error: liveCount === 0 ? 'Canlı kampanya alınamadı.' : undefined,
    };
  } catch (err) {
    const checkedAt = new Date().toISOString();
    const errorMsg = err instanceof Error ? err.message : String(err);
    const { campaigns, liveCount, snapshotCount } = mergeLiveWithBaseline(
      bankId,
      [],
      checkedAt,
    );

    return {
      bankId,
      syncStatus: campaigns.length > 0 ? 'verified_snapshot' : 'error',
      liveCount,
      snapshotCount,
      totalCount: campaigns.length,
      campaigns,
      lastAttemptedAt: checkedAt,
      lastSyncedAt: liveCount > 0 ? checkedAt : null,
      durationMs: Date.now() - startedMs,
      scraperNote:
        campaigns.length > 0
          ? `Canlı tarama hatası nedeniyle doğrulanmış anlık görüntü kullanıldı (${errorMsg})`
          : undefined,
      error: errorMsg,
    };
  }
}
