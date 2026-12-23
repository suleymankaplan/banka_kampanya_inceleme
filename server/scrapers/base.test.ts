import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  buildCampaign, extractDateRangeFromText, getBaselineCampaignsForBank, isCampaignExpired,
  mergeLiveWithBaseline, parseTurkishDateToIso,
} from './base';

const checkedAt = '2026-12-23T12:00:00Z';
afterEach(() => vi.useRealTimers());

describe('Tarih ve kaynak doğruluğu', () => {
  it('yıl geçişini ve geçersiz tarihleri ayırır', () => {
    expect(extractDateRangeFromText('21 Aralık 2026 - 6 Ocak 2027')).toEqual({
      startDate: '2026-12-21', endDate: '2027-01-06',
    });
    expect(parseTurkishDateToIso('31.02.2026')).toBeUndefined();
    vi.useFakeTimers();
    vi.setSystemTime('2026-12-31T20:59:59.999Z');
    expect(isCampaignExpired('2026-12-31')).toBe(false);
    vi.setSystemTime('2026-12-31T21:00:00Z');
    expect(isCampaignExpired('2026-12-31')).toBe(true);
  });

  it('katılım ve ödül tarihlerini ayrı tutar', () => {
    const c = buildCampaign({
      bankId: 'teb', title: 'Market alışverişi', sourceType: 'live_scraped',
      officialUrl: 'https://example.org/market', endDate: '2027-01-11',
      rawTermsText: 'Kampanya 1-31 Aralık 2026 tarihleri arasında geçerlidir. Kazanılan indirim 11 Ocak 2027 tarihinde kredi kartına yansıyacaktır. Puanların son kullanım tarihi 7 Şubat 2027 olacaktır.',
    }, checkedAt);
    expect(c).toMatchObject({ endDate: '2026-12-31', rewardLoadDate: '2027-01-11', rewardExpiryDate: '2027-02-07' });
  });

  it('aynı URL yenilendiğinde arşiv ödülünü kopyalamaz', () => {
    const base = getBaselineCampaignsForBank('garanti')[0];
    const result = mergeLiveWithBaseline('garanti', [{
      bankId: 'garanti', title: 'Yeni kampanya 900 TL bonus', officialUrl: base.officialUrl,
      sourceType: 'live_scraped', rawTermsText: 'Yeni kampanya kapsamında toplam 900 TL bonus kazanabilirsiniz. Bu kampanya 1-31 Ocak 2027 tarihleri arasında geçerlidir. Detaylı koşullar geçerlidir.',
    }], checkedAt);
    const live = result.campaigns.find(c => c.id === base.id);
    expect(live).toMatchObject({ rewardAmountTL: 900, endDate: '2027-01-31', sourceType: 'live_scraped' });
    expect(live?.shortSummary).not.toBe(base.shortSummary);
    expect(result.campaigns.find(c => c.sourceType === 'verified_snapshot')?.lastCheckedAt).toBe('2026-12-22T11:20:00Z');
    expect(mergeLiveWithBaseline('garanti', [], '2027-02-01T00:00:00Z').campaigns).toHaveLength(0);
  });

  it('kategori sayfasını kampanya olarak saymaz', () => {
    expect(mergeLiveWithBaseline('akbank', [{
      bankId: 'akbank', title: 'Akaryakıt / Otomotiv', sourceType: 'live_scraped',
      officialUrl: 'https://www.axess.com.tr/axess/kampanyalar/akaryakit--otomotiv',
      rawTermsText: 'Kampanyalarda Ara\nKampanyaları Filtrele\n'.repeat(5),
    }], checkedAt).liveCount).toBe(0);
  });
});

it('tek katılım tarihini ödül yükleme tarihinden ayırır', () => {
  expect(extractDateRangeFromText('28 Şubat 2027 tarihine kadar mobil uygulamada geçerli fırsatı kaçırmayın.'))
    .toEqual({ endDate: '2027-02-28' });
  expect(extractDateRangeFromText('Kampanya puanları 7 Ocak 2027 tarihine kadar yüklenecek.'))
    .toEqual({});
});
