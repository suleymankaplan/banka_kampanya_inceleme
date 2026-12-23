# KampanyaRadarı — Banka Kampanyaları & Gizli Kısıtlılık Dedektörü

Türkiye'nin 10 büyük bankasının kampanyalarını resmi portallarından canlı olarak çeken, uzun kampanya metinlerindeki gizli kısıtlılıkları ("ince yazıları") otomatik analiz edip anlaşılır biçimde özetleyen web uygulaması.

## Özellikler

- **10 Büyük Bankadan Canlı Veri Çekme**: Garanti BBVA, Yapı Kredi, Türkiye İş Bankası, Akbank, QNB, Ziraat Bankası, VakıfBank, Halkbank, DenizBank ve TEB kampanya portallarından doğrudan canlı HTML/JSON tarama ve anlık yenileme.
- **Türkçe İnce Yazı & Kısıtlılık Analiz Motoru**: 10 farklı kısıtlılık kategorisini (ödül geri alım / *clawback*, 6–12 ay açık kalma taahhüdü, puan son kullanma süresi, ön katılım zorunluluğu, harcama eşiği ve aynı gün tek işlem kuralı, hariç tutulan sektör/kartlar, yeni müşteri şartı, gizli işlem/nakit avans faizi, kanal/POS kısıtı ve kota sınırı) otomatik çıkarır ve `0–100` risk skoru hesaplar.
- **Kampanya Röntgeni**: Kırmızı geri alma/taahhüt uyarı bandı, temel finansal metrikler (efektif kazanç %, taahhüt süresi, puan ömrü), ince yazıdan kanıt alıntıları, katılım öncesi interaktif kontrol listesi ve riskli ifadeleri renklendirilmiş orijinal kampanya metni.
- **İnce Yazı Dedektörü**: Herhangi bir banka kampanyasının metnini yapıştırarak veya resmi kampanya URL'sini vererek (SSRF korumalı canlı çekim ile) anında kısıtlılık analizi yapma.
- **Yan Yana Karşılaştırma**: En fazla 3 kampanyayı ödül, efektif iade, geri alma riski, taahhüt süresi ve kısıtlılıklar bazında kıyaslama.

## Teknoloji Yığını

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons
- **Backend & Kazıyıcılar**: Node.js, Express 5, Cheerio, `tsx`
- **Test**: Vitest

## Kurulum ve Çalıştırma

```bash
# Bağımlılıkları kurun
npm install

# 10 bankadan güncel kampanyaları canlı çekip analiz edin (opsiyonel — hazır veri seti mevcuttur)
npm run scrape

# Geliştirme modu (API :3001 + Vite :5173)
npm run dev

# Üretim derlemesi ve tek portta çalıştırma (http://localhost:3001)
npm run build
npm start
```

## Diğer Komutlar

```bash
npm test         # Türkçe kısıtlılık analiz motoru birim testleri (Vitest)
npm run typecheck # TypeScript tip kontrolü
```

## API Uç Noktaları

| Yöntem | Uç Nokta | Açıklama |
|---|---|---|
| `GET` | `/api/health` | Sunucu sağlık kontrolü |
| `GET` | `/api/campaigns` | Filtreleme (`bank`, `category`, `riskLevel`, `clawbackOnly`, `noCommitment`, `q`, `sort`) ile kampanya listesi |
| `GET` | `/api/campaigns/:id` | Tekil kampanya detayı ve işaretleme aralıkları |
| `GET` | `/api/banks` | 10 bankanın canlı tarama durumu ve özet istatistikleri |
| `GET` | `/api/stats` | Genel risk, geri alma ve taahhüt özeti |
| `POST` | `/api/analyze` | Ham metin veya resmi URL üzerinden anlık kısıtlılık analizi |
| `POST` | `/api/sync` | Tüm 10 bankayı canlı yeniden tarar |
| `POST` | `/api/sync/:bankId` | Seçilen tek bankayı canlı yeniden tarar |
