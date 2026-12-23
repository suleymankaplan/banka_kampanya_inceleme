import { ReadableStream } from 'node:stream/web';
import { Response } from 'undici';
import { describe, expect, it, vi } from 'vitest';
import { readLimitedText } from './publicHttp';

describe('İndirme sınırı', () => {
  it('çok baytlı Türkçe karakterleri parçalar arasında korur', async () => {
    const bytes = new TextEncoder().encode('şİ');
    const stream = new ReadableStream({
      start(c) { c.enqueue(bytes.slice(0, 1)); c.enqueue(bytes.slice(1)); c.close(); },
    });
    await expect(readLimitedText(new Response(stream), 4)).resolves.toBe('şİ');
  });

  it('uzunluk başlığı olmasa da limit aşılır aşılmaz akışı iptal eder', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({
      pull(c) { c.enqueue(new Uint8Array(6)); }, cancel,
    });
    await expect(readLimitedText(new Response(stream), 10)).rejects.toThrow('limitini');
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

const http = vi.hoisted(() => ({
  lookup: vi.fn(), fetch: vi.fn(), destroy: vi.fn(), agent: vi.fn(),
}));
vi.mock('node:dns/promises', () => ({ lookup: http.lookup }));
vi.mock('undici', async importOriginal => ({
  ...await importOriginal<typeof import('undici')>(),
  fetch: http.fetch,
  Agent: class {
    constructor(options: unknown) { http.agent(options); }
    destroy = http.destroy;
  },
}));

import { fetchPublicText } from './publicHttp';

it('bağlantıda yalnızca doğrulanan IP adreslerini kullanır ve yönlendirmeyi tekrar doğrular', async () => {
  const publicAddress = { address: '1.1.1.1', family: 4 };
  http.lookup.mockResolvedValueOnce([publicAddress]).mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }]);
  http.fetch.mockResolvedValueOnce(new Response(null, {
    status: 302, headers: { location: 'https://other.example.org/page' },
  }));
  await expect(fetchPublicText('https://example.org', {
    timeoutMs: 1000, maxBytes: 1024, headers: {},
  })).rejects.toThrow('özel/yerel');
  const socketLookup = http.agent.mock.calls[0][0].connect.lookup;
  const callback = vi.fn();
  socketLookup('example.org', { all: true }, callback);
  expect(callback).toHaveBeenCalledWith(null, [publicAddress]);
  expect(http.fetch).toHaveBeenCalledTimes(1);
  expect(http.lookup).toHaveBeenCalledTimes(2);
  expect(http.destroy).toHaveBeenCalledOnce();
});
