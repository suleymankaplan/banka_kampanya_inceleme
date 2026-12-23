import { describe, expect, it } from 'vitest';
import { analyzeCampaignText } from './restrictionExtractor';

describe('Koşullar ve kazançlar', () => {
  it.each([
    'Puan Yükleme ve Geri Alım Tarihleri',
    'Kazanılan bonuslar hiçbir koşulda geri alınmaz.',
    'Talimat iptal edilse bile kazanılan bonus geri alınmayacaktır.',
    "Kullanılmayan Chippin’de geçerli Worldpuan’lar 8 Şubat 2027 tarihinde geri alınacaktır.",
  ])('geri alım için olumlu bir hüküm gerekir: %s', (text) => {
    expect(analyzeCampaignText(text).hasClawbackRisk).toBe(false);
  });

  it('ayrı iade ve taahhüt hükümlerini ayırır', () => {
    const refund = 'Ürün iadesi halinde bonuslar geri alınır. Yeterli puan yoksa ekstreye borç yansıtılır.';
    expect(analyzeCampaignText(refund).restrictions[0].id).toBe('clawback-refund');
    expect(analyzeCampaignText(refund + ' Talimat iptal edilirse bonus geri alınır.')
      .restrictions[0].id).toBe('clawback-severe');
  });

  it('ödül tavanını minimum harcamaya bölmez', () => {
    expect(analyzeCampaignText('1.000 TL ve üzeri alışverişe %10 indirim, en fazla 500 TL indirim verilir.'))
      .toMatchObject({ minSpendTL: 1000, rewardAmountTL: 500, discountPct: 10, effectiveReturnPct: 10 });
    expect(analyzeCampaignText('1.000 TL ve üzeri alışverişe %10 indirim, en fazla 50 TL indirim verilir.')
      .effectiveReturnPct).toBe(5);
  });

  it('ödül kazandırmayan işlem sayısını eşik saymaz', () => {
    const r = analyzeCampaignText('3 farklı günde 1.000 TL ve üzeri alışverişe 150 TL Worldpuan. Sadece 1 kez ya da 2 kez 1.000 TL ve üzeri alışveriş yapanlar puan kazanamaz.');
    expect(r).toMatchObject({ minSpendTL: 3000, perTransactionTL: 1000, transactionCount: 3, effectiveReturnPct: 5 });
    expect(r.checklist.join(' ')).toContain('3 işlem');
    expect(r.checklist.join(' ')).not.toContain('Tek seferde 3.000');
  });

  it('taahhüt süresini bilinmeyen başlangıçtan tahmin etmez', () => {
    const r = analyzeCampaignText('1 Haziran 2027 dahil talimatın tanımlı olması gerekmektedir.');
    expect(r.commitmentMonths).toBeNull();
    expect(r.restrictions.some((x) => x.category === 'commitment')).toBe(true);
  });
});

it('birden fazla kampanyanın toplam ödülünü tek bir eşikle karşılaştırmaz', () => {
  const r = analyzeCampaignText('3 kampanyaya katılım gerekir. Toplam 10.000 TL bonus kazanabilirsiniz. Tek seferde 2.500 TL harcamaya 100 TL bonus.');
  expect(r.minSpendTL).toBeNull();
  expect(r.effectiveReturnPct).toBeNull();
});

it('tavana ulaşmak için gereken işlem sayısını hesaplar', () => {
  const r = analyzeCampaignText('Seyahatte 25.000 TL ve üzeri harcamaya 500 TL, toplam 1.000 TL indirim kazanabilirsiniz.');
  expect(r).toMatchObject({ perTransactionTL: 25000, transactionCount: 2, minSpendTL: 50000, effectiveReturnPct: 2 });
});

it('bireysel tutara ticari kartların ek ödülünü katmaz', () => {
  const text = 'Bireysel kartlara toplam 450 TL Opet Puan.\nEsnaf ve KOBİ’ler toplam 500 TL Opet Puan kazanır.';
  expect(analyzeCampaignText(text).rewardAmountTL).toBe(450);
});

it('kart başvurusu ödülünün oranını taksit eşiğinden hesaplamaz', () => {
  const title = '2.000 TL chip-para ve 6 taksit';
  const text = title + '. Alışverişe en fazla 250 TL chip-para, ilk başvuruya 1.750 TL chip-para. 1.000 TL ve üzeri alışverişlerde peşin fiyatına 3 taksit.';
  expect(analyzeCampaignText(text, { title })).toMatchObject({
    rewardAmountTL: 2000, minSpendTL: null, effectiveReturnPct: null,
  });
});

it('mil puanın TL karşılığını kullanır', () => {
  const text = 'Toplam 75.000 TL harcamanıza 15.000 TL’ye varan uçak bileti değerinde 750.000 Mil Puan kazanabilirsiniz.';
  expect(analyzeCampaignText(text)).toMatchObject({ rewardAmountTL: 15000, effectiveReturnPct: 20 });
});
