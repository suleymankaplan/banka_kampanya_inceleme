import type {
  BankId,
  BankMetadata,
  CampaignCategory,
  RestrictionCategory,
  RiskLevel,
} from './types';

export const BANK_IDS: readonly BankId[] = [
  'garanti',
  'yapikredi',
  'isbank',
  'akbank',
  'qnb',
  'ziraat',
  'vakifbank',
  'halkbank',
  'denizbank',
  'teb',
] as const;

export const BANKS: readonly BankMetadata[] = [
  {
    id: 'garanti',
    name: 'Garanti BBVA',
    shortName: 'Garanti',
    cardBrands: ['Bonus', 'Miles&Smiles', 'Shop&Fly', 'American Express'],
    brandColor: '#00854A',
    brandAccentColor: '#E6F4ED',
    portalUrl: 'https://www.bonus.com.tr/kampanyalar',
    mobileApp: 'BonusFlaş / Garanti BBVA Mobil',
  },
  {
    id: 'yapikredi',
    name: 'Yapı Kredi',
    shortName: 'Yapı Kredi',
    cardBrands: ['World', 'Adios', 'Crystal', 'Play'],
    brandColor: '#004990',
    brandAccentColor: '#E6EFF8',
    portalUrl: 'https://www.worldcard.com.tr/kampanyalar',
    mobileApp: 'World Mobil / Yapı Kredi Mobil',
  },
  {
    id: 'isbank',
    name: 'Türkiye İş Bankası',
    shortName: 'İş Bankası',
    cardBrands: ['Maximum', 'Maximiles', 'Privia'],
    brandColor: '#00338D',
    brandAccentColor: '#E6ECF7',
    portalUrl: 'https://www.maximum.com.tr/kampanyalar',
    mobileApp: 'İşCep / Maximum Mobil',
  },
  {
    id: 'akbank',
    name: 'Akbank',
    shortName: 'Akbank',
    cardBrands: ['Axess', 'Wings', 'Free'],
    brandColor: '#E21A22',
    brandAccentColor: '#FDECEC',
    portalUrl: 'https://www.axess.com.tr/axess/kampanyalar',
    mobileApp: 'Juzdan / Akbank Mobil',
  },
  {
    id: 'qnb',
    name: 'QNB',
    shortName: 'QNB',
    cardBrands: ['CardFinans', 'QNB Miles&Smiles', 'Fix Card'],
    brandColor: '#5C068C',
    brandAccentColor: '#F2E8F8',
    portalUrl: 'https://www.qnb.com.tr/kampanyalar',
    mobileApp: 'QNB Mobil',
  },
  {
    id: 'ziraat',
    name: 'Ziraat Bankası',
    shortName: 'Ziraat',
    cardBrands: ['Bankkart', 'Bankkart Combo', 'Bankkart Başak'],
    brandColor: '#E30613',
    brandAccentColor: '#FDE8E9',
    portalUrl: 'https://www.bankkart.com.tr/kampanyalar',
    mobileApp: 'Bankkart Mobil / Ziraat Mobil',
  },
  {
    id: 'vakifbank',
    name: 'VakıfBank',
    shortName: 'VakıfBank',
    cardBrands: ['VakıfBank World', 'Platinum Plus', 'Rail&Miles'],
    brandColor: '#F5A600',
    brandAccentColor: '#FEF6E4',
    portalUrl: 'https://www.vakifkart.com.tr/kampanyalar',
    mobileApp: 'VakıfBank Mobil / Cepte Kazan',
  },
  {
    id: 'halkbank',
    name: 'Halkbank',
    shortName: 'Halkbank',
    cardBrands: ['Paraf', 'Parafly', 'Parafree'],
    brandColor: '#005BAC',
    brandAccentColor: '#E6F0FA',
    portalUrl: 'https://www.paraf.com.tr/tr/kampanyalar.html',
    mobileApp: 'Paraf Mobil / Halkbank Mobil',
  },
  {
    id: 'denizbank',
    name: 'DenizBank',
    shortName: 'DenizBank',
    cardBrands: ['DenizBonus', 'Afili Bonus', 'Net Kart'],
    brandColor: '#00529B',
    brandAccentColor: '#E6EEF7',
    portalUrl: 'https://www.denizbank.com/kampanyalar',
    mobileApp: 'DenizKartım / MobilDeniz',
  },
  {
    id: 'teb',
    name: 'TEB',
    shortName: 'TEB',
    cardBrands: ['TEB Bonus', 'CEPTETEB', 'Yıldız Priority'],
    brandColor: '#00915A',
    brandAccentColor: '#E6F5EF',
    portalUrl: 'https://www.teb.com.tr/kampanyalar/',
    mobileApp: 'CEPTETEB / BonusFlaş',
  },
] as const;

export const BANK_MAP: Record<BankId, BankMetadata> = Object.fromEntries(
  BANKS.map((bank) => [bank.id, bank]),
) as Record<BankId, BankMetadata>;

export function isBankId(value: string): value is BankId {
  return (BANK_IDS as readonly string[]).includes(value);
}

export function getBankMetadata(bankId: BankId): BankMetadata {
  return BANK_MAP[bankId];
}

