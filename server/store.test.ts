import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCampaign, runBankSync } from './scrapers/base';
import {
  createEmptyDatabase, getApiDatabase, mergeAllBanksSyncResult, mergeSingleBankSyncResult,
  persistedSyncReport, writeCampaignDatabase,
} from './store';

const day = '2026-12-23T10:00:00.000Z';
const checked = '2026-12-22T10:00:00.000Z';
let dir: string;
let path: string;
const campaign = buildCampaign({
  title: 'Dünkü canlı kayıt', id: 'previous', bankId: 'akbank', sourceType: 'live_scraped',
  rawTermsText: 'Kampanya kapsamında 250 TL indirim.', endDate: '2026-12-23',
  officialUrl: 'https://example.org/previous',
}, checked);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(day);
  dir = mkdtempSync(join(tmpdir(), 'radar-test-'));
  path = join(dir, 'db.json');
  vi.stubEnv('CAMPAIGNS_DB_PATH', path);
  const db = createEmptyDatabase();
  db.banks.akbank = { syncStatus: 'live_scraped', lastSyncedAt: checked, liveCount: 1 };
  db.updatedAt = checked;
  db.campaigns = [campaign];
  writeCampaignDatabase(db);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

describe('Kalıcı veri ve önbellek', () => {
  it('tek ve toplu tarama hatasında son başarıyı korur', async () => {
    const failure = await runBankSync('akbank', async () => { throw new Error('test'); });
    expect(failure.campaigns.length).toBeGreaterThan(0);
    const first = mergeSingleBankSyncResult(failure);
    const second = mergeAllBanksSyncResult({
      results: [failure], startedAt: day, completedAt: day, durationMs: 1,
      totalLiveCount: 0, totalCampaigns: failure.totalCount,
    });
    for (const db of [first, second]) {
      expect(db.campaigns).toEqual([campaign]);
      expect(db.updatedAt).toBe(checked);
      const report = persistedSyncReport(failure, db);
      expect(report.campaigns).toEqual([campaign]);
      expect(report).toMatchObject({
        totalCount: 1, liveCount: 0, lastSyncedAt: checked,
      });
      expect(db.banks.akbank).toMatchObject({
        lastSyncedAt: checked, lastAttemptedAt: day, syncStatus: 'error', liveCount: 0,
      });
    }
  });

  it('kısmi sonuçta eski detayları korur ve önbelleği yeniler', async () => {
    const before = await getApiDatabase();
    expect(await getApiDatabase()).toBe(before);
    const result = await runBankSync('akbank', async () => ({
      partialFailures: 1,
      drafts: [{ ...campaign, id: 'new', officialUrl: 'https://example.org/new',
        rawTermsText: 'Kampanya kapsamında alışverişe 200 TL indirim. '.repeat(4) }],
    }));
    mergeSingleBankSyncResult(result);
    const after = await getApiDatabase();
    expect(after).not.toBe(before);
    expect(after.banks.akbank.syncStatus).toBe('partial');
    expect(after.campaigns.map(c => c.id)).toEqual(expect.arrayContaining(['previous', 'new']));
    vi.setSystemTime('2026-12-23T21:00:00Z');
    expect((await getApiDatabase()).campaigns.some(c => c.id === 'previous')).toBe(false);
  });

  it('okunamayan dosyanın üzerine yazmaz', async () => {
    const result = await runBankSync('akbank', async () => ({ drafts: [] }));
    writeFileSync(path, '{');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => mergeSingleBankSyncResult(result)).toThrow('korundu');
      expect(readFileSync(path, 'utf8')).toBe('{');
    } finally { log.mockRestore(); }
  });
});
