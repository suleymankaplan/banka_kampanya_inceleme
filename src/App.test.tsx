// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { formatCommitmentLabel, formatSpend } from './lib/format';

let root: Root;
let filtered: number;
const snapshot = { campaigns: [], total: 0, filtered: 0, updatedAt: '2026-12-22T11:47:11Z' };

beforeEach(async () => {
  filtered = 0;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('clawbackOnly=true') && ++filtered === 1) {
      return Response.json({ error: 'Filtre hatası' }, { status: 503 });
    }
    if (url === '/api/banks') return Response.json({ banks: [], updatedAt: snapshot.updatedAt });
    if (url === '/api/stats') return Response.json({ totalCampaigns: 0 });
    if (url === '/api/sync') return Response.json({ results: [{ error: 'timeout', liveCount: 0 }] });
    return Response.json(snapshot);
  }));
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(<App />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function click(label: string) {
  const button = [...document.querySelectorAll('button')].find(b => b.textContent?.includes(label));
  expect(button, label).toBeDefined();
  await act(async () => button!.click());
}

it('güncelleme zamanı değişmeden aynı filtreyi tekrar dener', async () => {
  await click('Geri Alma (Clawback) Riskli');
  expect(document.body.textContent).toContain('Filtre hatası');
  await click('Tekrar Dene');
  expect(filtered).toBe(2);
  expect(document.body.textContent).not.toContain('Filtre hatası');
});

it('bütün bankalar başarısız olunca başarı bildirimi göstermez', async () => {
  await click('Banka Kaynakları');
  await click('Tüm Bankaları Şimdi Tara');
  expect(document.body.textContent).toContain('Canlı tarama başarısız');
  expect(document.body.textContent).not.toContain('Tüm bankalar güncellendi');
});

it('süresi belirsiz taahhüdü ve toplam harcamayı gösterir', () => {
  const label = formatCommitmentLabel({ commitmentMonths: null, restrictions: [
    { id: 'term', category: 'commitment', title: '', detail: '', severity: 'high' },
  ] });
  expect(label).toContain('süre belirsiz');
  expect(formatSpend({ minSpendTL: 3000, perTransactionTL: 1000, transactionCount: 3,
    rewardAmountTL: 150, effectiveReturnPct: 5, discountPct: null })).toBe('3.000 TL (3 × 1.000 TL)');
});
