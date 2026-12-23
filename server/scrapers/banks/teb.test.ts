import { afterEach, expect, it, vi } from 'vitest';
import { fetchPublicText } from '../../publicHttp';
import { scrapeTeb } from './teb';

vi.mock('../../publicHttp', () => ({ fetchPublicText: vi.fn() }));
afterEach(() => vi.useRealTimers());

it('TEB akışında yükleme tarihini katılım son günü olarak kullanmaz', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime('2026-12-20T10:00:00Z');
  const item = {
    title: 'Akaryakıt harcamalarına özel 500 TL indirim',
    startDate: '2026-11-16', endDate: '2027-02-17', weblink: '/test-500',
    content: '<p>Kampanya 16 Kasım-31 Aralık 2026 tarihleri arasında geçerlidir.</p>' +
      '<p>Kampanyadan kazanılan indirim 17 Şubat 2027 tarihinde müşterinin kredi kartına yansıyacaktır.</p>',
  };
  vi.mocked(fetchPublicText).mockResolvedValue({
    text: JSON.stringify({ d: JSON.stringify([item]) }),
    status: 200, contentType: 'application/json', finalUrl: 'https://www.teb.com.tr/',
  });
  const result = await scrapeTeb();
  expect(result.campaigns.find(c => c.officialUrl.endsWith('/test-500'))).toMatchObject({
    endDate: '2026-12-31', rewardLoadDate: '2027-02-17',
  });
  vi.setSystemTime('2027-01-01T12:00:00Z');
  expect((await scrapeTeb()).campaigns.some(c => c.officialUrl.endsWith('/test-500'))).toBe(false);
});
