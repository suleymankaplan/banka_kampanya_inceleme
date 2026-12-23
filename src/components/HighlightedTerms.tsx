import { Check, Copy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { RESTRICTION_CATEGORY_META } from '../../shared/banks';
import type { HighlightSpan, RiskLevel } from '../../shared/types';
import { getRiskTheme, SEVERITY_RANK } from '../lib/format';

interface HighlightedTermsProps {
  text: string;
  spans: HighlightSpan[];
  title?: string;
}

interface RenderSegment {
  text: string;
  span: HighlightSpan | null;
  extraLabels: string[];
}

function buildSafeSegments(text: string, spans: HighlightSpan[]): RenderSegment[] {
  if (!text) return [];
  if (!Array.isArray(spans) || spans.length === 0) {
    return [{ text, span: null, extraLabels: [] }];
  }

  const len = text.length;
  // Sanitize and clamp all spans to valid bounds [0, text.length]
  const validSpans: HighlightSpan[] = [];
  for (const raw of spans) {
    if (!raw || typeof raw.start !== 'number' || typeof raw.end !== 'number') {
      continue;
    }
    const start = Math.max(0, Math.min(len, Math.floor(raw.start)));
    const end = Math.max(0, Math.min(len, Math.floor(raw.end)));
    if (end <= start) continue;
    validSpans.push({
      ...raw,
      start,
      end,
    });
  }

  if (validSpans.length === 0) {
    return [{ text, span: null, extraLabels: [] }];
  }

  // Build atomic boundary points so overlapping spans never crash or duplicate characters
  const boundarySet = new Set<number>([0, len]);
  for (const s of validSpans) {
    boundarySet.add(s.start);
    boundarySet.add(s.end);
  }
  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);

  const segments: RenderSegment[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const segStart = boundaries[i];
    const segEnd = boundaries[i + 1];
    if (segEnd <= segStart) continue;

    const covering = validSpans.filter((s) => s.start <= segStart && s.end >= segEnd);
    const slice = text.slice(segStart, segEnd);

    if (covering.length === 0) {
      segments.push({ text: slice, span: null, extraLabels: [] });
      continue;
    }

    // Pick highest-severity covering span as primary visual style
    covering.sort((a, b) => {
      const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
      if (sevDiff !== 0) return sevDiff;
      return a.end - a.start - (b.end - b.start);
    });

    const primary = covering[0];
    const extraLabels = Array.from(
      new Set(
        covering
          .slice(1)
          .map((s) => s.label || RESTRICTION_CATEGORY_META[s.category]?.label || ''),
      ),
    ).filter(Boolean);

    segments.push({
      text: slice,
      span: primary,
      extraLabels,
    });
  }

  return segments;
}

const LEGEND_LEVELS: RiskLevel[] = ['critical', 'high', 'medium', 'low'];

export function HighlightedTerms({
  text,
  spans,
  title = 'Orijinal Kampanya Metni',
}: HighlightedTermsProps) {
  const [copied, setCopied] = useState(false);

  const segments = useMemo(() => buildSafeSegments(text, spans), [text, spans]);

  const activeLevels = useMemo(() => {
    const found = new Set<RiskLevel>();
    for (const seg of segments) {
      if (seg.span) found.add(seg.span.severity);
    }
    return LEGEND_LEVELS.filter((lvl) => found.has(lvl));
  }, [segments]);

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in non-secure context; ignore gracefully
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h4 className="font-display text-xs font-bold tracking-wider text-slate-700 uppercase">
            {title}
          </h4>
          {activeLevels.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {activeLevels.map((lvl) => {
                const theme = getRiskTheme(lvl);
                return (
                  <span
                    key={lvl}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: theme.markBg,
                      color: theme.text,
                    }}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: theme.dot }}
                    />
                    {theme.label}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              Kopyalandı
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Metni Kopyala
            </>
          )}
        </button>
      </div>

      <div className="max-h-80 overflow-y-auto px-4 py-3.5 text-[13.5px] leading-relaxed text-slate-700 whitespace-pre-wrap scrollbar-subtle">
        {segments.length === 0 ? (
          <p className="italic text-slate-400">Orijinal kampanya metni bulunmuyor.</p>
        ) : (
          segments.map((seg, idx) => {
            if (!seg.span) {
              return <span key={idx}>{seg.text}</span>;
            }
            const theme = getRiskTheme(seg.span.severity);
            const catLabel =
              RESTRICTION_CATEGORY_META[seg.span.category]?.label ?? seg.span.category;
            const tooltip = [
              `${catLabel}: ${seg.span.label}`,
              ...seg.extraLabels.map((l) => `• ${l}`),
            ].join(' | ');

            return (
              <mark
                key={idx}
                title={tooltip}
                className="group relative cursor-help rounded-xs px-0.5 py-0.25 font-medium transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: theme.markBg,
                  color: '#0F172A',
                  borderBottom: `2px solid ${theme.markBorder}`,
                }}
              >
                {seg.text}
              </mark>
            );
          })
        )}
      </div>

      {spans.length > 0 && (
        <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-2 text-[11px] text-slate-500">
          Vurgulanan ifadelerin üzerine gelerek ilgili kısıtlılık kategorisini görebilirsiniz.
        </div>
      )}
    </div>
  );
}
