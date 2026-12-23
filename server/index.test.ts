import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { app } from './index';
import * as scraper from './scrapers/index';
import { buildCampaign } from './scrapers/base';
import { createEmptyDatabase, writeCampaignDatabase } from './store';

const dir = mkdtempSync(join(tmpdir(), 'radar-api-'));
let server: ReturnType<typeof app.listen>;
let origin: string;
beforeAll(async () => {
  vi.stubEnv('CAMPAIGNS_DB_PATH', join(dir, 'data.json'));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('API test portu açılamadı.');
  origin = 'http://127.0.0.1:' + address.port;
});

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const post = (path: string, body = {}) => fetch(origin + '/api/' + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

it('geçersiz ve çok uzun analiz girişlerini reddeder', async () => {
  expect((await post('analyze', { text: 'a'.repeat(60_001) })).status).toBe(413);
  expect((await post('analyze', { text: 'Kampanya analizi', title: 2 })).status).toBe(400);
  const r = await post('analyze', { text: 'Kazanılan bonuslar geri alınmaz.' });
  expect(await r.json()).toMatchObject({ hasClawbackRisk: false });
});

it('aynı bankayı kilitler, kayıt sonrası kilidi bırakır ve filtreleri uygular', async () => {
  writeCampaignDatabase(createEmptyDatabase());
  const now = new Date().toISOString();
  const campaign = buildCampaign({ id: 'test', bankId: 'teb', title: 'Market alışverişi',
    rawTermsText: 'Kredi kartının açık kalma şartı vardır.', officialUrl: 'https://example.org/market',
    sourceType: 'live_scraped' });
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const sync = vi.spyOn(scraper, 'syncSingleBank').mockImplementation(async () => {
    await wait;
    return { bankId: 'teb', syncStatus: 'live_scraped', campaigns: [campaign],
      liveCount: 1, totalCount: 1, snapshotCount: 0, lastAttemptedAt: now, lastSyncedAt: now, durationMs: 1 };
  });
  const first = post('sync/teb');
  try {
    await vi.waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
    expect((await post('sync/teb')).status).toBe(409);
    expect((await post('sync')).status).toBe(409);
  } finally {
    release();
  }
  expect((await first).ok).toBe(true);
  expect((await post('sync/teb')).ok).toBe(true);
  const list = await fetch(origin + '/api/campaigns?bank=teb&q=market');
  expect(await list.json()).toMatchObject({ filtered: 1 });
  const free = await fetch(origin + '/api/campaigns?noCommitment=true');
  expect(await free.json()).toMatchObject({ filtered: 0 });
});

it('art arda tarama isteklerini sınırlar', async () => {
  const results = await Promise.all(Array.from({ length: 13 }, () => post('sync/invalid')));
  expect(results.some(r => r.status === 429 && r.headers.has('retry-after'))).toBe(true);
});
