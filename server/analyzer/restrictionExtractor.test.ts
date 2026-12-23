import { describe, expect, it } from 'vitest';
import {
  analyzeCampaignText,
  assertSafePublicUrl,
  fetchAndExtractUrlText,
  isPrivateOrReservedIp,
} from './restrictionExtractor';

describe('restrictionExtractor — Turkish Bank Campaign Fine-Print Analyzer', () => {
  it('detects Garanti BBVA automatic bill payment 1-year commitment & clawback as critical', () => {
    const terms = `
Garanti BBVA Otomatik Fatura Ödeme Talimatı Kampanyası:
İlk kez verilecek 3 yeni otomatik fatura ödeme talimatına toplam 750 TL bonus hediye!
Kampanyaya katılmak için talimat vermeden önce BonusFlaş uygulamasından "Hemen Katıl" butonuna tıklanması zorunludur.
Verilen otomatik fatura ödeme talimatlarının en az 1 yıl boyunca açık kalması ve faturaların düzenli olarak ödenmesi gerekmektedir.
1 yıl içinde talimatın iptal edilmesi veya kapatılması halinde kazanılan bonuslar kredi kartına borç kaydedilir ve geri alınır.
Mevcut talimatların iptal edilip yeniden verilmesi kampanya kapsamında değildir.
    `.trim();

    const result = analyzeCampaignText(terms, {
      title: 'Garanti BBVA Otomatik Fatura Ödeme 750 TL Bonus',
    });

    expect(result.hasClawbackRisk).toBe(true);
    expect(result.commitmentMonths).toBe(12);
    expect(result.riskLevel).toBe('critical');
    expect(result.riskScore).toBeGreaterThanOrEqual(75);
    expect(result.rewardAmountTL).toBe(750);

    const categories = new Set(result.restrictions.map((r) => r.category));
    expect(categories.has('clawback')).toBe(true);
    expect(categories.has('commitment')).toBe(true);
    expect(categories.has('enrollment')).toBe(true);
    expect(categories.has('new_customer_only')).toBe(true);

    // Every restriction should include an exact quote from raw text
    for (const r of result.restrictions) {
      expect(r.evidenceQuote).toBeTruthy();
      expect(terms.includes(r.evidenceQuote!)).toBe(true);
    }

    // Highlight spans must be valid, sorted, non-overlapping, and character-accurate
    expect(result.highlightSpans.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < result.highlightSpans.length; i++) {
      const span = result.highlightSpans[i];
      expect(span.start).toBeGreaterThanOrEqual(0);
      expect(span.end).toBeGreaterThan(span.start);
      expect(span.end).toBeLessThanOrEqual(terms.length);
      if (i > 0) {
        expect(span.start).toBeGreaterThanOrEqual(result.highlightSpans[i - 1].end);
      }
    }

    expect(result.checklist.length).toBeGreaterThanOrEqual(3);
    expect(result.summary).toMatch(/12 ay|taahhüt|geri alım/i);
  });

  it('detects short bonus expiry without falsely flagging clawback', () => {
    const terms = `
Market alışverişlerinize 300 TL Worldpuan!
Kazanılan Worldpuan'lar 10 gün içinde kullanılmalıdır.
Kullanılmayan puanlar süre sonunda otomatik olarak geri alınır ve silinir.
    `.trim();

    const result = analyzeCampaignText(terms);

    expect(result.bonusExpiryDays).toBe(10);
    expect(result.hasClawbackRisk).toBe(false);
    expect(result.commitmentMonths).toBeNull();
    expect(result.restrictions.some((r) => r.category === 'expiry')).toBe(true);
    expect(result.restrictions.some((r) => r.category === 'clawback')).toBe(false);
    expect(result.rewardAmountTL).toBe(300);
  });

  it('computes bonusExpiryDays from Turkish date ranges inside terms', () => {
    const terms =
      'Kazanılan chip-paralar 5 Haziran 2026 tarihinde yüklenir ve 19 Haziran 2026 tarihine kadar kullanılabilir; kullanılmayan chip-paralar geri alınır.';
    const result = analyzeCampaignText(terms);

    expect(result.bonusExpiryDays).toBe(14);
    expect(result.restrictions.some((r) => r.category === 'expiry')).toBe(true);
    expect(result.hasClawbackRisk).toBe(false);
  });

  it('detects same-day single-transaction, spend threshold, POS channel, exclusions, and effective return %', () => {
    const terms = `
Akaryakıt kampanyasında farklı günlerde ve tek seferde her 1.500 TL alışverişe 150 TL, toplamda 600 TL Bankkart Lira kazan!
Aynı gün aynı işyerinden yapılan harcamaların yalnızca ilki kampanyaya dahil edilecektir.
Harcamadan önce Bankkart Mobil uygulamasından "Katıl" butonuna basılması gerekir.
Sadece Bankkart POS'undan geçen işlemler geçerlidir.
Ticari kartlar, ek kartlar ve puan kullanım işlemleri kampanyaya dahil değildir.
    `.trim();

    const result = analyzeCampaignText(terms);

    const categories = new Set(result.restrictions.map((r) => r.category));
    expect(categories.has('spend_threshold')).toBe(true);
    expect(categories.has('enrollment')).toBe(true);
    expect(categories.has('channel_limit')).toBe(true);
    expect(categories.has('exclusions')).toBe(true);

    expect(result.rewardAmountTL).toBe(600);
    expect(result.minSpendTL).toBe(6000);
    expect(result.effectiveReturnPct).toBe(10);
    expect(result.riskLevel === 'medium' || result.riskLevel === 'high').toBe(true);
  });

  it('detects fee/interest traps and quota caps, while ignoring negated fee marketing copy', () => {
    const trapTerms = `
Yeni müşterilere özel nakit kampanyası ilk 5.000 kişi ile sınırlıdır.
Kampanyadan yararlanmak için KMH ek hesap tanımlanması ve hayat sigortası yaptırılması zorunludur.
Yıllık kart ücreti ve KKDF/BSMV yansıtılır.
    `.trim();

    const trapResult = analyzeCampaignText(trapTerms);
    const categories = new Set(trapResult.restrictions.map((r) => r.category));
    expect(categories.has('new_customer_only')).toBe(true);
    expect(categories.has('fee_interest')).toBe(true);
    expect(categories.has('quota_cap')).toBe(true);
    expect(trapResult.riskScore).toBeGreaterThanOrEqual(40);

    const negatedTerms =
      'Aidatsız kart ile %0 faiz ve ücretsiz işlem fırsatı. Kart aidatı alınmaz.';
    const negatedResult = analyzeCampaignText(negatedTerms);
    expect(negatedResult.restrictions.some((r) => r.category === 'fee_interest')).toBe(false);
  });

  it('rates a clean, transparent campaign as low risk', () => {
    const terms = `
Tüm bireysel kredi kartlarınızla seçili online kitapçılarda yapacağınız harcamalarda %5 anında indirim kazanırsınız.
Katılım otomatik olarak gerçekleşir, ek başvuru veya puan son kullanım sınırı bulunmaz.
    `.trim();

    const result = analyzeCampaignText(terms);

    expect(result.riskLevel).toBe('low');
    expect(result.riskScore).toBeLessThan(20);
    expect(result.hasClawbackRisk).toBe(false);
    expect(result.commitmentMonths).toBeNull();
    expect(result.bonusExpiryDays).toBeNull();
    expect(result.effectiveReturnPct).toBe(5);
    expect(result.checklist.length).toBeGreaterThanOrEqual(1);
  });

  it('handles Turkish uppercase İ/I lowercasing accurately without shifting highlight offsets', () => {
    const terms =
      'İPTAL HALİNDE BONUSLAR GERİ ALINIR. TALİMATIN 1 YIL AÇIK KALMASI ŞARTTIR. HARCAMADAN ÖNCE KATILIM ZORUNLUDUR.';
    const result = analyzeCampaignText(terms);

    expect(result.hasClawbackRisk).toBe(true);
    expect(result.commitmentMonths).toBe(12);
    expect(result.riskLevel).toBe('critical');
    expect(result.restrictions.some((r) => r.category === 'enrollment')).toBe(true);

    // Verify spans align cleanly with exact UTF-16 positions of Turkish uppercase text
    for (const span of result.highlightSpans) {
      const sliced = terms.slice(span.start, span.end);
      expect(sliced.length).toBeGreaterThan(0);
      expect(span.end).toBeLessThanOrEqual(terms.length);
    }
    const clawbackSpan = result.highlightSpans.find((s) => s.category === 'clawback');
    expect(clawbackSpan).toBeDefined();
    expect(terms.slice(clawbackSpan!.start, clawbackSpan!.end)).toContain('GERİ ALINIR');
  });

  it('rejects SSRF attempts (localhost, loopback, RFC1918, link-local, IPv6, non-http)', async () => {
    const blockedUrls = [
      'http://localhost:3001/api/health',
      'http://127.0.0.1/admin',
      'http://10.0.0.5/internal',
      'http://192.168.1.1/router',
      'http://172.16.0.10/',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]:8080/',
      'http://0.0.0.0/',
      'http://2130706433/',
      'file:///etc/passwd',
      'ftp://example.com/file.txt',
      'http://user:pass@example.com/',
    ];

    for (const url of blockedUrls) {
      await expect(assertSafePublicUrl(url)).rejects.toThrow();
      await expect(fetchAndExtractUrlText(url)).rejects.toThrow();
    }

    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.1.2.3')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true);
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true);

    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('1.1.1.1')).toBe(false);
  });

  it('detects real live Turkish bank traps: 365-day lock-in, date-anchored 12m lock-in, işlem/nakit avans faizi, KKB score, 25-day ParaPuan', () => {
    const ziraatTerms =
      'İlk defa bireysel Bankkart kredi kartına başvuran müşteriler 5.000 TL Jest Lira kazanabilir. Kredi kartlarını en az 365 gün iptal etmemesi gerekmektedir; iptal halinde kazanılan Jest Liralar geri alınır, kumbarada yeterli puan yoksa ekstreye borç yansıtılır.';
    const ziraatRes = analyzeCampaignText(ziraatTerms);
    expect(ziraatRes.commitmentMonths).toBe(12);
    expect(ziraatRes.hasClawbackRisk).toBe(true);
    expect(ziraatRes.riskLevel).toBe('critical');
    expect(ziraatRes.rewardAmountTL).toBe(5000);

    const vakifTerms =
      'VakıfBank bireysel kredi kartları ile 1-31 Aralık 2026 arasında verilecek yeni otomatik fatura talimatına 600 TL Worldpuan verilir. Kampanyaya katılanların fatura talimatını 31 Aralık 2027\'ye kadar devam ettirmesi zorunludur; erken iptal halinde yüklenen Worldpuanlar geri alınır, puan yoksa ilgili karta borç yansıtılır.';
    const vakifRes = analyzeCampaignText(vakifTerms);
    expect(vakifRes.commitmentMonths).toBe(12);
    expect(vakifRes.hasClawbackRisk).toBe(true);
    expect(vakifRes.riskLevel).toBe('critical');

    const halkbankTerms =
      'Yüklenen ParafParaların geri alınmaması için fatura talimatı verildikten sonraki 6 ay boyunca talimatların ödenmesi zorunludur; aksi takdirde ödül geri alınır. Kredi kartından verilecek talimatlarda nakit avans faiz oranı üzerinden faiz işletilecektir.';
    const halkRes = analyzeCampaignText(halkbankTerms);
    expect(halkRes.commitmentMonths).toBe(6);
    expect(halkRes.hasClawbackRisk).toBe(true);
    expect(halkRes.riskLevel).toBe('critical');
    expect(halkRes.restrictions.some((r) => r.category === 'fee_interest')).toBe(true);

    const qnbAndDeniz =
      'Toplamda en fazla 1.500 TL değerinde 25 gün geçerli ParaPuan kazanabilirsiniz. KKB puanı 1850-1900 arasında olan müşterilere sunulur.';
    const qnbRes = analyzeCampaignText(qnbAndDeniz);
    expect(qnbRes.rewardAmountTL).toBe(1500);
    expect(qnbRes.bonusExpiryDays).toBe(25);
    expect(qnbRes.restrictions.some((r) => r.category === 'fee_interest')).toBe(true);
  });

  it('handles verbatim live-scraped HTML patterns (Garanti tanımlı olması, İş Bankası date-span, VakıfBank cross-sentence expiry)', () => {
    const garantiLive = `
Kampanya 1-31 Aralık 2026 tarihleri arasında geçerlidir.
NASIL KAZANIRIM?
Bonus bireysel kredi kartlarınız ile verilecek 6 yeni otomatik fatura talimatı için toplam 800 TL bonus kazanılacaktır.
Kampanya kapsamında yüklenen bonusun geri alınmaması için; 1 Haziran 2027 dahil kampanya süresinde tanımlanan fatura talimatı adedi kadar faturanın kredi kartınıza tanımlı olması ve en az 3 kere fatura tahsilatının karttan yapılmış olması gerekmektedir. Aksi takdirde yüklenen bonus 2 Haziran 2027 tarihinde geri alınacaktır.
    `.trim();
    const gRes = analyzeCampaignText(garantiLive);
    expect(gRes.hasClawbackRisk).toBe(true);
    expect(gRes.commitmentMonths).toBe(6);
    expect(gRes.riskLevel).toBe('critical');
    expect(gRes.restrictions.some((r) => r.category === 'commitment')).toBe(true);

    const isbankLive = `
Kampanya Detayları ve Koşulları:
01.12.2026-31.12.2026 tarihleri arasında 2 adet yeni fatura talimatına 750 TL MaxiPuan verilecektir.
Kampanya boyunca verilen talimatların 31.05.2027 tarihine kadar geçerli olması ve 01.12.2026 – 31.05.2027 tarihleri arasında en az 3 kez Bankamız aracılığıyla ödenmesi şartı aranacaktır. İptal halinde ödül geri alınır ve ekstrenize borç kaydedilir.
    `.trim();
    const iRes = analyzeCampaignText(isbankLive);
    expect(iRes.commitmentMonths).toBe(6);
    expect(iRes.hasClawbackRisk).toBe(true);
    expect(iRes.riskLevel).toBe('critical');

    const vakifLive = `
VakıfBank bireysel kredi kartları ile 1-31 Aralık 2026 tarihleri arasında vereceğiniz yeni otomatik fatura talimatına toplam 600 TL Worldpuan hediye edilecektir.
Kazanılan Worldpuanlar 7 Ocak 2027 tarihine kadar bireysel ve kullanıma açık olan kredi kartınıza yüklenecek olup, bir gün sonra kullanılabilir olacaktır. Worldpuan’ların son kullanım tarihi 7 Şubat 2027 olacaktır. Kullanılmayan Worldpuan’lar 8 Şubat 2027 tarihinde geri alınacaktır.
Kampanyaya katılan müşterilerimizin fatura ödeme talimatını 31 Aralık 2027 tarihine kadar devam ettirmesi gerekmektedir. Erken iptal halinde yüklenen Worldpuan'lar geri alınacaktır.
    `.trim();
    const vRes = analyzeCampaignText(vakifLive);
    expect(vRes.commitmentMonths).toBe(12);
    expect(vRes.bonusExpiryDays).toBe(31);
    expect(vRes.hasClawbackRisk).toBe(true);
    expect(vRes.riskLevel).toBe('critical');
  });

  it('accurately computes multi-step, first-tx-offset, ordinal, tiered, and total spend effectiveReturnPct', () => {
    // Halkbank giyim with sector words between "her" and "alışverişinize"
    const halkGiyim = analyzeCampaignText(
      'Kampanya kapsamında tek seferde yapacağınız 3.000 TL ve üzeri her giyim, optik ve saat alışverişinize 200 TL, toplamda 2.000 TL ParafPara verilecektir. Mobil/QR ile ödemelerinize ekstra 100 TL, toplamda 3.000 TL ParafPara kazanılabilecektir.',
    );
    expect(halkGiyim.rewardAmountTL).toBe(3000);
    expect(halkGiyim.minSpendTL).toBe(30000);
    expect(halkGiyim.effectiveReturnPct).toBe(10);

    // DenizBank market with "ilk alışverişinizden sonra" offset (+1 tx) and extra TROY bonus
    const denizMarket = analyzeCampaignText(
      'Tek seferde yapacağınız 2.000 TL ve üzeri ilk peşin market alışverişinizden sonra farklı günlerde yapacağınız 2.000 TL ve üzeri her peşin alışverişiniz için 125 TL, TROY logolu kartınıza ilave 25 TL, toplamda 1.500 TL MaxiPuan kazanın!',
    );
    expect(denizMarket.rewardAmountTL).toBe(1500);
    expect(denizMarket.minSpendTL).toBe(22000);
    expect(denizMarket.effectiveReturnPct).toBe(6.8);

    // Ziraat market with "alışverişiniz ile"
    const ziraatMarket = analyzeCampaignText(
      'Tek seferde yapacağınız 2.500 TL ve üzeri her alışverişiniz ile 100 TL, toplam 1.500 TL Jest Lira kazanabilirsiniz.',
    );
    expect(ziraatMarket.rewardAmountTL).toBe(1500);
    expect(ziraatMarket.minSpendTL).toBe(37500);
    expect(ziraatMarket.effectiveReturnPct).toBe(4);

    // QNB EV with "harcamanızda"
    const qnbEv = analyzeCampaignText(
      'Yurt içi elektrikli araç şarj istasyonlarında her 750 TL ve üzeri harcamanızda 50 TL değerinde, toplamda 500 TL\'ye varan ParaPuan hediye!',
    );
    expect(qnbEv.rewardAmountTL).toBe(500);
    expect(qnbEv.minSpendTL).toBe(7500);
    expect(qnbEv.effectiveReturnPct).toBe(6.7);

    // DenizBank Birikim Market with upper-bound "2.000 TL altındaki" and "15.000 TL ve üzeri toplam harcamanız"
    const denizBirikim = analyzeCampaignText(
      'Tek seferde 2.000 TL altındaki harcamalarla yapacağınız 15.000 TL ve üzeri toplam harcamanız için 750 TL MaxiPuan kazanın!',
    );
    expect(denizBirikim.rewardAmountTL).toBe(750);
    expect(denizBirikim.minSpendTL).toBe(15000);
    expect(denizBirikim.effectiveReturnPct).toBe(5);

    // Halkbank fuel with Turkish ordinal word "üçüncü"
    const halkFuel = analyzeCampaignText(
      'Farklı günlerde ve tek seferde yapılacak 1.750 TL ve üzeri üçüncü akaryakıt harcamasına 450 TL ParafPara verilecektir.',
    );
    expect(halkFuel.rewardAmountTL).toBe(450);
    expect(halkFuel.minSpendTL).toBe(5250);
    expect(halkFuel.effectiveReturnPct).toBe(8.6);

    // Ziraat Pegasus tiered spend-reward table (should pair 1.000 TL with 10.000 TL, not 4.000 TL)
    const ziraatPegasus = analyzeCampaignText(
      'Pegasus\'tan tek seferde yapacağınız 4.000 TL ve üzeri harcamanız ile 400 TL, 10.000 TL ve üzeri harcamanız ile 1.000 TL Jest Lira kazanabilirsiniz.',
    );
    expect(ziraatPegasus.rewardAmountTL).toBe(1000);
    expect(ziraatPegasus.minSpendTL).toBe(10000);
    expect(ziraatPegasus.effectiveReturnPct).toBe(10);

    // VakıfBank EV excludes "5.000 TL ve üzeri işlemler dahil değildir"
    const vakifEv = analyzeCampaignText(
      'Elektrikli şarj istasyonlarından yapacağınız harcamaların %20\'si değerinde ekstre indirimi sunulacaktır. Kampanyaya 5.000 TL ve üzeri işlemler dahil değildir.',
    );
    expect(vakifEv.minSpendTL).toBeNull();
  });
});
