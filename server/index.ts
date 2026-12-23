import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { isBankId } from '../shared/banks';
import type {
  AnalyzeRequest,
  BankId,
  BankScraperModule,
  BanksResponse,
  CampaignCategory,
  CampaignQueryParams,
  CampaignSortOption,
  RestrictionCategory,
  RiskLevel,
} from '../shared/types';
import { analyzeCampaignInput } from './analyzer/restrictionExtractor';
import {
  getBanksInfo,
  getCampaignById,
  getOverviewStats,
  mergeAllBanksSyncResult,
  mergeSingleBankSyncResult,
  queryCampaigns,
  readCampaignDatabase,
} from './store';

export const app = express();

app.use(cors());
app.use(express.json({ limit: '2mb' }));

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

async function loadScraperModule(): Promise<BankScraperModule> {
  // Dynamic import so server boots even before scraper-dev delivers server/scrapers/index.ts
  const scraperModulePath = './scrapers/index.js';
  try {
    const mod = (await import(/* @vite-ignore */ scraperModulePath)) as Partial<BankScraperModule>;
    if (typeof mod.syncAllBanks !== 'function' || typeof mod.syncSingleBank !== 'function') {
      throw new Error(
        'Scraper modülü beklenen syncAllBanks ve syncSingleBank fonksiyonlarını dışa aktarmıyor.',
      );
    }
    return mod as BankScraperModule;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const error = new Error(`Canlı tarama (scraper) modülü yüklenemedi: ${message}`);
    (error as Error & { statusCode?: number }).statusCode = 503;
    throw error;
  }
}

// ---------------------------------------------------------------------------
// API Routes
// ---------------------------------------------------------------------------

app.get('/api/health', (_req: Request, res: Response) => {
  const db = readCampaignDatabase();
  res.json({
    status: 'ok',
    service: 'kampanya-radari',
    timestamp: new Date().toISOString(),
    campaignCount: db.campaigns.length,
    updatedAt: db.updatedAt || null,
  });
});

app.get('/api/campaigns', (req: Request, res: Response) => {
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

  const result = queryCampaigns(params);
  res.json(result);
});

app.get('/api/campaigns/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const campaign = getCampaignById(id);
  if (!campaign) {
    res.status(404).json({ error: 'Kampanya bulunamadı.' });
    return;
  }
  res.json(campaign);
});

app.get('/api/banks', (_req: Request, res: Response) => {
  const db = readCampaignDatabase();
  const payload: BanksResponse = {
    updatedAt: db.updatedAt || null,
    banks: getBanksInfo(db),
  };
  res.json(payload);
});

app.get('/api/stats', (_req: Request, res: Response) => {
  res.json(getOverviewStats());
});

app.post('/api/analyze', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as AnalyzeRequest;

  if (!body || (typeof body.text !== 'string' && typeof body.url !== 'string')) {
    res.status(400).json({
      error: 'Lütfen analiz edilecek kampanya metnini (`text`) veya geçerli bir URL (`url`) gönderin.',
    });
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
  try {
    const scraper = await loadScraperModule();
    const result = await scraper.syncAllBanks();
    if (result && Array.isArray(result.results) && result.results.length > 0) {
      mergeAllBanksSyncResult(result);
    }
    res.json(result);
  } catch (err) {
    const statusCode =
      (err as Error & { statusCode?: number })?.statusCode ?? 500;
    const message =
      err instanceof Error ? err.message : 'Banka taraması sırasında beklenmeyen bir hata oluştu.';
    res.status(statusCode).json({ error: message });
  }
});

app.post('/api/sync/:bankId', async (req: Request, res: Response) => {
  const bankId = String(req.params.bankId ?? '');
  if (!isBankId(bankId)) {
    res.status(400).json({ error: `Geçersiz banka kimliği: ${bankId}` });
    return;
  }

  try {
    const scraper = await loadScraperModule();
    const result = await scraper.syncSingleBank(bankId);
    if (result && Array.isArray(result.campaigns)) {
      mergeSingleBankSyncResult(result);
    }
    res.json(result);
  } catch (err) {
    const statusCode =
      (err as Error & { statusCode?: number })?.statusCode ?? 500;
    const message =
      err instanceof Error ? err.message : 'Banka taraması sırasında beklenmeyen bir hata oluştu.';
    res.status(statusCode).json({ error: message });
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
