import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import * as cheerio from 'cheerio';
import type {
  AnalyzeResponse,
  HighlightSpan,
  Restriction,
  RestrictionCategory,
  RiskLevel,
} from '../../shared/types';

export interface AnalyzedCampaignText {
  title: string;
  summary: string;
  riskScore: number;
  riskLevel: RiskLevel;
  hasClawbackRisk: boolean;
  commitmentMonths: number | null;
  bonusExpiryDays: number | null;
  rewardAmountTL: number | null;
  minSpendTL: number | null;
  effectiveReturnPct: number | null;
  restrictions: Restriction[];
  checklist: string[];
  highlightSpans: HighlightSpan[];
  rawText: string;
}

export interface FetchedUrlContent {
  title: string;
  text: string;
  finalUrl: string;
}

interface SentenceChunk {
  text: string;
  lower: string;
  start: number;
  end: number;
}

interface CandidateSpan extends HighlightSpan {
  priority: number;
}

const SEVERITY_PRIORITY: Record<RiskLevel, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const TURKISH_MONTHS: Record<string, number> = {
  ocak: 0,
  şubat: 1,
  mart: 2,
  nisan: 3,
  mayıs: 4,
  haziran: 5,
  temmuz: 6,
  ağustos: 7,
  eylül: 8,
  ekim: 9,
  kasım: 10,
  aralık: 11,
};

const TURKISH_NUMBER_WORDS: Record<string, number> = {
  bir: 1,
  iki: 2,
  üç: 3,
  dört: 4,
  beş: 5,
  altı: 6,
  yedi: 7,
  sekiz: 8,
  dokuz: 9,
  on: 10,
  'on bir': 11,
  onbir: 11,
  'on iki': 12,
  oniki: 12,
  'on sekiz': 18,
  onsekiz: 18,
  'yirmi dört': 24,
  yirmidört: 24,
  'otuz altı': 36,
  otuzaltı: 36,
};

const ABBREVIATIONS = new Set([
  'vb',
  'vs',
  'örn',
  'dr',
  'prof',
  'tl',
  'kr',
  'dk',
  'sn',
  'sa',
  'no',
  'md',
  'mad',
  'mah',
  'cad',
  'sk',
  'apt',
  'şub',
  'a.ş',
  'ltd',
  'şti',
]);

/**
 * Turkish-aware lowercasing using tr-TR locale.
 */
export function toTurkishLower(input: string): string {
  return input.toLocaleLowerCase('tr-TR');
}

/**
 * Turkish-aware lowercasing guaranteed to preserve 1-to-1 UTF-16 character indices
 * so regex offsets map directly back onto rawTermsText.
 */
function toTurkishLowerSameLength(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === 'I') {
      out += 'ı';
    } else if (ch === 'İ') {
      out += 'i';
    } else {
      const lowered = ch.toLocaleLowerCase('tr-TR');
      if (lowered.length === 1) {
        out += lowered;
      } else {
        out += lowered[0] ?? ch;
      }
    }
  }
  return out;
}

/**
 * Splits Turkish campaign text into sentence/bullet chunks while preserving exact
 * [start, end) character offsets in the original text.
 */
function segmentSentences(rawText: string, lowerText: string): SentenceChunk[] {
  const chunks: SentenceChunk[] = [];
  const lineRegex = /[^\r\n]+/g;
  let lineMatch: RegExpExecArray | null;

  while ((lineMatch = lineRegex.exec(rawText)) !== null) {
    const lineStart = lineMatch.index;
    const lineText = lineMatch[0];
    const lineLower = lowerText.slice(lineStart, lineStart + lineText.length);

    let segStart = 0;
    for (let i = 0; i < lineText.length; i++) {
      const ch = lineText[i];
      if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== ';') continue;

      const nextCh = lineText[i + 1];
      const isEndOfLine = i === lineText.length - 1;
      const followedBySpace = nextCh === ' ' || nextCh === '\t';
      if (!isEndOfLine && !followedBySpace) continue;

      if (ch === '.') {
        const before = lineLower.slice(segStart, i).trim();
        // Do not split on leading list index like "1. " or "12. "
        if (/^\d{1,2}$/.test(before)) continue;
        // Do not split on abbreviations like "vb.", "vs."
        const lastWordMatch = before.match(/([a-zçğıöşü.]+)$/i);
        if (lastWordMatch && ABBREVIATIONS.has(lastWordMatch[1])) continue;
      }

      const rawSlice = lineText.slice(segStart, i + 1);
      const trimLead = rawSlice.length - rawSlice.trimStart().length;
      const trimTrail = rawSlice.length - rawSlice.trimEnd().length;
      const start = lineStart + segStart + trimLead;
      const end = lineStart + i + 1 - trimTrail;
      if (end > start) {
        chunks.push({
          text: rawText.slice(start, end),
          lower: lowerText.slice(start, end),
          start,
          end,
        });
      }
      segStart = i + 1;
    }

    if (segStart < lineText.length) {
      const rawSlice = lineText.slice(segStart);
      const trimLead = rawSlice.length - rawSlice.trimStart().length;
      const trimTrail = rawSlice.length - rawSlice.trimEnd().length;
      const start = lineStart + segStart + trimLead;
      const end = lineStart + lineText.length - trimTrail;
      if (end > start) {
        chunks.push({
          text: rawText.slice(start, end),
          lower: lowerText.slice(start, end),
          start,
          end,
        });
      }
    }
  }

  return chunks;
}

/**
 * Parses Turkish formatted numeric amounts like "1.500", "25.000,50", "750", "10 bin".
 */
export function parseTurkishNumber(raw: string): number | null {
  const cleaned = raw.trim().toLocaleLowerCase('tr-TR');
  const binMatch = cleaned.match(/^([\d.,]+)\s*bin$/);
  if (binMatch) {
    const base = parseTurkishNumber(binMatch[1]);
    return base !== null ? Math.round(base * 1000) : null;
  }

  // Handle Turkish thousand dots & decimal comma: 1.500,50 or 2.000
  let normalized = cleaned.replace(/\s+/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(normalized)) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else if (/^\d+,\d+$/.test(normalized)) {
    normalized = normalized.replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+$/.test(normalized)) {
    normalized = normalized.replace(/,/g, '');
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function parseTurkishSmallInt(raw: string): number | null {
  const cleaned = raw.trim().toLocaleLowerCase('tr-TR');
  if (cleaned in TURKISH_NUMBER_WORDS) {
    return TURKISH_NUMBER_WORDS[cleaned];
  }
  const num = Number.parseInt(cleaned, 10);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function parseDateFromTurkish(text: string, fallbackYear?: number): Date | null {
  const numeric = text.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (numeric) {
    const day = Number.parseInt(numeric[1], 10);
    const month = Number.parseInt(numeric[2], 10) - 1;
    let year = Number.parseInt(numeric[3], 10);
    if (year < 100) year += 2000;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month, day));
    }
  }

  const verbal = text.match(
    /(\d{1,2})\s+(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(?:\s+(\d{4}))?/i,
  );
  if (verbal) {
    const day = Number.parseInt(verbal[1], 10);
    const month = TURKISH_MONTHS[verbal[2].toLocaleLowerCase('tr-TR')];
    const year = verbal[3]
      ? Number.parseInt(verbal[3], 10)
      : (fallbackYear ?? new Date().getUTCFullYear());
    if (month !== undefined && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month, day));
    }
  }

  return null;
}

interface CampaignDatePeriod {
  start: Date;
  end: Date;
}

