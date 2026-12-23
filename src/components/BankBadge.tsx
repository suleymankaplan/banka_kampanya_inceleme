import { BANK_MAP } from '../../shared/banks';
import type { BankId } from '../../shared/types';

interface BankBadgeProps {
  bankId: BankId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showName?: boolean;
  className?: string;
}

const BANK_MONOGRAMS: Record<BankId, string> = {
  garanti: 'GB',
  yapikredi: 'YK',
  isbank: 'İŞ',
  akbank: 'AK',
  qnb: 'QN',
  ziraat: 'ZB',
  vakifbank: 'VB',
  halkbank: 'HB',
  denizbank: 'DB',
  teb: 'TB',
};

const SIZE_CLASSES: Record<NonNullable<BankBadgeProps['size']>, string> = {
  xs: 'h-6 w-6 text-[10px] rounded-md',
  sm: 'h-8 w-8 text-[11px] rounded-lg',
  md: 'h-10 w-10 text-xs rounded-xl',
  lg: 'h-12 w-12 text-sm rounded-xl',
};

export function BankBadge({
  bankId,
  size = 'sm',
  showName = false,
  className = '',
}: BankBadgeProps) {
  const bank = BANK_MAP[bankId];
  if (!bank) return null;

  const monogram = BANK_MONOGRAMS[bankId] ?? bank.shortName.slice(0, 2).toUpperCase();
  const isLightBrand = bankId === 'vakifbank';

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span
        className={`relative inline-flex shrink-0 items-center justify-center font-display font-extrabold tracking-tight select-none shadow-xs ${SIZE_CLASSES[size]}`}
        style={{
          backgroundColor: bank.brandColor,
          color: isLightBrand ? '#0F172A' : '#FFFFFF',
          boxShadow: `inset 0 0 0 1px ${isLightBrand ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.18)'}`,
        }}
        title={bank.name}
        aria-label={bank.name}
      >
        {/* Subtle editorial geometric corner glint */}
        <span
          className="pointer-events-none absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full opacity-35"
          style={{
            backgroundColor: isLightBrand ? '#0F172A' : '#FFFFFF',
          }}
        />
        <span>{monogram}</span>
      </span>
      {showName && (
        <span className="truncate font-display text-sm font-bold text-slate-900">
          {bank.shortName}
        </span>
      )}
    </span>
  );
}