export const CAMPAIGN_CATEGORY_LABELS: Record<CampaignCategory, string> = {
  fatura: 'Fatura & Otomatik Ödeme',
  market: 'Market & Süpermarket',
  akaryakit: 'Akaryakıt',
  seyahat: 'Seyahat & Ulaşım',
  alisveris: 'Alışveriş & E-Ticaret',
  yeni_musteri: 'Yeni Müşteri & Kart',
  yeme_icme: 'Yeme & İçme',
  saglik_egitim: 'Sağlık & Eğitim',
  nakit_kredi: 'Nakit & Kredi',
  diger: 'Diğer',
};

export interface RestrictionCategoryMeta {
  label: string;
  shortLabel: string;
  description: string;
  defaultSeverity: RiskLevel;
}

export const RESTRICTION_CATEGORY_META: Record<
  RestrictionCategory,
  RestrictionCategoryMeta
> = {
  clawback: {
    label: 'Geri Alım (Clawback) Riski',
    shortLabel: 'Geri Alım',
    description:
      'Talimat iptali, iade veya şart ihlalinde verilen bonus/puan karta borç olarak geri yansıtılır.',
    defaultSeverity: 'critical',
  },
  commitment: {
    label: 'Süreli Taahhüt / Açık Kalma Şartı',
    shortLabel: 'Taahhüt',
    description:
      'Talimatın, hesabın veya kartın belirli ay/yıl boyunca kesintisiz açık tutulması gerekir.',
    defaultSeverity: 'critical',
  },
  expiry: {
    label: 'Kısa Süreli Puan/Bonus Silinmesi',
    shortLabel: 'Son Kullanım',
    description:
      'Kazanılan puan veya bonus belirtilen tarihe kadar harcanmazsa otomatik silinir/geri alınır.',
    defaultSeverity: 'high',
  },
  enrollment: {
    label: 'Harcama Öncesi Katılım Zorunluluğu',
    shortLabel: 'Ön Katılım',
    description:
      'Harcamadan önce mobil uygulamadan "Katıl" butonuna basılması veya SMS gönderilmesi gerekir.',
    defaultSeverity: 'medium',
  },
  spend_threshold: {
    label: 'Tek Seferde / Günlük Harcama Eşiği',
    shortLabel: 'Harcama Şartı',
    description:
      'Belirli alt tutar, farklı günlerde işlem veya aynı gün aynı işyerinde tek işlem kuralı uygulanır.',
    defaultSeverity: 'medium',
  },
  exclusions: {
    label: 'Hariç Tutulan Kart / Sektör / İşlemler',
    shortLabel: 'Hariçler',
    description:
      'Ticari kart, ek kart, nakit avans, kuyum, vergi, sigorta veya dijital cüzdan işlemleri sayılmaz.',
    defaultSeverity: 'medium',
  },
  new_customer_only: {
    label: 'Yalnızca Yeni Müşteri / İlk Kart',
    shortLabel: 'Yeni Müşteri',
    description:
      'Mevcut müşteriler veya son dönemde kartını kapatanlar kampanyadan faydalanamaz.',
    defaultSeverity: 'high',
  },
  fee_interest: {
    label: 'Aidat, Faiz veya Ek Ürün Şartı',
    shortLabel: 'Aidat/Faiz',
    description:
      'Kart aidatı, KMH/ek hesap faizi, sigorta veya taksit ücreti gibi ek maliyetler doğabilir.',
    defaultSeverity: 'high',
  },
  channel_limit: {
    label: 'Kanal / POS / Ödeme Yöntemi Kısıtı',
    shortLabel: 'Kanal Kısıtı',
    description:
      'Sadece belirli banka POS cihazı, fiziki POS, QR, temassız veya online işlemler geçerlidir.',
    defaultSeverity: 'medium',
  },
  quota_cap: {
    label: 'Kontenjan / Bütçe Sınırı',
    shortLabel: 'Kontenjan',
    description:
      'Kampanya ilk belirli sayıda katılımcı veya sınırlı bütçe ile kısıtlıdır; erken bitebilir.',
    defaultSeverity: 'high',
  },
};

export interface RiskLevelMeta {
  label: string;
  shortLabel: string;
  minScore: number;
  description: string;
}

export const RISK_LEVEL_META: Record<RiskLevel, RiskLevelMeta> = {
  critical: {
    label: 'Kritik Tuzak Riski',
    shortLabel: 'Kritik',
    minScore: 70,
    description: 'Geri alım (clawback) ve/veya uzun süreli taahhüt şartı içeriyor.',
  },
  high: {
    label: 'Yüksek Kısıtlılık',
    shortLabel: 'Yüksek',
    minScore: 45,
    description: 'Puanın yanmasına veya kazancın iptaline yol açabilecek kritik koşullar var.',
  },
  medium: {
    label: 'Orta Düzey Şartlar',
    shortLabel: 'Orta',
    minScore: 20,
    description: 'Ön katılım, harcama eşiği veya standart sektör/kart hariçleri mevcut.',
  },
  low: {
    label: 'Düşük Risk / Şeffaf',
    shortLabel: 'Düşük',
    minScore: 0,
    description: 'Geri alım veya ağır taahhüt tespit edilmedi; standart koşullar geçerli.',
  },
};
