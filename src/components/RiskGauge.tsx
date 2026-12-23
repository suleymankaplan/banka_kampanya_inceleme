import {
  AlertOctagon,
  BadgeAlert,
  Ban,
  CalendarClock,
  CheckSquare,
  Coins,
  CreditCard,
  Hourglass,
  UserPlus,
  Users,
} from 'lucide-react';
import type { RestrictionCategory, RiskLevel } from '../../shared/types';
import { getRiskTheme } from '../lib/format';

interface RiskGaugeProps {
  score: number;
  level: RiskLevel;
  size?: 'sm' | 'md' | 'lg';
  showDescription?: boolean;
  className?: string;
}

export function RiskGauge({
  score,
  level,
  size = 'sm',
  showDescription = false,
  className = '',
}: RiskGaugeProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const theme = getRiskTheme(level);

  const barHeight = size === 'lg' ? 'h-2.5' : size === 'md' ? 'h-2' : 'h-1.5';

  return (
    <div className={`w-full ${className}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono-num text-[11px] font-semibold tracking-wide"
          style={{
            color: theme.text,
            backgroundColor: theme.bg,
            borderColor: theme.border,
          }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: theme.dot }}
          />
          {theme.badgeText} • {clamped}/100
        </span>
        {showDescription && (
          <span className="text-xs font-medium text-slate-500">{theme.label}</span>
        )}
      </div>

      <div
        className={`w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/80 ${barHeight}`}
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Risk skoru 100 üzerinden ${clamped}`}
      >
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${Math.max(4, clamped)}%`,
            backgroundColor: theme.bar,
          }}
        />
      </div>
    </div>
  );
}

interface RestrictionIconProps {
  category: RestrictionCategory;
  className?: string;
}

export function RestrictionIcon({
  category,
  className = 'h-4 w-4',
}: RestrictionIconProps) {
  switch (category) {
    case 'clawback':
      return <AlertOctagon className={className} />;
    case 'commitment':
      return <CalendarClock className={className} />;
    case 'expiry':
      return <Hourglass className={className} />;
    case 'enrollment':
      return <CheckSquare className={className} />;
    case 'spend_threshold':
      return <Coins className={className} />;
    case 'exclusions':
      return <Ban className={className} />;
    case 'new_customer_only':
      return <UserPlus className={className} />;
    case 'fee_interest':
      return <BadgeAlert className={className} />;
    case 'channel_limit':
      return <CreditCard className={className} />;
    case 'quota_cap':
      return <Users className={className} />;
    default:
      return <AlertOctagon className={className} />;
  }
}
