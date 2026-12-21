// 以 node:vm 執行 public/sw.js，用假的 caches、fetch、clients 驗證安裝、換版與快取規則（#339、#340、#341）。
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const BASE = 'https://example.test/sfh/';
const SRC = readFileSync('public/sw.js', 'utf8');

type Handler = (e: unknown) => void;

class FakeCache {
  entries = new Map<string, Response>();
  private static key(req: string | Request, ignoreSearch = false) {
    const u = new URL(typeof req === 'string' ? req : req.url, BASE);
    if (ignoreSearch) u.search = '';
    return u.href;
  }
  async match(req: string | Request, opts?: { ignoreSearch?: boolean }) {
    if (opts?.ignoreSearch) {
      const want = FakeCache.key(req, true);
      for (const [k, v] of this.entries) if (FakeCache.key(k, true) === want) return v.clone();
      return undefined;
    }
    return this.entries.get(FakeCache.key(req))?.clone();
  }
  async put(req: string | Request, res: Response) {
    this.entries.set(FakeCache.key(req), res);
  }
  async addAll(reqs: Request[]) {
    const got: [string, Response][] = [];
    for (const r of reqs) {
      const res = await env.fetch(r);
      if (!res.ok) throw new TypeError(`addAll 失敗：${r.url}`);
      got.push([r.url, res]);
    }
    for (const [k, v] of got) this.entries.set(k, v);
  }
  async keys() {
    return [...this.entries.keys()].map((u) => new Request(u));
  }
}

class FakeCaches {
  stores = new Map<string, FakeCache>();
  async open(name: string) {
    let c = this.stores.get(name);
    if (!c) this.stores.set(name, (c = new FakeCache()));
    return c;
  }
  async keys() {
    return [...this.stores.keys()];
  }
  async delete(name: string) {
    return this.stores.delete(name);
  }
  async match(req: string | Request, opts?: { ignoreSearch?: boolean }) {
    for (const c of this.stores.values()) {
      const hit = await c.match(req, opts);
      if (hit) return hit;
    }
    return undefined;
  }
}

let env: ReturnType<typeof makeEnv>;

function makeEnv(opts: { build: string; assetId?: string; files: Record<string, number | string>; precache?: string[] | number; caches?: FakeCaches; windows?: string[] }) {
  const handlers = new Map<string, Handler>();
  const posted: unknown[] = [];
  const fetched: string[] = [];
  const caches = opts.caches ?? new FakeCaches();
  const fetchFn = async (req: string | Request) => {
    const url = typeof req === 'string' ? req : req.url;
    fetched.push(url);
    const path = url.slice(BASE.length).split('?')[0]!;
    if (path === 'precache.json') {
      if (typeof opts.precache === 'number') return new Response('x', { status: opts.precache });
      return new Response(JSON.stringify(opts.precache ?? Object.keys(opts.files)), { status: 200 });
    }
    const f = opts.files[path];
    if (f === undefined) return new Response('404', { status: 404 });
    if (typeof f === 'number') return new Response('err', { status: f });
    return new Response(f, { status: 200 });
  };
  const self = {
    location: { href: `${BASE}sw.js`, origin: 'https://example.test' },
    addEventListener: (t: string, h: Handler) => handlers.set(t, h),
    skipWaiting: async () => undefined,
    clients: {
      claim: async () => undefined,
      matchAll: async () => (opts.windows ?? [`${BASE}`]).map((url) => ({ url, postMessage: (m: unknown) => posted.push(m) })),
    },
  };
  const code = SRC.split('__BUILD_ID__').join(opts.build).split('__ASSET_ID__').join(opts.assetId ?? 'a1');
  runInNewContext(code, { self, caches, fetch: fetchFn, Request, Response, URL, JSON, Date, Promise, Number, console });
  const e = { handlers, posted, fetched, caches, fetch: fetchFn };
  env = e;
  return e;
}

async function fire(e: ReturnType<typeof makeEnv>, type: string, extra: Record<string, unknown> = {}) {
  let waited: Promise<unknown> = Promise.resolve();
  let responded: Promise<Response> | undefined;
  e.handlers.get(type)!({
    waitUntil: (p: Promise<unknown>) => (waited = p),
    respondWith: (p: Promise<Response>) => (responded = p),
    ...extra,
  });
  await waited;
  return responded;
}

const getReq = (path: string, mode = 'no-cors') => ({ url: `${BASE}${path}`, method: 'GET', mode });

