import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserFontSource, recacheWhenControlled, ttfCacheKey } from './loader';

describe('字型版本（#341）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('TTF 快取鍵：有建置時的字型版本就用它', async () => {
    expect(await ttfCacheKey(new Uint8Array([1, 2, 3]), 'abcd1234')).toBe('v-abcd1234');
  });

  it('TTF 快取鍵：沒有版本時用內容雜湊，大小相同但內容不同的字型不會共用快取', async () => {
    const a = await ttfCacheKey(new Uint8Array([1, 2, 3]));
    const b = await ttfCacheKey(new Uint8Array([1, 2, 4]));
    expect(a).not.toBe(b);
    expect(a).toMatch(/^sha-[0-9a-f]{16}$/);
  });

  it('下載字型時網址帶版本，換字型時 Service Worker 不會給舊檔', async () => {
    const fetchFn = vi.fn(async () => new Response(new Uint8Array([0])));
    vi.stubGlobal('fetch', fetchFn);
    const src = browserFontSource();
    expect(src.version).toMatch(/^[0-9a-f]{8}$/);
    await src.fetchFont();
    expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toMatch(new RegExp(`NotoSansTC-VF\\.woff2\\?v=${src.version}$`));
  });
});

describe('recacheWhenControlled（Issue #418）', () => {
  const fake = (controller: ServiceWorker | null) => {
    const listeners: (() => void)[] = [];
    type L = EventListenerOrEventListenerObject;
    return { controller, addEventListener: (_: string, fn: L) => void listeners.push(fn as () => void), fire: () => listeners.splice(0).forEach((f) => f()) };
  };
  it('還沒被 Service Worker 接管時，接管後再抓一次', () => {
    const sw = fake(null);
    const got: string[] = [];
    recacheWhenControlled('/fonts/a.woff2', sw, async (u) => void got.push(u));
    expect(got).toEqual([]);
    sw.fire();
    expect(got).toEqual(['/fonts/a.woff2']);
  });
  it('已接管就不多抓', () => {
    const sw = fake({} as ServiceWorker);
    const got: string[] = [];
    recacheWhenControlled('/fonts/a.woff2', sw, async (u) => void got.push(u));
    sw.fire();
    expect(got).toEqual([]);
  });
});
