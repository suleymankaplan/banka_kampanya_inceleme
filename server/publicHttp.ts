import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Agent, fetch, type Response } from 'undici';

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = isIP(ip);
  if (version === 4) {
    return isPrivateOrReservedIPv4(ip);
  }
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1
    if (ip.startsWith('::ffff:')) {
      const tail = ip.slice(7);
      if (isIP(tail) === 4) return isPrivateOrReservedIPv4(tail);
      const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (hexPair) {
        const hi = Number.parseInt(hexPair[1], 16);
        const lo = Number.parseInt(hexPair[2], 16);
        const mapped = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateOrReservedIPv4(mapped);
      }
      return true;
    }
    // Only accept native global unicast IPv6. Skip documentation and transition networks.
    return !/^[23][a-f0-9]{3}:/.test(ip) || /^(?:2001:(?:0*db8|0+|:)|2002:)/.test(ip);
  }
  return true;
}

/**
 * Validates that a URL is strictly public http/https and does not point to
 * localhost, loopback, link-local, RFC1918 private networks, or internal hosts.
 */
async function resolveTarget(urlString: string, signal = AbortSignal.timeout(10_000)) {
  let parsed: URL;
  try {
    parsed = new URL(urlString.trim());
  } catch {
    throw new Error('Geçersiz URL formatı. Lütfen http:// veya https:// ile başlayan geçerli bir adres girin.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Güvenlik kısıtı: Yalnızca http:// ve https:// protokollerine izin verilir.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Güvenlik kısıtı: Kullanıcı bilgisi içeren URL adresleri kabul edilmez.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new Error('Geçersiz alan adı.');
  }

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '0.0.0.0' ||
    hostname === '::1'
  ) {
    throw new Error('Güvenlik kısıtı: Yerel veya dahili ağ adreslerine (localhost/private IP) istek yapılamaz.');
  }

  // Reject numeric/octal/hex IP obfuscations like http://2130706433 or http://0x7f000001
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    throw new Error('Güvenlik kısıtı: Doğrudan sayısal IP adreslerine izin verilmez.');
  }

  if (isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Güvenlik kısıtı: Özel (private) veya yerel IP adreslerine istek yapılamaz.');
    }
    return { parsed, addresses: [{ address: hostname, family: isIP(hostname) }] };
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      lookup(hostname, { all: true }).then(resolve, reject)
        .finally(() => signal.removeEventListener('abort', abort));
    });
  } catch {
    signal.throwIfAborted();
    throw new Error(`Alan adı çözümlenemedi: ${hostname}`);
  }

  if (!resolved.length) {
    throw new Error(`Alan adı için IP kaydı bulunamadı: ${hostname}`);
  }

  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('Güvenlik kısıtı: Hedef alan adı özel/yerel bir IP adresine çözümlendi.');
    }
  }

  return { parsed, addresses: resolved };
}

export async function assertSafePublicUrl(url: string): Promise<URL> {
  return (await resolveTarget(url)).parsed;
}

export async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  const tooLarge = new Error('Sayfa boyutu indirme limitini aşıyor.');
  if (Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw tooLarge;
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw tooLarge;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

interface DownloadOptions {
  timeoutMs: number;
  maxBytes: number;
  method?: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  allowedTypes?: string[];
}

export async function fetchPublicText(url: string, options: DownloadOptions) {
  const signal = AbortSignal.timeout(options.timeoutMs);
  let current = url;
  let method = options.method ?? 'GET';
  for (let hop = 0; hop <= 5; hop++) {
    signal.throwIfAborted();
    const { parsed, addresses } = await resolveTarget(current, signal);
    signal.throwIfAborted();
    // Keep the original host for TLS and Host, restrict the socket to checked addresses.
    const dispatcher = new Agent({
      connect: {
        lookup(_host, opts, callback) {
          if (opts.all) callback(null, addresses);
          else callback(null, addresses[0].address, addresses[0].family);
        },
      },
    });
    try {
      const response = await fetch(parsed, {
        dispatcher, method, headers: options.headers,
        body: method === 'POST' ? options.body : undefined,
        redirect: 'manual', signal,
      });
      const location = response.headers.get('location');
      if (location && [301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        if ([301, 302, 303].includes(response.status)) method = 'GET';
        current = new URL(location, parsed).href;
        continue;
      }
      const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
      if (!response.ok || (options.allowedTypes && !options.allowedTypes.includes(contentType))) {
        await response.body?.cancel();
        throw new Error(response.ok ? 'Desteklenmeyen içerik türü.' : 'Sayfa yüklenemedi (HTTP ' + response.status + ').');
      }
      const text = await readLimitedText(response, options.maxBytes);
      return { text, status: response.status, finalUrl: parsed.href, contentType };
    } finally {
      await dispatcher.destroy();
    }
  }
  throw new Error('Yönlendirme sınırı aşıldı.');
}