describe('sw.js 安裝（#340）', () => {
  it('precache.json 抓不到（500）時安裝失敗，不留半套快取', async () => {
    const e = makeEnv({ build: 'b1', files: { 'index.html': 'home' }, precache: 500 });
    await expect(fire(e, 'install')).rejects.toThrow();
    expect(await e.caches.keys()).toEqual([]);
    expect(e.posted).toEqual([]);
  });

  it('有一個檔案抓不到時安裝失敗', async () => {
    const e = makeEnv({ build: 'b1', files: { 'index.html': 'home', 'assets/a.js': 503 } });
    await expect(fire(e, 'install')).rejects.toThrow();
    expect(await e.caches.keys()).toEqual([]);
  });

  it('全部快取好才通知頁面「已可離線使用」', async () => {
    const e = makeEnv({ build: 'b1', files: { 'index.html': 'home', 'assets/a.js': 'a' } });
    await fire(e, 'install');
    expect(e.posted).toEqual([{ type: 'PRECACHED', build: 'b1' }]);
    const c = await e.caches.open('sfh-app-b1');
    expect(await (await c.match(`${BASE}assets/a.js`))!.text()).toBe('a');
  });
});

describe('sw.js 換版（#339、#341）', () => {
  async function installAndActivate(build: string, files: Record<string, string>, caches: FakeCaches, assetId = 'a1') {
    const e = makeEnv({ build, files, caches, assetId });
    await fire(e, 'install');
    await fire(e, 'activate');
    return e;
  }

  it('啟用新版時保留前一版的程式快取，更舊的刪掉；舊版字型快取刪掉', async () => {
    const caches = new FakeCaches();
    await installAndActivate('v1', { 'index.html': '1', 'assets/old1.js': 'o1' }, caches);
    await new Promise((r) => setTimeout(r, 2));
    await installAndActivate('v2', { 'index.html': '2', 'assets/old2.js': 'o2' }, caches);
    await (await caches.open('sfh-assets-a1')).put(`${BASE}fonts/x.woff2?v=1`, new Response('f'));
    await new Promise((r) => setTimeout(r, 2));
    await installAndActivate('v3', { 'index.html': '3', 'assets/new.js': 'n' }, caches, 'a2');
    const names = await caches.keys();
    expect(names).toContain('sfh-app-v3');
    expect(names).toContain('sfh-app-v2');
    expect(names).not.toContain('sfh-app-v1');
    expect(names).not.toContain('sfh-assets-a1');
  });

  it('舊分頁要的舊檔：新快取沒有時從前一版快取取得，不連網', async () => {
    const caches = new FakeCaches();
    await installAndActivate('v1', { 'index.html': '1', 'assets/OutputView-old.js': 'old' }, caches);
    const e = await installAndActivate('v2', { 'index.html': '2', 'assets/OutputView-new.js': 'new' }, caches);
    e.fetched.length = 0;
    const res = await fire(e, 'fetch', { request: getReq('assets/OutputView-old.js') });
    expect(await res!.text()).toBe('old');
    expect(e.fetched).toEqual([]);
  });

  it('沒預先快取的 assets（輸出用的大型區塊）第一次連網後存進這一版的快取', async () => {
    const caches = new FakeCaches();
    const e = makeEnv({ build: 'v1', files: { 'index.html': '1', 'assets/pdf-lib.js': 'big' }, precache: ['index.html'], caches });
    await fire(e, 'install');
    await fire(e, 'activate');
    expect(await (await caches.open('sfh-app-v1')).match(`${BASE}assets/pdf-lib.js`)).toBeUndefined();
    await fire(e, 'fetch', { request: getReq('assets/pdf-lib.js') });
    expect(await (await (await caches.open('sfh-app-v1')).match(`${BASE}assets/pdf-lib.js`))!.text()).toBe('big');
  });

  it('字型快取依網址（含 ?v=）區分，字型換版不會拿到舊檔', async () => {
    const caches = new FakeCaches();
    const e = makeEnv({ build: 'v1', files: { 'index.html': '1', 'fonts/NotoSansTC-VF.woff2': 'new-font' }, precache: ['index.html'], caches });
    await (await caches.open('sfh-assets-a1')).put(`${BASE}fonts/NotoSansTC-VF.woff2?v=old`, new Response('old-font'));
    const res = await fire(e, 'fetch', { request: getReq('fonts/NotoSansTC-VF.woff2?v=new') });
    expect(await res!.text()).toBe('new-font');
  });

  it('頁面問開著幾個視窗時回報（只算這個網站底下的）', async () => {
    const e = makeEnv({ build: 'v1', files: {}, windows: [`${BASE}`, `${BASE}#x`, 'https://example.test/other-app/'] });
    const got: unknown[] = [];
    await fire(e, 'message', { data: { type: 'COUNT_WINDOWS' }, ports: [{ postMessage: (m: unknown) => got.push(m) }] });
    expect(got).toEqual([{ windows: 2 }]);
  });
});
