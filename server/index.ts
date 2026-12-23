import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { isBankId } from '../shared/banks';
import type {
  AnalyzeRequest,
  BankId,
  BanksResponse,
  CampaignCategory,
  CampaignQueryParams,
  CampaignSortOption,
  RestrictionCategory,
  RiskLevel,
} from '../shared/types';
import * as scraper from './scrapers/index';
import { analyzeCampaignInput } from './analyzer/restrictionExtractor';
import {
  getApiDatabase,
  getBanksInfo,
  getCampaignById,
  getOverviewStats,
  mergeAllBanksSyncResult,
  mergeSingleBankSyncResult,
  persistedSyncReport,
  queryCampaigns,
} from './store';

export const app = express();

app.use(cors());
// Fixed windows are per process and per client. A busy bank cannot be started
// again until both scraping and persistence have finished.
function rateLimit(limit: number) {
  const clients = new Map<string, number>();
  let resetAt = Date.now() + 60_000;
  return (req: Request, res: Response, next: NextFunction) => {
    if (Date.now() >= resetAt) {
      clients.clear();
      resetAt = Date.now() + 60_000;
    }
    const key = req.ip ?? 'unknown';
    const count = clients.get(key) ?? 0;
    if (count >= limit) {
      res.set('Retry-After', String(Math.ceil((resetAt - Date.now()) / 1000)));
      res.status(429).json({ error: 'İstek sınırına ulaşıldı. Biraz sonra tekrar deneyin.' });
      return;
    }
    clients.set(key, count + 1);
    next();
  };
}

app.use('/api/sync', rateLimit(12));
app.use('/api/analyze', rateLimit(30));
app.use(express.json({ limit: '256kb' }));

const syncing = new Set<BankId | 'all'>();
function beginSync(key: BankId | 'all', res: Response): boolean {
  if (syncing.has('all') || syncing.has(key) || (key === 'all' && syncing.size)) {
    res.status(409).json({ error: 'Bu banka için tarama zaten devam ediyor.' });
    return false;
  }
  syncing.add(key);
  return true;
}

function parseBooleanParam(value: unknown): boolean | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  return undefined;
}

function getStringParam(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0].trim() || undefined;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// API Routes
// ---------------------------------------------------------------------------

app.get('/api/health', async (_req: Request, res: Response) => {
  const db = await getApiDatabase();
  res.json({
    status: 'ok',
    service: 'kampanya-radari',
    timestamp: new Date().toISOString(),
    campaignCount: db.campaigns.length,
    updatedAt: db.updatedAt || null,
  });
});

app.get('/api/campaigns', async (req: Request, res: Response) => {
  const params: CampaignQueryParams = {
    bank: getStringParam(req.query.bank) as BankId | 'all' | undefined,
    category: getStringParam(req.query.category) as CampaignCategory | 'all' | undefined,
    riskLevel: getStringParam(req.query.riskLevel) as RiskLevel | 'all' | undefined,
    restriction: getStringParam(req.query.restriction) as
      | RestrictionCategory
      | 'all'
      | undefined,
    clawbackOnly: parseBooleanParam(req.query.clawbackOnly),
    noCommitment: parseBooleanParam(req.query.noCommitment),
    q: getStringParam(req.query.q),
    sort: getStringParam(req.query.sort) as CampaignSortOption | undefined,
  };

  const result = queryCampaigns(params, await getApiDatabase());
  res.json(result);
});

app.get('/api/campaigns/:id', async (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const campaign = getCampaignById(id, await getApiDatabase());
  if (!campaign) {
    res.status(404).json({ error: 'Kampanya bulunamadı.' });
    return;
  }
  res.json(campaign);
});

app.get('/api/banks', async (_req: Request, res: Response) => {
  const db = await getApiDatabase();
  const payload: BanksResponse = {
    updatedAt: db.updatedAt || null,
    banks: getBanksInfo(db),
  };
  res.json(payload);
});

app.get('/api/stats', async (_req: Request, res: Response) => {
  res.json(getOverviewStats(await getApiDatabase()));
});

