import type {
  AnalyzeRequest,
  AnalyzeResponse,
  BankId,
  BanksResponse,
  Campaign,
  CampaignQueryParams,
  CampaignsResponse,
  OverviewStats,
  SyncAllResult,
  SyncBankResult,
} from '../../shared/types';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(
      'Sunucuya bağlanılamadı. API servisinin çalıştığından emin olun.',
      0,
    );
  }

  let data: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    const text = await response.text().catch(() => '');
    data = text ? { error: text } : null;
  }

  if (!response.ok) {
    const serverMessage =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `İstek başarısız oldu (HTTP ${response.status}).`;
    throw new ApiError(serverMessage, response.status);
  }

  return data as T;
}

export async function fetchCampaigns(
  params: CampaignQueryParams = {},
  signal?: AbortSignal,
): Promise<CampaignsResponse> {
  const qs = new URLSearchParams();

  if (params.bank && params.bank !== 'all') {
    qs.set('bank', params.bank);
  }
  if (params.category && params.category !== 'all') {
    qs.set('category', params.category);
  }
  if (params.riskLevel && params.riskLevel !== 'all') {
    qs.set('riskLevel', params.riskLevel);
  }
  if (params.restriction && params.restriction !== 'all') {
    qs.set('restriction', params.restriction);
  }
  if (params.clawbackOnly) {
    qs.set('clawbackOnly', 'true');
  }
  if (params.noCommitment) {
    qs.set('noCommitment', 'true');
  }
  if (params.q && params.q.trim().length > 0) {
    qs.set('q', params.q.trim());
  }
  if (params.sort) {
    qs.set('sort', params.sort);
  }

  const queryString = qs.toString();
  const url = queryString ? `/api/campaigns?${queryString}` : '/api/campaigns';
  return requestJson<CampaignsResponse>(url, { signal });
}

export async function fetchCampaignById(
  id: string,
  signal?: AbortSignal,
): Promise<Campaign> {
  return requestJson<Campaign>(`/api/campaigns/${encodeURIComponent(id)}`, {
    signal,
  });
}

export async function fetchBanks(signal?: AbortSignal): Promise<BanksResponse> {
  return requestJson<BanksResponse>('/api/banks', { signal });
}

export async function fetchStats(signal?: AbortSignal): Promise<OverviewStats> {
  return requestJson<OverviewStats>('/api/stats', { signal });
}

export async function analyzeCampaign(
  payload: AnalyzeRequest,
): Promise<AnalyzeResponse> {
  return requestJson<AnalyzeResponse>('/api/analyze', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function syncAllBanks(): Promise<SyncAllResult> {
  return requestJson<SyncAllResult>('/api/sync', {
    method: 'POST',
  });
}

export async function syncSingleBank(bankId: BankId): Promise<SyncBankResult> {
  return requestJson<SyncBankResult>(`/api/sync/${encodeURIComponent(bankId)}`, {
    method: 'POST',
  });
}