function inferCampaignPeriod(chunks: SentenceChunk[]): CampaignDatePeriod | null {
  const rangeNumericRegex =
    /(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\s*[-–—]\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/;
  const rangeSameMonthRegex =
    /(\d{1,2})\s*[-–—]\s*(\d{1,2})\s+(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+(202\d)/i;
  const rangeFullVerbalRegex =
    /(\d{1,2}\s+(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(?:\s+202\d)?)\s*[-–—]\s*(\d{1,2}\s+(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+202\d)/i;

  const limit = Math.min(chunks.length, 15);
  for (let i = 0; i < limit; i++) {
    const lower = chunks[i].lower;
    // Skip commitment/expiry/load sentences when inferring the campaign's own active window
    if (/(?:geri\s+alın|son\s+kullanım|yüklenecek|yüklenir|devam\s+ettir|tanımlı\s+olması|açık\s+kalması|açık\s+tutulması)/.test(lower)) {
      continue;
    }

    const numRange = lower.match(rangeNumericRegex);
    if (numRange) {
      const start = parseDateFromTurkish(numRange[1]);
      const end = parseDateFromTurkish(numRange[2]);
      if (start && end && end.getTime() >= start.getTime()) {
        return { start, end };
      }
    }

    const sameMonth = lower.match(rangeSameMonthRegex);
    if (sameMonth) {
      const d1 = Number.parseInt(sameMonth[1], 10);
      const d2 = Number.parseInt(sameMonth[2], 10);
      const month = TURKISH_MONTHS[sameMonth[3].toLocaleLowerCase('tr-TR')];
      const year = Number.parseInt(sameMonth[4], 10);
      if (month !== undefined && d1 >= 1 && d2 >= d1 && d2 <= 31) {
        return {
          start: new Date(Date.UTC(year, month, d1)),
          end: new Date(Date.UTC(year, month, d2)),
        };
      }
    }

    const fullVerbal = lower.match(rangeFullVerbalRegex);
    if (fullVerbal) {
      const end = parseDateFromTurkish(fullVerbal[2]);
      const start = parseDateFromTurkish(fullVerbal[1], end?.getUTCFullYear());
      if (start && end && end.getTime() >= start.getTime()) {
        return { start, end };
      }
    }
  }

  // Fallback: single campaign end date like "31 Aralık 2026 tarihine kadar"
  for (let i = 0; i < limit; i++) {
    const lower = chunks[i].lower;
    if (/(?:geri\s+alın|son\s+kullanım|yüklenecek|yüklenir|devam\s+ettir|tanımlı\s+olması|açık\s+kalması)/.test(lower)) {
      continue;
    }
    const d = parseDateFromTurkish(lower);
    if (d) {
      const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
      return { start, end: d };
    }
  }

  return null;
}

function extractCommitmentMonths(
  lowerSentence: string,
  campaignPeriod?: CampaignDatePeriod | null,
): number | null {
  const numPattern =
    '(?:\\d+|bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on(?:\\s*bir|\\s*iki|\\s*sekiz)?|yirmi\\s*dört|otuz\\s*altı)';

  // Day-based long lock-in: e.g. "en az 365 gün iptal etmemesi", "180 gün açık kalması"
  const dayLockMatch = lowerSentence.match(
    /(?:en\s+az\s+)?(\d{2,3})\s*gün\s*(?:boyunca|süreyle|süresince|içinde|içerisinde)?\s*(?:açık|aktif|devam|iptal\s+etme|iptal\s+edilme|kapatmama|kapatılma|taahhüt)/i,
  );
  if (dayLockMatch) {
    const days = Number.parseInt(dayLockMatch[1], 10);
    if (days >= 60 && days <= 1825) {
      return Math.max(2, Math.round(days / 30));
    }
  }

  const patterns = [
    // Explicit parenthetical duration like "31.05.2027 tarihine kadar (6 ay) geçerli olması"
    new RegExp(`\\(\\s*(${numPattern})\\s*(yıl|sene|ay)\\s*\\)`, 'i'),
    // "6 ay boyunca ... açık kalması / ödenmesi / geçerli olması" (allowing intermediate words)
    new RegExp(
      `(?:en\\s+az\\s+|sonraki\\s+)?(${numPattern})\\s*(yıl|sene|ay)\\s*(?:boyunca|süreyle|süresince|içinde|içerisinde)?(?:[^.;]{0,75})?(?:açık|aktif|devam|iptal\\s+etme|iptal\\s+edilme|kapatmama|kapatılma|düzenli|kesintisiz|taahhüt|ödenme|kalma|geçerli\\s+olma|tanımlı\\s+olma|tahsilat)`,
      'i',
    ),
    new RegExp(
      `(?:talimat|hesap|kart|abonelik|otomatik\\s+ödeme|maaş).{0,60}(?:en\\s+az\\s+|sonraki\\s+)?(${numPattern})\\s*(yıl|sene|ay)`,
      'i',
    ),
    new RegExp(`(${numPattern})\\s*(yıl|sene|ay)\\s*(?:taahhüt|boyunca|süreyle|içinde\\s+iptal)`, 'i'),
  ];

  for (const regex of patterns) {
    const m = lowerSentence.match(regex);
    if (m) {
      const value = parseTurkishSmallInt(m[1]);
      if (value !== null) {
        const unit = m[2];
        const months = unit === 'yıl' || unit === 'sene' ? value * 12 : value;
        if (months >= 1 && months <= 120) {
          return months;
        }
      }
    }
  }

  // Explicit multi-month date span inside the commitment sentence itself:
  // e.g. "01.12.2026 – 31.05.2027 tarihleri arasında en az 3 kez ... ödenmesi"
  const explicitSpanMatch = lowerSentence.match(
    /(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\s+(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+\d{4})\s*[-–—]\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\s+(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+\d{4})/i,
  );
  if (explicitSpanMatch) {
    const d1 = parseDateFromTurkish(explicitSpanMatch[1]);
    const d2 = parseDateFromTurkish(explicitSpanMatch[2]);
    if (d1 && d2 && d2.getTime() > d1.getTime()) {
      const diffDays = (d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24);
      if (diffDays >= 45) {
        const diffMonths = Math.round(diffDays / 30.44);
        if (diffMonths >= 2 && diffMonths <= 60) {
          return diffMonths;
        }
      }
    }
  }

  // Date-anchored lock-in:
  // e.g. "1 Haziran 2027 dahil ... kredi kartınıza tanımlı olması"
  // or "29 Eylül 2027'ye kadar ... tanımlı olması"
  // or "31 Aralık 2027 tarihine kadar devam ettirmesi gerekmektedir"
  const futureDateMatch = lowerSentence.match(
    /(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\s+(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+\d{4})(?:\s+dahil|['’]?(?:y?[ae]|[dt][ae])?\s*(?:tarihine\s+)?kadar).{0,120}(?:devam\s+ettir|açık\s+kal|açık\s+tut|geçerli\s+ol|tanımlı\s+ol|iptal\s+edilme)/i,
  );
  if (futureDateMatch) {
    const targetDate = parseDateFromTurkish(futureDateMatch[1]);
    if (targetDate) {
      const now = new Date();
      const targetDay = targetDate.getUTCDate();
      let refDate: Date;
      if (campaignPeriod) {
        if (targetDay <= 5) {
          refDate = campaignPeriod.start;
        } else if (targetDay >= 25) {
          refDate = campaignPeriod.end;
        } else {
          refDate = new Date(
            Math.round((campaignPeriod.start.getTime() + campaignPeriod.end.getTime()) / 2),
          );
        }
      } else {
        refDate =
          targetDay <= 5
            ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
            : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      }

      if (targetDate.getTime() > refDate.getTime()) {
        const diffDays = (targetDate.getTime() - refDate.getTime()) / (1000 * 60 * 60 * 24);
        if (diffDays >= 45) {
          const diffMonths = Math.round(diffDays / 30.44);
          if (diffMonths >= 2 && diffMonths <= 60) {
            return diffMonths;
          }
        }
      }
    }
  }

  return null;
}

function extractExpiryDays(lowerSentence: string): number | null {
  // Explicit relative duration: "15 gün içinde kullanılmalı", "25 gün geçerli ParaPuan", "kullanım süresi yalnızca 25 gün"
  const relative = lowerSentence.match(
    /(\d+|bir|iki|üç|altı)\s*(gün|hafta|ay)\s*(?:içinde|içerisinde|süreyle|boyunca)?\s*(?:kullanıl|harcan|geçerli|sona\s+er|silin|geri\s+alın)/,
  );
  if (relative) {
    const val = parseTurkishSmallInt(relative[1]);
    if (val !== null) {
      if (relative[2] === 'gün') return val;
      if (relative[2] === 'hafta') return val * 7;
      if (relative[2] === 'ay') return val * 30;
    }
  }

  const relativeReverse = lowerSentence.match(
    /(?:kullanım\s+süresi|geçerlilik\s+süresi|son\s+kullanım\s+süresi)\s*[:\-]?\s*(?:yalnızca\s+|sadece\s+)?(\d+)\s*(gün|hafta|ay)/,
  );
  if (relativeReverse) {
    const val = parseTurkishSmallInt(relativeReverse[1]);
    if (val !== null) {
      if (relativeReverse[2] === 'gün') return val;
      if (relativeReverse[2] === 'hafta') return val * 7;
      if (relativeReverse[2] === 'ay') return val * 30;
    }
  }

  // Date range within sentence: "5 Mayıs - 15 Mayıs 2026 tarihleri arasında kullanılabilir"
  // or "01.06.2026 tarihinde yüklenir, 15.06.2026 tarihine kadar kullanılmayan puanlar geri alınır"
  const dateTokenRegex =
    /(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\s+(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(?:\s+\d{4})?)/gi;
  const dateMatches = lowerSentence.match(dateTokenRegex);
  if (dateMatches && dateMatches.length >= 2) {
    const yearMatch = lowerSentence.match(/\b(202\d)\b/);
    const fallbackYear = yearMatch ? Number.parseInt(yearMatch[1], 10) : undefined;
    // Compare the first two dates (load/start date -> expiry/end date)
    const d1 = parseDateFromTurkish(dateMatches[0], fallbackYear);
    const d2 = parseDateFromTurkish(dateMatches[1], fallbackYear);
    if (d1 && d2 && d2.getTime() > d1.getTime()) {
      const diffDays = Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays >= 2 && diffDays <= 365) {
        return diffDays;
      }
    }
  }

  return null;
}

const TURKISH_ORDINAL_WORDS: Record<string, number> = {
  ikinci: 2,
  üçüncü: 3,
  dördüncü: 4,
  beşinci: 5,
  altıncı: 6,
  yedinci: 7,
  sekizinci: 8,
  dokuzuncu: 9,
  onuncu: 10,
};

function isExcludedOrUpperBoundSpend(lowerText: string, matchEnd: number): boolean {
  const after = lowerText.slice(matchEnd, matchEnd + 55);
  if (/^\s*(?:altında|altındaki|ve\s+altı|tutarının\s+altında)/.test(after)) {
    return true;
  }
  if (/^[^.;\n]{0,40}(?:dahil\s+değil|hariç|geçerli\s+değil|kapsam\s+dışı)/.test(after)) {
    return true;
  }
  return false;
}

function extractFinancialMetrics(lowerText: string): {
  rewardAmountTL: number | null;
  minSpendTL: number | null;
  effectiveReturnPct: number | null;
} {
  const rewardCandidates: number[] = [];
  const totalRewardCandidates: number[] = [];

  // Reward amounts: "toplam 1.000 TL bonus", "500 TL Worldpuan", "1.500 TL ParaPuan", "5.000 TL Jest Lira"
  const rewardKeywords =
    '(?:bonus|worldpuan|maxipuan|parapuan|pazaramapuan|chip[-\\s]?para|parafpara|bankkart\\s+lira|jest\\s+lira|mil\\s+puan|puan|nakit\\s+iade|ekstre\\s+indirimi|indirim|hediye|ödül|iade|artı\\s+bakiye)';

  const totalRewardRegex = new RegExp(
    `(?:toplam(?:da)?|en\\s+fazla|maksimum|azami|en\\s+çok)\\s+(?:en\\s+fazla\\s+)?([\\d.,]+(?:\\s*bin)?)\\s*tl(?:['’]?(?:ye|ya|lik|lık)?\\s*(?:varan|kadar|değerinde))?(?:\\s+\\d+\\s+gün\\s+geçerli)?\\s*${rewardKeywords}`,
    'gi',
  );
  for (const m of lowerText.matchAll(totalRewardRegex)) {
    const val = parseTurkishNumber(m[1]);
    if (val !== null && val >= 5 && val <= 250_000) totalRewardCandidates.push(val);
  }

  const directRewardRegex = new RegExp(
    `([\\d.,]+(?:\\s*bin)?)\\s*tl(?:['’]?(?:ye|ya|lik|lık)?\\s*(?:varan|kadar|değerinde))?(?:\\s+\\d+\\s+gün\\s+geçerli)?\\s*${rewardKeywords}`,
    'gi',
  );
  for (const m of lowerText.matchAll(directRewardRegex)) {
    const val = parseTurkishNumber(m[1]);
    if (val !== null && val >= 5 && val <= 250_000) rewardCandidates.push(val);
  }

  const kazanRegex =
    /([\d.,]+(?:\s*bin)?)\s*tl(?:['’]?(?:ye|ya)?\s*(?:varan|kadar))?\s*(?:kazan|hediye|iade\s+kazan|iade\s+edilecek)/gi;
  for (const m of lowerText.matchAll(kazanRegex)) {
    const val = parseTurkishNumber(m[1]);
    if (val !== null && val >= 5 && val <= 250_000) rewardCandidates.push(val);
  }

  const rewardAmountTL =
    totalRewardCandidates.length > 0
      ? Math.max(...totalRewardCandidates)
      : rewardCandidates.length > 0
        ? Math.max(...rewardCandidates)
        : null;

  // --- Priority 1: Explicit total spend threshold ---
  // e.g. "toplam 75.000 TL harcamanıza" OR "15.000 TL ve üzeri toplam harcamanız"
  let totalSpendTL: number | null = null;
  const totalSpendPatterns = [
    /(?:toplam(?:da)?)\s+([\d.,]+(?:\s*bin)?)\s*tl\s*(?:ve\s+üzeri|ve\s+üstü)?\s*(?:harcama|alışveriş|işlem|ödeme)/gi,
    /([\d.,]+(?:\s*bin)?)\s*tl\s*(?:ve\s+üzeri|ve\s+üstü)?\s*toplam\s+(?:harcama|alışveriş|işlem|ödeme)/gi,
  ];
  for (const regex of totalSpendPatterns) {
    for (const m of lowerText.matchAll(regex)) {
      const matchEnd = (m.index ?? 0) + m[0].length;
      if (isExcludedOrUpperBoundSpend(lowerText, matchEnd)) continue;
      const val = parseTurkishNumber(m[1]);
      if (val !== null && val >= 50) {
        totalSpendTL = totalSpendTL === null ? val : Math.max(totalSpendTL, val);
      }
    }
  }

  // --- Priority 2: Repeating per-transaction reward ("her X TL ... Y TL, toplam Z TL") ---
  let multiStepSpendTL: number | null = null;
  if (totalSpendTL === null && rewardAmountTL !== null) {
    const hasFirstTxOffset =
      /(?:ilk\s+(?:peşin\s+)?(?:[a-zçğıöşü]+\s+){0,2}(?:harcama|alışveriş|işlem)(?:dan|den|ınızdan|inizden|nızdan|nizden)\s+sonra(?:ki)?|ikinci\s+ve\s+sonraki)/.test(
        lowerText,
      );

    // Match repeating per-tx spend -> per-tx reward pairs across diverse Turkish bank phrasings:
    // A: "her 750 TL ve üzeri harcamanızda 50 TL" / "her 3.500 TL ve üzeri harcamaya 250 TL" / "her 3.000 TL ve üzeri alışverişe 150 TL"
    // B: "3.000 TL ve üzeri her giyim, optik ve saat alışverişinize 200 TL"
    //    "2.500 TL ve üzeri her market harcamasına 150 TL"
    //    "5.000 TL ve üzeri her alışverişiniz ile 500 TL"
    //    "2.000 TL ve üzeri her peşin alışverişiniz için 125 TL"
    //    "3.000 TL ve üzeri (tek seferde) market harcamasına 200 TL, toplam 2.000 TL"
    const perTxRegexes = [
      /her\s+([\d.,]+(?:\s*bin)?)\s*tl(?:['’]?(?:lik|lık))?\s*(?:ve\s+(?:üzeri|üstü)\s+)?(?:[a-zçğıöşü,/\s()-]{0,45}?)(?:alışveriş\S*|harcama\S*|işlem\S*|ödeme\S*)(?:\s+(?:ile|için))?\s+([\d.,]+)(?:\s*tl)?/gi,
      /([\d.,]+(?:\s*bin)?)\s*tl\s+ve\s+(?:üzeri|üstü)\s+(?:her\s+|(?:\(tek\s+seferde\)\s+))(?:[a-zçğıöşü,/\s()-]{0,55}?)(?:alışveriş\S*|harcama\S*|işlem\S*|ödeme\S*)(?:\s+(?:ile|için))?\s+([\d.,]+)(?:\s*tl)?/gi,
      /tek\s+seferde\s+(?:yapılacak\s+|yapacağınız\s+)?([\d.,]+(?:\s*bin)?)\s*tl\s+ve\s+(?:üzeri|üstü)\s+(?:[a-zçğıöşü,/\s()-]{0,45}?)(?:alışveriş\S*|harcama\S*|işlem\S*|ödeme\S*)(?:\s+(?:ile|için))?\s+([\d.,]+)\s*tl\s*,\s*toplam/gi,
    ];

    for (const regex of perTxRegexes) {
      for (const m of lowerText.matchAll(regex)) {
        const perSpend = parseTurkishNumber(m[1]);
        const perReward = parseTurkishNumber(m[2]);
        if (!perSpend || !perReward || perSpend < 50 || perReward < 5 || perReward >= perSpend) {
          continue;
        }
        if (rewardAmountTL <= perReward) continue;

        const tail = lowerText.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 140);
        // Check if a base cap is stated right after perReward (e.g. "200 TL, toplamda 2.000 TL")
        const baseCapMatch = tail.match(
          /^(?:\s*(?:tl|bonus|puan|parapuan|maxipuan|worldpuan|chip[- ]?para|parafpara|jest\s+lira|değerinde))?\s*,?\s*toplam(?:da)?\s+(?:en\s+fazla\s+)?([\d.,]+)\s*tl/i,
        );
        // Check if an extra per-tx bonus is stated before toplamda (e.g. "ilave 25 TL, toplamda 1.500 TL" or "ek 25 TL olmak üzere toplamda 1.000 TL")
        const extraPerTxMatch = tail.match(
          /(?:ekstra|ilave|ek)\s+([\d.,]+)\s*tl[^.;\n]{0,45}toplam(?:da)?\s+(?:en\s+fazla\s+)?([\d.,]+)\s*tl/i,
        );

        let steps: number | null = null;
        if (baseCapMatch) {
          const baseCap = parseTurkishNumber(baseCapMatch[1]);
          if (baseCap && baseCap > perReward) {
            steps = Math.ceil(baseCap / perReward);
          }
        } else if (extraPerTxMatch) {
          const extraPerTx = parseTurkishNumber(extraPerTxMatch[1]);
          const combinedCap = parseTurkishNumber(extraPerTxMatch[2]);
          if (extraPerTx && combinedCap && combinedCap > perReward + extraPerTx) {
            steps = Math.ceil(combinedCap / (perReward + extraPerTx));
          }
        }

        if (steps === null) {
          steps = Math.ceil(rewardAmountTL / perReward);
        }

        if (steps >= 2 && steps <= 30) {
          const totalTxCount = steps + (hasFirstTxOffset ? 1 : 0);
          const computed = perSpend * totalTxCount;
          if (multiStepSpendTL === null || computed > multiStepSpendTL) {
            multiStepSpendTL = computed;
          }
        }
      }
      if (multiStepSpendTL !== null) break;
    }
  }

  // --- Priority 3: Explicit repeat/ordinal transaction count ---
  // e.g. "4 defa 1.600 TL", "1.650 TL ve üzeri 4. akaryakıt ya da otogaz alışverişinizde",
  // "1.750 TL ve üzeri üçüncü akaryakıt harcamasına", "1.600 TL ve üzeri 4 yakıt alışverişi"
  let repeatCountSpendTL: number | null = null;
  if (totalSpendTL === null && multiStepSpendTL === null) {
    const repeatBeforeRegex =
      /(\d+|iki|üç|dört|beş|altı)\s*(?:defa|kez|adet)\s+([\d.,]+(?:\s*bin)?)\s*tl/gi;
    for (const m of lowerText.matchAll(repeatBeforeRegex)) {
      const count = parseTurkishSmallInt(m[1]);
      const perSpend = parseTurkishNumber(m[2]);
      if (count && count >= 2 && count <= 20 && perSpend && perSpend >= 50) {
        const computed = perSpend * count;
        repeatCountSpendTL =
          repeatCountSpendTL === null ? computed : Math.max(repeatCountSpendTL, computed);
      }
    }

    const ordinalAfterRegex =
      /([\d.,]+(?:\s*bin)?)\s*tl\s+ve\s+(?:üzeri|üstü)\s+(\d+\.?|ikinci|üçüncü|dördüncü|beşinci|altıncı|yedinci|sekizinci|dokuzuncu|onuncu)\s+(?:[a-zçğıöşü,/\s-]{0,40}?)(?:alışveriş|harcama|işlem|yakıt)/gi;
    for (const m of lowerText.matchAll(ordinalAfterRegex)) {
      const perSpend = parseTurkishNumber(m[1]);
      const rawOrd = m[2].replace(/\.$/, '').trim();
      const count =
        rawOrd in TURKISH_ORDINAL_WORDS
          ? TURKISH_ORDINAL_WORDS[rawOrd]
          : Number.parseInt(rawOrd, 10);
      if (perSpend && perSpend >= 50 && Number.isFinite(count) && count >= 2 && count <= 20) {
        const computed = perSpend * count;
        repeatCountSpendTL =
          repeatCountSpendTL === null ? computed : Math.max(repeatCountSpendTL, computed);
      }
    }
  }

  // --- Priority 4: Tiered spend -> reward table ("4.000 TL -> 400 TL, 10.000 TL -> 1.000 TL") ---
  let tieredSpendTL: number | null = null;
  if (
    totalSpendTL === null &&
    multiStepSpendTL === null &&
    repeatCountSpendTL === null &&
    rewardAmountTL !== null
  ) {
    const tiers: Array<{ spend: number; reward: number }> = [];
    const tierRegex =
      /([\d.,]+(?:\s*bin)?)\s*tl(?:['’]?(?:ye|ya)|\s+ve\s+(?:üzeri|üstü))(?:\s+[a-zçğıöşü,/\s-]{0,35}?)?(?:(?:alışveriş\S*|harcama\S*|işlem\S*|talimat\S*)(?:\s+(?:ile|için))?)?\s+([\d.,]+(?:\s*bin)?)\s*tl/gi;
    for (const m of lowerText.matchAll(tierRegex)) {
      const matchEnd = (m.index ?? 0) + m[0].length;
      if (isExcludedOrUpperBoundSpend(lowerText, matchEnd)) continue;
      const spend = parseTurkishNumber(m[1]);
      const reward = parseTurkishNumber(m[2]);
      if (spend && reward && spend >= 100 && reward >= 10 && spend > reward) {
        tiers.push({ spend, reward });
      }
    }
    if (tiers.length > 0) {
      const exactMatch = tiers
        .filter((t) => t.reward === rewardAmountTL)
        .sort((a, b) => b.spend - a.spend)[0];
      if (exactMatch) {
        tieredSpendTL = exactMatch.spend;
      } else if (tiers.length >= 2) {
        const maxTier = [...tiers].sort((a, b) => b.reward - a.reward)[0];
        if (maxTier && Math.abs(maxTier.reward - rewardAmountTL) / rewardAmountTL <= 0.1) {
          tieredSpendTL = maxTier.spend;
        }
      }
    }
  }

  // --- Priority 5: Fallback single spend threshold (excluding upper-bounds & exclusions) ---
  let singleSpendTL: number | null = null;
  if (
    totalSpendTL === null &&
    multiStepSpendTL === null &&
    repeatCountSpendTL === null &&
    tieredSpendTL === null
  ) {
    const spendPatterns = [
      /tek\s+seferde\s+(?:en\s+az\s+)?(?:\d+\s*(?:defa|kez|adet)\s+)?([\d.,]+(?:\s*bin)?)\s*tl/gi,
      /(?:en\s+az|minimum|asgari)\s+([\d.,]+(?:\s*bin)?)\s*tl(?:\s+ve\s+(?:üzeri|üstü))?\s*(?:harcama|alışveriş|işlem|ödeme|tek\s+seferde)?/gi,
      /([\d.,]+(?:\s*bin)?)\s*tl\s+ve\s+(?:üzeri|üstü)(?:\s+(?:ilk|her|tek\s+seferde))?\s*(?:harcama|alışveriş|işlem|ödeme|tek\s+seferde)?/gi,
      /her\s+([\d.,]+(?:\s*bin)?)\s*tl(?:['’]?(?:lik|lık))?\s*(?:ve\s+üzeri\s+)?(?:harcama|alışveriş|işlem)/gi,
    ];

    for (const regex of spendPatterns) {
      for (const m of lowerText.matchAll(regex)) {
        const matchEnd = (m.index ?? 0) + m[0].length;
        if (isExcludedOrUpperBoundSpend(lowerText, matchEnd)) continue;
        const val = parseTurkishNumber(m[1]);
        if (val !== null && val >= 50) {
          singleSpendTL = singleSpendTL === null ? val : Math.min(singleSpendTL, val);
        }
      }
    }
  }

  const minSpendTL =
    totalSpendTL ?? multiStepSpendTL ?? repeatCountSpendTL ?? tieredSpendTL ?? singleSpendTL;

  // Effective return percentage
  let effectiveReturnPct: number | null = null;
  if (rewardAmountTL !== null && minSpendTL !== null && minSpendTL > 0) {
    const pct = (rewardAmountTL / minSpendTL) * 100;
    if (pct > 0 && pct <= 100) {
      effectiveReturnPct = Math.round(pct * 10) / 10;
    }
  } else {
    // Check explicit percentage discount/cashback like "%5 anında indirim", "%10 bonus", "%20 iade"
    const pctMatch = lowerText.match(
      /%\s*(\d+(?:[.,]\d+)?)\s*(?:(?:anında|nakit|ek|ekstra|kadar|varan)\s+){0,2}(?:indirim|bonus|puan|iade|chip[- ]?para|worldpuan|maxipuan|parafpara|bankkart\s+lira|kazan)/,
    );
    if (pctMatch) {
      const pct = Number(pctMatch[1].replace(',', '.'));
      if (Number.isFinite(pct) && pct > 0 && pct <= 100) {
        effectiveReturnPct = Math.round(pct * 10) / 10;
      }
    }
  }

  return { rewardAmountTL, minSpendTL, effectiveReturnPct };
}

function addHighlightFromMatch(
  spans: CandidateSpan[],
  chunk: SentenceChunk,
  regex: RegExp,
  category: RestrictionCategory,
  severity: RiskLevel,
  label: string,
): boolean {
  const match = chunk.lower.match(regex);
  if (!match || match.index === undefined) return false;
  const start = chunk.start + match.index;
  const end = start + match[0].length;
  if (end <= start) return false;
  spans.push({
    start,
    end,
    severity,
    category,
    label,
    priority: SEVERITY_PRIORITY[severity],
  });
  return true;
}

function resolveNonOverlappingSpans(candidates: CandidateSpan[], maxLen: number): HighlightSpan[] {
  const valid = candidates
    .filter((c) => c.start >= 0 && c.end > c.start && c.end <= maxLen)
    .sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (a.start !== b.start) return a.start - b.start;
      return b.end - b.start - (a.end - a.start);
    });

  const accepted: CandidateSpan[] = [];
  for (const cand of valid) {
    const overlaps = accepted.some(
      (existing) => cand.start < existing.end && cand.end > existing.start,
    );
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  return accepted
    .sort((a, b) => a.start - b.start)
    .map(({ start, end, severity, category, label }) => ({
      start,
      end,
      severity,
      category,
      label,
    }));
}

function buildSummary(params: {
  riskLevel: RiskLevel;
  hasClawbackRisk: boolean;
  commitmentMonths: number | null;
  bonusExpiryDays: number | null;
  restrictions: Restriction[];
}): string {
  const { riskLevel, hasClawbackRisk, commitmentMonths, bonusExpiryDays, restrictions } = params;
  const categories = new Set(restrictions.map((r) => r.category));

  if (riskLevel === 'critical') {
    const parts: string[] = [];
    if (commitmentMonths !== null) {
      parts.push(`${commitmentMonths} ay açık kalma taahhüdü`);
    } else if (categories.has('commitment')) {
      parts.push('süreli açık kalma taahhüdü');
    }
    if (hasClawbackRisk) {
      parts.push('ihlal/iptal halinde bonus geri alımı (clawback)');
    }
    if (bonusExpiryDays !== null && bonusExpiryDays <= 30) {
      parts.push(`${bonusExpiryDays} gün puan son kullanım sınırı`);
    }
    const core =
      parts.length > 0
        ? parts.join(' ve ')
        : 'yüksek riskli çoklu kısıtlılık ve geri alım şartları';
    return `Kritik tuzak uyarısı: ${core} tespit edildi. Şartları yerine getirmeden katılım ciddi kayıp/borç doğurabilir.`;
  }

  if (riskLevel === 'high') {
    const highlights: string[] = [];
    if (hasClawbackRisk) highlights.push('bonus geri alım şartı');
    if (commitmentMonths !== null) highlights.push(`${commitmentMonths} ay taahhüt`);
    if (bonusExpiryDays !== null) highlights.push(`${bonusExpiryDays} gün içinde puan silinmesi`);
    else if (categories.has('expiry')) highlights.push('süreli puan silinmesi');
    if (categories.has('fee_interest')) highlights.push('ek ücret/faiz/ürün şartı');
    if (categories.has('new_customer_only')) highlights.push('yalnızca yeni müşteri koşulu');
    if (categories.has('quota_cap')) highlights.push('kontenjan sınırı');

    const joined = highlights.slice(0, 3).join(', ') || 'önemli kısıtlılıklar';
    return `Yüksek kısıtlılık: ${joined} bulunuyor. Harcama yapmadan ince puntoları mutlaka kontrol edin.`;
  }

  if (riskLevel === 'medium') {
    const notes: string[] = [];
    if (categories.has('enrollment')) notes.push('harcama öncesi katılım');
    if (categories.has('spend_threshold')) notes.push('tek seferde/günlük harcama eşiği');
    if (categories.has('channel_limit')) notes.push('POS/kanal kısıtı');
    if (categories.has('exclusions')) notes.push('kart/sektör hariçleri');
    if (categories.has('expiry')) notes.push('puan son kullanım tarihi');
    const joined = notes.slice(0, 3).join(', ') || 'standart kampanya koşulları';
    return `Orta düzey şartlar: ${joined} uygulanıyor. Ağır taahhüt tespit edilmedi ancak kurallara uyulmazsa ödül kazanılamaz.`;
  }

  return 'Düşük risk: Geri alım (clawback) veya ağır taahhüt tespit edilmedi. Görece şeffaf ve sade bir kampanya yapısı görünüyor.';
}

function buildChecklist(params: {
  hasClawbackRisk: boolean;
  commitmentMonths: number | null;
  bonusExpiryDays: number | null;
  minSpendTL: number | null;
  restrictions: Restriction[];
}): string[] {
  const { hasClawbackRisk, commitmentMonths, bonusExpiryDays, minSpendTL, restrictions } = params;
  const byCategory = new Map<RestrictionCategory, Restriction>();
  for (const r of restrictions) {
    if (!byCategory.has(r.category)) byCategory.set(r.category, r);
  }

  const items: string[] = [];

  if (hasClawbackRisk || byCategory.has('commitment')) {
    if (commitmentMonths !== null) {
      items.push(
        `Talimatı, kartı veya ürünü en az ${commitmentMonths} ay kesintisiz açık tutabileceğinizden emin olun; erken iptalde verilen ödül borç olarak geri alınabilir.`,
      );
    } else if (hasClawbackRisk) {
      items.push(
        'İptal, iade veya şart ihlali durumunda kazanılan puan/bonusun karta borç olarak geri yansıtılabileceğini unutmayın.',
      );
    } else {
      items.push('Kampanyanın süreli açık kalma / düzenli ödeme taahhüdünü karşılayabileceğinizi teyit edin.');
    }
  }

  if (byCategory.has('expiry')) {
    if (bonusExpiryDays !== null) {
      items.push(
        `Kazanılan puan/bonusu ${bonusExpiryDays} gün içinde harcamak için takviminize hatırlatıcı ekleyin; kullanılmazsa silinir.`,
      );
    } else {
      items.push(
        'Kazanılan puan/bonusun son kullanım tarihini not alın; süresi dolan puanlar otomatik geri alınır.',
      );
    }
  }

  if (byCategory.has('enrollment')) {
    items.push(
      'İlk harcamadan veya talimattan ÖNCE mobil uygulamadan "Katıl" butonuna basın ya da gerekli SMS onayını gönderin.',
    );
  }

  if (byCategory.has('spend_threshold')) {
    const spendText = minSpendTL ? `${minSpendTL.toLocaleString('tr-TR')} TL ` : '';
    items.push(
      `Tek seferde ${spendText}alt tutar, farklı gün veya aynı gün aynı işyerinde tek işlem kuralına göre harcamalarınızı planlayın.`,
    );
  }

  if (byCategory.has('channel_limit')) {
    items.push(
      'Ödemenin kampanyaya dahil kanal/POS cihazından (ör. banka POS’u, QR veya online) geçtiğini kasada doğrulayın.',
    );
  }

  if (byCategory.has('fee_interest')) {
    items.push(
      'Kart aidatı, KMH/ek hesap faizi veya zorunlu sigorta maliyetlerinin kazanacağınız ödülü aşmadığını hesaplayın.',
    );
  }

  if (byCategory.has('new_customer_only')) {
    items.push(
      'Mevcut müşteri/kart/talimat sahipliği nedeniyle kampanya dışı kalmadığınızı banka uygulamasından kontrol edin.',
    );
  }

  if (byCategory.has('exclusions')) {
    items.push(
      'Kullandığınız kartın (ticari/ek/aidatsız hariç) ve harcama yapacağınız sektörün kapsam dışı olmadığını doğrulayın.',
    );
  }

  if (byCategory.has('quota_cap')) {
    items.push(
      'Kontenjan veya bütçe sınırı nedeniyle kampanyanın hâlâ açık olduğunu işlem öncesi teyit edin.',
    );
  }

  if (items.length === 0) {
    items.push(
      'Kampanya geçerlilik tarihlerini ve bireysel kartınızın aktif durumda olduğunu kontrol ederek katılabilirsiniz.',
    );
  }

  return items.slice(0, 6);
}

/**
 * Analyzes raw Turkish bank campaign fine-print text and extracts structured
 * restrictions, clawback/commitment flags, numeric metrics, risk score,
 * actionable checklist, and character-accurate non-overlapping highlight spans.
 */
export function analyzeCampaignText(
  rawTermsText: string,
  options?: { title?: string },
): AnalyzedCampaignText {
  const rawText = rawTermsText ?? '';
  const lowerText = toTurkishLowerSameLength(rawText);
  const chunks = segmentSentences(rawText, lowerText);
  const campaignPeriod = inferCampaignPeriod(chunks);

  const restrictions: Restriction[] = [];
  const candidateSpans: CandidateSpan[] = [];

  let hasClawbackRisk = false;
  let hasSevereClawback = false;
  let commitmentMonths: number | null = null;
  let bonusExpiryDays: number | null = null;
  let hasSameDayOrMultiDayThreshold = false;

  const addedKeys = new Set<string>();
  const pushRestriction = (key: string, restriction: Restriction) => {
    if (addedKeys.has(key)) return;
    addedKeys.add(key);
    restrictions.push(restriction);
  };

  // --- Rule patterns ---
  const expiryOnlyGuardRegex =
    /kullanılmayan\s+(?:bonus|puan|worldpuan|maxipuan|parapuan|pazaramapuan|chip[- ]?para|parafpara|bankkart\s+lira|jest\s+lira|ödül|tutar|mil)/;
  const clawbackTriggerContextRegex =
    /(?:iptal|iade|talimat|taahhüt|borç|kapat|bozul|şart|erken|mahsup|tahsil|ödenmeme|yerine\s+getirilme|eksikliğinde)/;

  const severeClawbackRegex =
    /(?:borç\s+(?:olarak\s+)?(?:kaydedil(?:ir|ecek|ecektir)?|yansıtıl(?:ır|acak|acaktır)?|yazıl(?:ır|acak)?|eklen(?:ir|ecek)?)|(?:ekstre(?:ye|nize|sine)|karta|kartınıza|hesab(?:a|ınıza))\s+(?:borç|tutar)\s+(?:olarak\s+)?(?:yansıt|kayded|eklen)|(?:talimat|taahhüt|abonelik|kart|hesap|otomatik\s+ödeme|tahsilat).{0,100}(?:geri\s+alın(?:ır|acak|acaktır|abilir|maktadır)?|geri\s+alım|geri\s+çekil(?:ir|ecek)?|geri\s+tahsil|mahsup\s+edil(?:ir|ecek)?|borç\s+(?:olarak\s+)?(?:kaydedil|yansıtıl))|(?:geri\s+alın(?:ır|acak|acaktır)?|geri\s+alım|mahsup\s+edil(?:ir|ecek)?|geri\s+tahsil).{0,90}(?:talimat|taahhüt|kapat|borç|ekstre|hesaptan|karttan|tahsilat))/;

  const generalClawbackRegex =
    /(?:geri\s+alın(?:ır|acak|acaktır|ması|abilir|maktadır)?|geri\s+alım|geri\s+çekil(?:ir|ecek)?|geri\s+tahsil|geri\s+yansıtıl(?:ır|acak)?|mahsup\s+edil(?:ir|ecek)?|(?:iptal|iade).{0,70}(?:geri\s+alın(?:ır|acak|acaktır|ması|abilir|maktadır)?|silin(?:ir|ecek)?|borç\s+(?:kaydedil(?:ir|ecek)?|yansıtıl(?:ır|acak)?)|mahsup\s+edil(?:ir|ecek)?|tahsil\s+edil(?:ir|ecek)?|iade\s+edil(?:ir|ecek)?))/;

  const commitmentRegex =
    /(?:(?:en\s+az\s+|sonraki\s+)?(?:\d+|bir|iki|üç|dört|beş|altı|on\s*iki|yirmi\s*dört)\s*(?:yıl|sene|ay)\s*(?:boyunca|süreyle|süresince|içinde|içerisinde)?(?:[^.;]{0,75})?(?:açık\s+kal|açık\s+tut|aktif\s+kal|devam\s+et|iptal\s+etme|iptal\s+edilme|kapatmama|kapatılma|düzenli\s+(?:olarak\s+)?öden|kesintisiz|taahhüt|ödenmesi\s+(?:gerek|zorunlu|şart)|kalması\s+(?:gerek|zorunlu)|geçerli\s+olma|tanımlı\s+olma|tahsilat)|(?:en\s+az\s+)?\d{2,3}\s*gün\s*(?:boyunca|süreyle|süresince)?\s*(?:açık\s+kal|iptal\s+etme|iptal\s+edilme|kapatmama|kapatılma)|(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\s+(?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+\d{4})(?:\s+dahil|['’]?(?:y?[ae])?\s*(?:tarihine\s+)?kadar)\s*(?:\(\s*\d+\s*(?:ay|yıl)\s*\)\s*)?.{0,120}(?:açık\s+kal|açık\s+tut|geçerli\s+olma|devam\s+ettir|tanımlı\s+olma|iptal\s+edilme)|(?:açık\s+kalma\s+şartı|açık\s+tutulması\s+gerek|aktif\s+kalma\s+şartı|taahhüt\s+(?:süresi|verilmesi|kapsamında|şartı)|iptal\s+edilmemesi\s+(?:gerek|zorunlu)|kapatılmaması\s+(?:gerek|zorunlu)|düzenli\s+olarak\s+ödenmesi\s+(?:gerek|zorunlu)|en\s+az\s+\d+\s*(?:kere|kez|adet)\s*(?:fatura\s+)?(?:tahsilat|ödenmesi)))/;

  const expiryRegex =
    /(?:kullanılmayan\s+(?:bonus|puan|worldpuan|maxipuan|parapuan|pazaramapuan|chip[- ]?para|parafpara|bankkart\s+lira|jest\s+lira|ödül|tutar|mil)(?:lar|ler|ı|i|u|ü)?\s*.{0,55}(?:geri\s+alın|silin|iptal|sona\s+er|sıfırlan)|(?:son\s+kullanım|son\s+kullanma|geçerlilik)\s+tarihi|(?:kullanım\s+süresi|geçerlilik\s+süresi)\s*(?:yalnızca\s+|sadece\s+)?\d+\s*(?:gün|hafta|ay)|(?:\d+|bir|iki|üç)\s*(?:gün|hafta|ay)\s*geçerli\s+(?:parapuan|bonus|puan|worldpuan|maxipuan|chip[- ]?para|parafpara|bankkart\s+lira|jest\s+lira)|(?:kazanılan|yüklenen)\s+(?:bonus|puan|worldpuan|maxipuan|parapuan|pazaramapuan|chip[- ]?para|parafpara|bankkart\s+lira|jest\s+lira|ödül)(?:lar|ler|ı|i|u|ü)?\s*.{0,75}(?:kullanılmalı|harcanmalı|kullanılabilir|kullanılması\s+gerek|tarihine\s+kadar|gün\s+içinde|hafta\s+içinde|ay\s+içinde)|(?:\d+|bir|iki|üç)\s*(?:gün|hafta|ay)\s*(?:içinde|içerisinde)\s*(?:kullanılmayan|harcanmayan|kullanılmalı|harcanmalı|kullanılmazsa)|tarihine\s+kadar\s+(?:kullanılabilir|kullanılmalıdır|harcanabilir|geçerlidir|kullanılmayan))/;

  const enrollmentRegex =
    /(?:(?:harcama(?:dan|larınızdan)?|alışveriş(?:ten|inizden)?|işlem(?:den|inizden)?|talimat(?:tan|larınızdan)?)\s+önce\s+.{0,45}(?:katıl|başvur|onay|kayıt|sms)|(?:bonusflaş|juzdan|işcep|maximum\s+mobil|world\s+mobil|bankkart\s+mobil|cepte\s+kazan|kartınla\s+kazan|paraf\s+mobil|denizkartım|cepteteb|qnb\s+mobil|garanti\s+bbva\s+mobil|akbank\s+mobil|vakıfbank\s+mobil).{0,60}(?:hemen\s+katıl|katıl|başvur|buton|tuş|tıkla|kampanyaya\s+dahil)|(?:"|'|“)?(?:hemen\s+)?katıl(?:"|'|”)?\s*(?:buton|tuş|seçeneğ|tıkla|bas)|sms\s+(?:gönder(?:il|erek|me|mesi)?|ile\s+katıl|kayıt|onay)|\d{4}['’]?[ae]\s*(?:ücretli\s+)?(?:sms|mesaj)\s*(?:gönder|at)|(?:kampanya|referans)\s+kodu(?:nun)?\s+(?:girilmesi|kullanılması)\s+zorunlu|kampanyaya\s+(?:katılım\s+zorunlu|önceden\s+katıl|kayıt\s+olunması\s+gerek|dahil\s+olmak\s+için.{0,40}(?:katıl|sms|başvur)))/;

  const sameDayOrMultiDayRegex =
    /(?:aynı\s+gün\s+(?:aynı\s+iş\s*yer(?:inde|inden)|yapılan).{0,60}(?:yalnızca\s+ilki|sadece\s+ilki|ilk\s+işlem|tek\s+işlem|bir\s+işlem|sayıl|dahil)|(?:farklı|ayrı)\s+günlerde\s+(?:yapılacak|yapılan|gerçekleştirilecek|ve\s+tek\s+seferde))/;

  const spendThresholdRegex =
    /(?:tek\s+seferde\s+(?:en\s+az\s+)?(?:\d+\s*(?:defa|kez|adet)\s+)?[\d.,]+(?:\s*bin)?\s*tl|[\d.,]+(?:\s*bin)?\s*tl\s*(?:ve\s+üzeri|ve\s+üstü)\s*(?:tek\s+seferde|her\s+alışveriş|harcama|alışveriş|işlem)|(?:en\s+az|minimum|asgari|toplam(?:da)?)\s+[\d.,]+(?:\s*bin)?\s*tl\s*(?:ve\s+üzeri|ve\s+üstü)?\s*(?:harcama|alışveriş|işlem|ödeme)|(?:en\s+az\s+)?\d+\s*(?:adet|farklı|ayrı|defa|kez)\s*(?:harcama|işlem|alışveriş|fatura|talimat)|\d+\.\s*harcamayı\s+da\s+yapmak\s+zorunlu)/;

  const exclusionsRegex =
    /(?:(?:ticari\s+kart|şirket\s+kart|business|kurumsal\s+kart|ek\s+kart|sanal\s+kart|banka\s+kartı|bankomat\s+kart|aidatsız\s+(?:kredi\s+)?kart|flexi|free|sade\s+kart|tarım\s+ve\s+işletme|nakit\s+avans|taksitli\s+nakit|kuyum|altın|döviz|vergi|sgk|sigorta|bes|fatura\s+ödeme|cüzdan|papara|elektronik\s+para|para\s+transferi|para\s+yükleme|şans\s+oyun|bahis|kumar|alkol|tütün|taksitli\s+işlem|puan\s+kullanım|bonus\s+kullanım|mail\s+order|iade\s+ve\s+iptal).{0,95}(?:hariç|dahil\s+değil|geçerli\s+değil|yararlanamaz|sayılmaz|kapsam\s+dışı|kapsamında\s+değil|ödül\s+yüklenemez)|(?:kampanyaya\s+dahil\s+değildir|kampanya\s+kapsamında\s+değildir|kampanya\s+dışıdır|kapsam\s+dışıdır|hariçtir|hariç\s+tutulmuştur))/;

  const newCustomerRegex =
    /(?:(?:sadece|yalnızca)\s+(?:yeni\s+müşteriler|ilk\s+(?:kez|defa)\s+.{0,45}(?:müşteri|kart|talimat|başvur))|ilk\s+(?:kez|defa)\s+(?:müşteri\s+olan|kredi\s+kartı|bireysel\s+bankkart|başvuran|mobilden\s+\S+lı\s+olan|\S+(?:\s+\S+)?\s*(?:müşterisi\s+olan|['’]?lı\s+olan|lı\s+olan)|(?:verilecek|verilen)\s+.{0,40}talimat|otomatik\s+ödeme\s+talimat)|daha\s+önce\s+.{0,55}(?:hesabı|kartı|talimatı|müşteri).{0,45}(?:faydalanamaz|yararlanamaz|dahil\s+değil|geçersiz|hariç|iptal\s+etmiş\s+olmalı)|son\s+\d+\s*(?:gün|ay|yıl)\s*(?:içinde|içerisinde).{0,60}(?:kartı\s+olmayan|müşterisi\s+olmayan|talimatı\s+olmayan|kapatmış|iptal\s+edil|iptal\s+etmiş)|mevcut\s+(?:müşteriler|kart\s+sahipleri|talimat(?:lar|ı))(?:ın|in|un|ün|ı|i|u|ü)?\s*.{0,75}(?:yararlanamaz|faydalanamaz|dahil\s+değil|hariç|geçerli\s+değil|kapsamında\s+değil|kapsam\s+dışı|iptal\s+edip\s+yeniden)|iptal\s+edilip\s+(?:tekrar|yeniden)\s+(?:bağlanan|verilen)\s+(?:fatura|talimat)|(?:uzaktan\s+müşteri\s+edinimi|görüntülü\s+görüşme\s+ile\s+müşteri\s+olan|yeni\s+müşterilere\s+özel))/;

  const feeInterestRegex =
    /(?:(?:yıllık\s+kart\s+ücreti|kart\s+aidatı|üyelik\s+ücreti|işlem\s+ücreti|tahsis\s+ücreti|katılım\s+bedeli|erken\s+kapama\s+komisyonu|vade\s+farkı|taksit\s+ücreti|akdi\s+faiz|gecikme\s+faizi|işlem\s+faizi|nakit\s+avans\s+faiz|faiz\s+işletil|tcmb\s+azami\s+faiz|kkdf|bsmv)|(?:sms['’]?i?\s+ücretlidir|ücretli\s+sms|\d+\s*tl\s+ücret\s+karşılığında|[\d.,]+\s*tl\s+masraf)|(?:kkb\s+(?:puanı|skoru)|kredi\s+skoru\s+kriter|findeks)|(?:kmh|kredili\s+mevduat|ek\s+hesap|artı\s+para|esnek\s+hesap|avans\s+hesap|kurtaran\s+hesap).{0,70}(?:açıl|tanımlan|kullan|faiz|şart|zorunlu|tahsis)|(?:hayat\s+sigortası|hayat\s+sigortalı|kredi\s+sigortası|ferdi\s+kaza|sigorta\s+poliçe).{0,55}(?:şart|zorunlu|dahil|yaptır|tercih\s+eden|koşul|ve\s+%0\s+faizli))/;

  const negatedFeeGuardRegex =
    /(?:aidatsız|ücretsiz|faizsiz|komisyonsuz|kart\s+aidatı\s+(?:alınmaz|yoktur|ödenmez)|%0\s+faiz)/;

  const channelLimitRegex =
    /(?:(?:sadece|yalnızca)\s+(?:garanti\s+bbva|bonus|world|maximum|axess|bankkart|paraf|qnb|vakıfbank|denizbank|teb|anlaşmalı|üye\s+işyeri)\s+pos|(?:garanti\s+bbva|bonus|world|maximum|axess|bankkart|paraf|üye\s+işyeri)\s+pos['’]?(?:undan|larından|u\s+üzerinden|ları\s+üzerinden)|(?:sadece|yalnızca)\s+(?:fiziki\s+pos|temassız|qr\s+kod|karekod|mobil\s+ödeme|nfc|online|internet|e-ticaret|sanal\s+pos|mobil\s+uygulama|dijital\s+kanallardan|garanti\s+bbva\s+mobil)|(?:şubeden|şubede)\s+tamamlanma(?:sı)?\s+(?:durumunda|halinde).{0,45}(?:faydalanılamaz|yararlanılamaz|geçersiz|hak\s+kazanılamaz)|(?:online|internet|e-ticaret|fiziki|sanal\s+pos)\s+(?:alışveriş|işlem|harcama)(?:lar|ler)?\s*(?:hariç|geçerli\s+değil|dahil\s+değil)|(?:troy|mastercard|visa)\s+(?:logolu|kartlar)\s*(?:ile\s+)?(?:sadece|yalnızca|geçerlidir))/;

  const quotaCapRegex =
    /(?:ilk\s+[\d.,]+(?:\s*bin)?\s*(?:kişi|müşteri|kart|katılımcı|başvuru|işlem)|(?:kontenjan|sınırlı\s+sayıda|sınırlı\s+bütçe|kampanya\s+bütçesi|katılımcı\s+sayısı\s+ile\s+sınırlı|belirli\s+sayıda\s+müşteri|bütçe\s+tükendiğinde|kontenjan\s+dolduğunda))/;

  for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
    const chunk = chunks[chunkIdx];
    const { lower, text } = chunk;

    // 1. CLAWBACK (deduplicated: keep at most 1 clawback restriction, upgrading to severe if found)
    const isExpiryOnlyPhrase =
      expiryOnlyGuardRegex.test(lower) && !clawbackTriggerContextRegex.test(lower);
    const isRetailRefundOnlySentence =
      /(?:iade|iptal\s+ve\s+iade|ürün\s+iadesi|alışverişin\s+iade|harcamanın\s+iptal|işlem(?:in|lerin)?\s+iptal)/.test(
        lower,
      ) &&
      !/(?:talimat|taahhüt|kredi\s+kart(?:ını|larını)|kart(?:ın|ı)\s+kapat|hesab(?:ın|ı)\s+kapat|abonelik|tahsilat|erken\s+iptal|açık\s+kal|devam\s+ettir)/.test(
        lower,
      );

    if (!isExpiryOnlyPhrase) {
      if (severeClawbackRegex.test(lower) && !isRetailRefundOnlySentence) {
        hasClawbackRisk = true;
        hasSevereClawback = true;
        addHighlightFromMatch(
          candidateSpans,
          chunk,
          severeClawbackRegex,
          'clawback',
          'critical',
          'Geri Alım (Clawback)',
        );
        const existingIdx = restrictions.findIndex((r) => r.category === 'clawback');
        const severeObj: Restriction = {
          id: 'clawback-severe',
          category: 'clawback',
          severity: 'critical',
          title: 'Bonus/Ödül Geri Alım (Clawback) ve Borç Yansıtma Riski',
          detail:
            'Talimat iptali, taahhüt ihlali veya erken kapama durumunda kazanılan bonus/puan karta borç olarak geri yansıtılır ya da tahsil edilir.',
          evidenceQuote: text,
        };
        if (existingIdx >= 0) {
          if (restrictions[existingIdx].severity !== 'critical') {
            restrictions[existingIdx] = severeObj;
          }
        } else {
          pushRestriction('clawback', severeObj);
        }
      } else if (generalClawbackRegex.test(lower) || severeClawbackRegex.test(lower)) {
        const isRefundOnly = isRetailRefundOnlySentence;
        hasClawbackRisk = true;
        const severity: RiskLevel = isRefundOnly ? 'high' : 'critical';
        if (severity === 'critical') hasSevereClawback = true;

        addHighlightFromMatch(
          candidateSpans,
          chunk,
          severeClawbackRegex.test(lower) ? severeClawbackRegex : generalClawbackRegex,
          'clawback',
          severity,
          isRefundOnly ? 'İade/İptalde Geri Alım' : 'Geri Alım (Clawback)',
        );
        const existingIdx = restrictions.findIndex((r) => r.category === 'clawback');
        const generalObj: Restriction = {
          id: isRefundOnly ? 'clawback-refund' : 'clawback-general',
          category: 'clawback',
          severity,
          title: isRefundOnly
            ? 'İptal/İade İşlemlerinde Puan Geri Alımı'
            : 'Ödül Geri Alım (Clawback) Şartı',
          detail: isRefundOnly
            ? 'Alışverişin iptal veya iade edilmesi halinde kazanılan bonus/puan geri alınır; yeterli puan yoksa tutar karta borç kaydedilebilir.'
            : 'Kampanya şartlarının bozulması durumunda verilen ödül banka tarafından geri alınır veya mahsup edilir.',
          evidenceQuote: text,
        };
        if (existingIdx < 0) {
          pushRestriction('clawback', generalObj);
        } else if (severity === 'critical' && restrictions[existingIdx].severity !== 'critical') {
          restrictions[existingIdx] = generalObj;
        }
      }
    }

    // 2. COMMITMENT
    if (commitmentRegex.test(lower)) {
      const months = extractCommitmentMonths(lower, campaignPeriod);
      if (months !== null) {
        commitmentMonths =
          commitmentMonths === null ? months : Math.max(commitmentMonths, months);
      }
      const severity: RiskLevel =
        months !== null && months >= 6 ? 'critical' : 'high';
      addHighlightFromMatch(
        candidateSpans,
        chunk,
        commitmentRegex,
        'commitment',
        severity,
        months ? `${months} Ay Taahhüt` : 'Açık Kalma Taahhüdü',
      );
      pushRestriction('commitment', {
        id: 'commitment-term',
        category: 'commitment',
        severity,
        title: months
          ? `${months} Ay Kesintisiz Açık Kalma Taahhüdü`
          : 'Süreli Açık Kalma / Düzenli Ödeme Taahhüdü',
        detail: months
          ? `Talimatın, kartın veya hesabın en az ${months} ay boyunca iptal edilmeden aktif tutulması ve ödemelerin düzenli yapılması şart koşuluyor.`
          : 'Kampanya kapsamında talimatın veya ürünün kesintisiz açık kalması ve düzenli ödeme yapılması isteniyor.',
        evidenceQuote: text,
        numericValue: months ?? undefined,
        unit: months ? 'ay' : undefined,
      });
    }

    // 3. EXPIRY
    if (expiryRegex.test(lower)) {
      let days = extractExpiryDays(lower);
      // Cross-sentence expiry fallback: previous sentence mentions reward load date,
      // current sentence mentions "son kullanım tarihi" / expiry date (e.g. VakıfBank live HTML)
      if (days === null && chunkIdx > 0) {
        const prevLower = chunks[chunkIdx - 1].lower;
        if (
          /(?:yüklenecek|yüklenir|yansıtılacak|yansıtılır|kullanılabilir\s+olacak)/.test(
            prevLower,
          ) &&
          /(?:son\s+kullanım|son\s+kullanma|kullanılmayan|geri\s+alın|geçerli)/.test(lower)
        ) {
          const loadDate = parseDateFromTurkish(prevLower);
          const expiryDate = parseDateFromTurkish(lower, loadDate?.getUTCFullYear());
          if (loadDate && expiryDate && expiryDate.getTime() > loadDate.getTime()) {
            const diffDays = Math.round(
              (expiryDate.getTime() - loadDate.getTime()) / (1000 * 60 * 60 * 24),
            );
            if (diffDays >= 2 && diffDays <= 365) {
              days = diffDays;
            }
          }
        }
      }
      if (days !== null) {
        bonusExpiryDays = bonusExpiryDays === null ? days : Math.min(bonusExpiryDays, days);
      }
      const isShort = days !== null && days <= 30;
      const severity: RiskLevel =
        isShort || /geri\s+alın|silin|sıfırlan/.test(lower) ? 'high' : 'medium';

      addHighlightFromMatch(
        candidateSpans,
        chunk,
        expiryRegex,
        'expiry',
        severity,
        days ? `${days} Gün Puan Süresi` : 'Puan Son Kullanım Süresi',
      );
      pushRestriction('expiry', {
        id: 'bonus-expiry',
        category: 'expiry',
        severity,
        title: days
          ? `Kazanılan Puan/Bonus ${days} Gün İçinde Kullanılmazsa Silinir`
          : 'Kazanılan Puan/Bonus İçin Son Kullanım Tarihi Sınırı',
        detail: days
          ? `Ödül olarak yüklenen puan/bonus ${days} gün içerisinde harcanmazsa otomatik olarak silinir veya geri alınır.`
          : 'Yüklenen puan/bonus belirtilen son kullanım tarihine kadar harcanmazsa kullanılmayan tutar geri alınır.',
        evidenceQuote: text,
        numericValue: days ?? undefined,
        unit: days ? 'gün' : undefined,
      });
    }

    // 4. ENROLLMENT
    if (enrollmentRegex.test(lower)) {
      const strictBefore = /önce/.test(lower);
      addHighlightFromMatch(
        candidateSpans,
        chunk,
        enrollmentRegex,
        'enrollment',
        'medium',
        strictBefore ? 'Harcama Öncesi Katılım' : 'Katılım Zorunluluğu',
      );
      pushRestriction('enrollment', {
        id: 'enrollment-required',
        category: 'enrollment',
        severity: 'medium',
        title: strictBefore
          ? 'Harcamadan Önce Uygulama/SMS Katılımı Zorunlu'
          : 'Mobil Uygulama veya SMS ile Kampanyaya Katılım Şartı',
        detail:
          'Katılım onayı verilmeden önce yapılan harcamalar veya talimatlar kampanyaya dahil edilmez.',
        evidenceQuote: text,
      });
    }

    // 5. SPEND THRESHOLD
    if (sameDayOrMultiDayRegex.test(lower)) {
      hasSameDayOrMultiDayThreshold = true;
      addHighlightFromMatch(
        candidateSpans,
        chunk,
        sameDayOrMultiDayRegex,
        'spend_threshold',
        'medium',
        'Gün/İşyeri İşlem Sınırı',
      );
      pushRestriction('spend_sameday', {
        id: 'spend-sameday-limit',
        category: 'spend_threshold',
        severity: 'medium',
        title: 'Aynı Gün / Farklı Gün İşlem Kısıtı',
        detail:
          'Aynı gün aynı işyerinden yapılan harcamaların yalnızca ilki sayılır veya harcamaların farklı günlerde yapılması gerekir.',
        evidenceQuote: text,
      });
    }
    if (spendThresholdRegex.test(lower)) {
      addHighlightFromMatch(
        candidateSpans,
        chunk,
        spendThresholdRegex,
        'spend_threshold',
        'medium',
        'Minimum Harcama Eşiği',
      );
      pushRestriction('spend_threshold', {
        id: 'spend-min-threshold',
        category: 'spend_threshold',
        severity: 'medium',
        title: 'Tek Seferde / Minimum Harcama Tutarı Şartı',
        detail:
          'Ödül kazanmak için harcamaların belirlenen alt tutarın üzerinde veya tek seferde yapılması gerekir; parçalı harcamalar birleştirilmez.',
        evidenceQuote: text,
      });
    }

    // 6. EXCLUSIONS
    if (exclusionsRegex.test(lower)) {
      addHighlightFromMatch(
        candidateSpans,
        chunk,
        exclusionsRegex,
        'exclusions',
        'medium',
        'Kapsam Dışı İşlem/Kart',
      );
      pushRestriction('exclusions', {
        id: 'exclusions-scope',
        category: 'exclusions',
        severity: 'medium',
        title: 'Hariç Tutulan Kart, Sektör veya İşlem Türleri',
        detail:
          'Ticari/ek kartlar, nakit avans, kuyum, vergi, sigorta, cüzdan yüklemeleri veya puan kullanımları kampanya dışında tutuluyor.',
        evidenceQuote: text,
      });
    }

    // 7. NEW CUSTOMER ONLY
    if (newCustomerRegex.test(lower)) {
      addHighlightFromMatch(
        candidateSpans,
        chunk,
        newCustomerRegex,
        'new_customer_only',
        'high',
        'Yalnızca Yeni Müşteri/İlk Kart',
      );
      pushRestriction('new_customer_only', {
        id: 'new-customer-only',
        category: 'new_customer_only',
        severity: 'high',
        title: 'Yalnızca Yeni Müşteri / İlk Kez Kart veya Talimat Koşulu',
        detail:
          'Mevcut müşteriler, aktif kart sahipleri veya yakın dönemde iptal edip yeniden başvuranlar kampanyadan faydalanamaz.',
        evidenceQuote: text,
      });
    }

    // 8. FEE / INTEREST
    if (feeInterestRegex.test(lower)) {
      const onlyNegated =
        negatedFeeGuardRegex.test(lower) &&
        !/(?:sigorta|kmh|kredili\s+mevduat|ek\s+hesap|kurtaran\s+hesap|kkdf|bsmv|kkb|kredi\s+skoru|findeks|yıllık\s+kart\s+ücreti|kart\s+aidatı\s+(?:yansıt|tahsil|alınır)|tahsis\s+ücreti|katılım\s+bedeli|işlem\s+faizi|nakit\s+avans\s+faiz|faiz\s+işletil|tcmb\s+azami\s+faiz|masraf|vade\s+farkı|komisyon\s+alınır|ücretlidir|ücretli\s+sms)/.test(
          lower,
        );
      if (!onlyNegated) {
        addHighlightFromMatch(
          candidateSpans,
          chunk,
          feeInterestRegex,
          'fee_interest',
          'high',
          'Aidat / Faiz / Ek Ürün Şartı',
        );
        pushRestriction('fee_interest', {
          id: 'fee-interest-cost',
          category: 'fee_interest',
          severity: 'high',
          title: 'Aidat, Faiz, KMH veya Zorunlu Sigorta Maliyeti',
          detail:
            'Kampanya ek hesap (KMH), sigorta poliçesi, kart aidatı veya faiz/vergi (KKDF/BSMV) gibi gizli maliyet unsurları içeriyor.',
          evidenceQuote: text,
        });
      }
    }

    // 9. CHANNEL LIMIT
    if (channelLimitRegex.test(lower)) {
      addHighlightFromMatch(
        candidateSpans,
        chunk,
        channelLimitRegex,
        'channel_limit',
        'medium',
        'POS / Kanal Kısıtı',
      );
      pushRestriction('channel_limit', {
        id: 'channel-limit',
        category: 'channel_limit',
        severity: 'medium',
        title: 'Belirli Banka POS’u veya Ödeme Kanalı Kısıtı',
        detail:
          'İşlemin yalnızca belirli banka POS cihazından, fiziki POS, QR, temassız veya online kanaldan geçmesi şart koşuluyor.',
        evidenceQuote: text,
      });
    }

    // 10. QUOTA CAP
    if (quotaCapRegex.test(lower)) {
      addHighlightFromMatch(
        candidateSpans,
        chunk,
        quotaCapRegex,
        'quota_cap',
        'high',
        'Kontenjan / Bütçe Sınırı',
      );
      pushRestriction('quota_cap', {
        id: 'quota-cap',
        category: 'quota_cap',
        severity: 'high',
        title: 'Sınırlı Kontenjan veya Kampanya Bütçesi',
        detail:
          'Kampanya ilk belirli sayıda katılımcı veya sınırlı bütçe ile kısıtlıdır; bitiş tarihinden önce sona erebilir.',
        evidenceQuote: text,
      });
    }
  }

  // Upgrade existing commitment restriction if severity or months changed across sentences
  const commitItem = restrictions.find((r) => r.category === 'commitment');
  if (commitItem && commitmentMonths !== null) {
    commitItem.numericValue = commitmentMonths;
    commitItem.unit = 'ay';
    if (commitmentMonths >= 6) commitItem.severity = 'critical';
    commitItem.title = `${commitmentMonths} Ay Kesintisiz Açık Kalma Taahhüdü`;
  }

  const expiryItem = restrictions.find((r) => r.category === 'expiry');
  if (expiryItem && bonusExpiryDays !== null) {
    expiryItem.numericValue = bonusExpiryDays;
    expiryItem.unit = 'gün';
    if (bonusExpiryDays <= 30) expiryItem.severity = 'high';
    expiryItem.title = `Kazanılan Puan/Bonus ${bonusExpiryDays} Gün İçinde Kullanılmazsa Silinir`;
  }

  // Extract financial numbers
  const { rewardAmountTL, minSpendTL, effectiveReturnPct } = extractFinancialMetrics(lowerText);

  // Calibrated risk score (0 - 100)
  const presentCategories = new Set(restrictions.map((r) => r.category));
  let score = 0;

  if (presentCategories.has('clawback')) {
    score += hasSevereClawback ? 38 : 18;
  }
  if (presentCategories.has('commitment')) {
    if (commitmentMonths !== null && commitmentMonths >= 12) score += 34;
    else if (commitmentMonths !== null && commitmentMonths >= 6) score += 26;
    else score += 18;
  }
  if (presentCategories.has('expiry')) {
    if (bonusExpiryDays !== null && bonusExpiryDays <= 15) score += 22;
    else if (bonusExpiryDays !== null && bonusExpiryDays <= 30) score += 16;
    else score += 11;
  }
  if (presentCategories.has('fee_interest')) score += 18;
  if (presentCategories.has('new_customer_only')) score += 14;
  if (presentCategories.has('quota_cap')) score += 12;
  if (presentCategories.has('spend_threshold')) {
    score += hasSameDayOrMultiDayThreshold ? 12 : 8;
  }
  if (presentCategories.has('enrollment')) score += 8;
  if (presentCategories.has('channel_limit')) score += 8;
  if (presentCategories.has('exclusions')) score += 7;

  // Compound trap boost: clawback + commitment is always critical (>= 75)
  const hasClawbackAndCommitment = hasClawbackRisk && presentCategories.has('commitment');
  if (hasClawbackAndCommitment && score < 75) {
    score = 75;
  }

  const riskScore = Math.max(0, Math.min(100, Math.round(score)));
  const riskLevel: RiskLevel =
    hasClawbackAndCommitment || riskScore >= 70
      ? 'critical'
      : riskScore >= 45
        ? 'high'
        : riskScore >= 20
          ? 'medium'
          : 'low';

  // Sort restrictions by severity (critical -> high -> medium -> low)
  restrictions.sort((a, b) => SEVERITY_PRIORITY[b.severity] - SEVERITY_PRIORITY[a.severity]);

  const highlightSpans = resolveNonOverlappingSpans(candidateSpans, rawText.length);
  const summary = buildSummary({
    riskLevel,
    hasClawbackRisk,
    commitmentMonths,
    bonusExpiryDays,
    restrictions,
  });
  const checklist = buildChecklist({
    hasClawbackRisk,
    commitmentMonths,
    bonusExpiryDays,
    minSpendTL,
    restrictions,
  });

  const inferredTitle =
    options?.title?.trim() ||
    (chunks[0]?.text ? chunks[0].text.slice(0, 110).trim() : 'Kampanya Koşulları Analizi');

  return {
    title: inferredTitle,
    summary,
    riskScore,
    riskLevel,
    hasClawbackRisk,
    commitmentMonths,
    bonusExpiryDays,
    rewardAmountTL,
    minSpendTL,
    effectiveReturnPct,
    restrictions,
    checklist,
    highlightSpans,
    rawText,
  };
}

// ============================================================================
// SSRF-Protected URL Fetcher & Cheerio Text Extractor
// ============================================================================

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = isIP(ip);
  if (version === 4) {
    return isPrivateOrReservedIPv4(ip);
  }
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1
    if (ip.startsWith('::ffff:')) {
      const tail = ip.slice(7);
      if (isIP(tail) === 4) return isPrivateOrReservedIPv4(tail);
      const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (hexPair) {
        const hi = Number.parseInt(hexPair[1], 16);
        const lo = Number.parseInt(hexPair[2], 16);
        const mapped = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateOrReservedIPv4(mapped);
      }
      return true;
    }
    // Unique local fc00::/7, link-local fe80::/10, multicast ff00::/8
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
    if (/^fe[89ab]/i.test(ip)) return true;
    if (ip.startsWith('ff')) return true;
    return false;
  }
  return true;
}

/**
 * Validates that a URL is strictly public http/https and does not point to
 * localhost, loopback, link-local, RFC1918 private networks, or internal hosts.
 */
export async function assertSafePublicUrl(urlString: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(urlString.trim());
  } catch {
    throw new Error('Geçersiz URL formatı. Lütfen http:// veya https:// ile başlayan geçerli bir adres girin.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Güvenlik kısıtı: Yalnızca http:// ve https:// protokollerine izin verilir.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Güvenlik kısıtı: Kullanıcı bilgisi içeren URL adresleri kabul edilmez.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new Error('Geçersiz alan adı.');
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '0.0.0.0' ||
    hostname === '::1'
  ) {
    throw new Error('Güvenlik kısıtı: Yerel veya dahili ağ adreslerine (localhost/private IP) istek yapılamaz.');
  }

  // Reject numeric/octal/hex IP obfuscations like http://2130706433 or http://0x7f000001
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    throw new Error('Güvenlik kısıtı: Doğrudan sayısal IP adreslerine izin verilmez.');
  }

  if (isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Güvenlik kısıtı: Özel (private) veya yerel IP adreslerine istek yapılamaz.');
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await lookup(hostname, { all: true });
  } catch {
    throw new Error(`Alan adı çözümlenemedi: ${hostname}`);
  }

  if (!resolved.length) {
    throw new Error(`Alan adı için IP kaydı bulunamadı: ${hostname}`);
  }

  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('Güvenlik kısıtı: Hedef alan adı özel/yerel bir IP adresine çözümlendi.');
    }
  }

  return parsed;
}

function extractReadableTextFromHtml(html: string): { title: string; text: string } {
  const $ = cheerio.load(html);

  const pageTitle =
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').first().text().trim() ||
    'Kampanya Sayfası';

  $(
    'script, style, noscript, svg, iframe, canvas, template, nav, footer, header, form, button, aside, [aria-hidden="true"]',
  ).remove();

  // Prefer campaign/article main container if available and substantial
  const preferredSelectors = [
    'main',
    'article',
    '[class*="campaign-detail"]',
    '[class*="kampanya-detay"]',
    '[class*="campaign"]',
    '[class*="kampanya"]',
    '[class*="kosul"]',
    '[class*="detail"]',
    '[role="main"]',
  ];

  let root = $('body') as ReturnType<typeof $>;
  for (const selector of preferredSelectors) {
    const candidate = $(selector).first();
    if (candidate.length > 0 && candidate.text().replace(/\s+/g, ' ').trim().length >= 200) {
      root = candidate;
      break;
    }
  }

  // Insert explicit line breaks around block elements so bullet lists stay crisp
  root.find('br').replaceWith('\n');
  root.find('p, li, h1, h2, h3, h4, h5, h6, tr, div, section').each((_, el) => {
    $(el).append('\n');
  });

  const rawExtracted = root.text();
  const lines = rawExtracted
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\u00A0]+/g, ' ').trim())
    .filter((line) => line.length >= 3);

  // Deduplicate immediate consecutive identical lines
  const deduped: string[] = [];
  for (const line of lines) {
    if (deduped[deduped.length - 1] !== line) {
      deduped.push(line);
    }
  }

  return {
    title: pageTitle.replace(/\s+/g, ' ').trim(),
    text: deduped.join('\n').slice(0, 60_000),
  };
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

/**
 * Fetches a public campaign URL with SSRF protection, realistic User-Agent,
 * 10-second timeout, and Cheerio HTML-to-text extraction.
 */
export async function fetchAndExtractUrlText(url: string): Promise<FetchedUrlContent> {
  const maxRedirects = 5;
  let currentUrl = (await assertSafePublicUrl(url)).toString();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);

  try {
    let response: Response | null = null;

    for (let hop = 0; hop <= maxRedirects; hop++) {
      response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
          'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.7,en;q=0.5',
          'Cache-Control': 'no-cache',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) break;
        const resolvedNext = new URL(location, currentUrl).toString();
        currentUrl = (await assertSafePublicUrl(resolvedNext)).toString();
        continue;
      }

      break;
    }

    if (!response) {
      throw new Error('Sayfa indirilemedi.');
    }
    if (!response.ok) {
      throw new Error(`Sayfa yüklenemedi (HTTP ${response.status}). Banka sitesi bot koruması uyguluyor olabilir; kampanya metnini kopyalayıp doğrudan yapıştırabilirsiniz.`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('text/plain') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      throw new Error(`Desteklenmeyen içerik türü: ${contentType}`);
    }

    const bodyText = await response.text();
    if (bodyText.length > 3_000_000) {
      throw new Error('Sayfa boyutu analiz limitini aşıyor.');
    }

    if (contentType.includes('text/plain')) {
      return {
        title: new URL(currentUrl).hostname,
        text: bodyText.trim().slice(0, 60_000),
        finalUrl: currentUrl,
      };
    }

    const extracted = extractReadableTextFromHtml(bodyText);
    if (extracted.text.length < 30) {
      throw new Error(
        'Sayfadan yeterli metin çıkarılamadı (sayfa JavaScript ile yükleniyor veya koruma altında olabilir). Kampanya koşullarını kopyalayıp metin alanına yapıştırın.',
      );
    }

    return {
      title: extracted.title,
      text: extracted.text,
      finalUrl: currentUrl,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('URL isteği 10 saniye içinde yanıt vermedi (zaman aşımı).');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Convenience helper producing a full AnalyzeResponse from text or URL.
 */
export async function analyzeCampaignInput(input: {
  text?: string;
  url?: string;
  title?: string;
}): Promise<AnalyzeResponse> {
  let rawText = input.text?.trim() ?? '';
  let resolvedTitle = input.title?.trim();
  let fetchedFromUrl: string | undefined;

  if (!rawText && input.url?.trim()) {
    const fetched = await fetchAndExtractUrlText(input.url.trim());
    rawText = fetched.text;
    fetchedFromUrl = fetched.finalUrl;
    if (!resolvedTitle) resolvedTitle = fetched.title;
  }

  if (!rawText || rawText.length < 10) {
    throw new Error('Analiz için en az 10 karakterlik kampanya metni veya geçerli bir URL gereklidir.');
  }

  const analyzed = analyzeCampaignText(rawText, { title: resolvedTitle });
  return {
    ...analyzed,
    fetchedFromUrl,
  };
}