app.post('/api/analyze', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as AnalyzeRequest;

  if (!body || (typeof body.text !== 'string' && typeof body.url !== 'string')) {
    res.status(400).json({
      error: 'Lütfen analiz edilecek kampanya metnini (`text`) veya geçerli bir URL (`url`) gönderin.',
    });
    return;
  }

  if ([body.title, body.text, body.url].some(v => v !== undefined && typeof v !== 'string')) {
    res.status(400).json({ error: 'Analiz alanları metin olmalıdır.' });
    return;
  }
  if ((body.text?.length ?? 0) > 60_000 || (body.url?.length ?? 0) > 4096 || (body.title?.length ?? 0) > 500) {
    res.status(413).json({ error: 'Analiz sınırı 60.000 karakter, URL sınırı 4.096 ve başlık sınırı 500 karakterdir.' });
    return;
  }
  try {
    const analyzed = await analyzeCampaignInput({
      text: body.text,
      url: body.url,
      title: body.title,
    });
    res.json(analyzed);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Kampanya metni analiz edilirken bir hata oluştu.';
    res.status(400).json({ error: message });
  }
});

app.post('/api/sync', async (_req: Request, res: Response) => {
  if (!beginSync('all', res)) return;
  try {
    const result = await scraper.syncAllBanks();
    const db = mergeAllBanksSyncResult(result);
    const results = result.results.map(r => persistedSyncReport(r, db));
    res.json({
      ...result, results,
      totalCampaigns: db.campaigns.length,
      totalLiveCount: results.reduce((sum, r) => sum + r.liveCount, 0),
    });
  } catch (err) {
    const statusCode =
      (err as Error & { statusCode?: number })?.statusCode ?? 500;
    const message =
      err instanceof Error ? err.message : 'Banka taraması sırasında beklenmeyen bir hata oluştu.';
    res.status(statusCode).json({ error: message });
  } finally {
    syncing.delete('all');
  }
});

app.post('/api/sync/:bankId', async (req: Request, res: Response) => {
  const bankId = String(req.params.bankId ?? '');
  if (!isBankId(bankId)) {
    res.status(400).json({ error: `Geçersiz banka kimliği: ${bankId}` });
    return;
  }

  if (!beginSync(bankId, res)) return;
  try {
    const result = await scraper.syncSingleBank(bankId);
    const db = mergeSingleBankSyncResult(result);
    res.json(persistedSyncReport(result, db));
  } catch (err) {
    const statusCode =
      (err as Error & { statusCode?: number })?.statusCode ?? 500;
    const message =
      err instanceof Error ? err.message : 'Banka taraması sırasında beklenmeyen bir hata oluştu.';
    res.status(statusCode).json({ error: message });
  } finally {
    syncing.delete(bankId);
  }
});

// Unknown API endpoints -> clean JSON 404
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API uç noktası bulunamadı.' });
});

// ---------------------------------------------------------------------------
// Production Static Frontend Serving (when dist/index.html exists)
// ---------------------------------------------------------------------------
const distDir = path.resolve(process.cwd(), 'dist');
const distIndexPath = path.join(distDir, 'index.html');

if (fs.existsSync(distIndexPath)) {
  app.use(express.static(distDir));
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(distIndexPath);
  });
}

// Global JSON error handler (e.g., malformed JSON body)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof Error && 'status' in err && err.status === 413) {
    res.status(413).json({ error: 'İstek boyutu sınırı aşıldı.' });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Geçersiz JSON istek gövdesi.' });
    return;
  }
  const message = err instanceof Error ? err.message : 'Sunucu hatası oluştu.';
  res.status(500).json({ error: message });
});

// Start HTTP server unless imported inside Vitest
const PORT = Number(process.env.PORT) || 3001;
if (process.env.VITEST !== 'true') {
  app.listen(PORT, () => {
    console.log(
      `[KampanyaRadarı API] http://localhost:${PORT} üzerinde çalışıyor${
        fs.existsSync(distIndexPath) ? ' (dist/ statik arayüz aktif)' : ''
      }`,
    );
  });
}
