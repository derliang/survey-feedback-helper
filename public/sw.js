// Service Worker：讓程式離線也能開（PWA），並快取輸出用的大型靜態檔。
// 只快取「程式本身」：建置時產生的檔案清單（precache.json，JS、CSS、首頁、圖示）與字型、wasm。
// 不快取、也不攔截任何問卷資料：問卷資料不經過網路（只在記憶體），也不蒐集任何資料。
// 版本：建置時把 BUILD 換成檔案清單的雜湊、ASSET_ID 換成字型與 wasm 的雜湊（vite.config.ts）；
// sw.js 內容一變，瀏覽器就會更新。
const BUILD = '__BUILD_ID__';
const ASSET_ID = '__ASSET_ID__';
const APP_PREFIX = 'sfh-app-';
const APP_CACHE = `${APP_PREFIX}${BUILD}`;
// 字型與 wasm 的快取名稱跟著它們的內容換（#341）；舊名稱的快取在 activate 時刪掉
const ASSET_CACHE = `sfh-assets-${ASSET_ID}`;
const FONT_OR_WASM = /\/fonts\/[^/]+\.woff2$|\.wasm$/;
const BASE = new URL('./', self.location.href).href;
// 每個程式快取裡放一筆中繼資料（版本與安裝時間），activate 時用來找出「前一版」
const META = `${BASE}__sfh-meta`;
// 換版後保留幾個舊版的程式快取：還開著的舊分頁要載入延遲載入檔時，才找得到（#339）
const KEEP_PREVIOUS = 1;

/** 這個網站（BASE 底下）開著的視窗。 */
async function windowClients() {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return all.filter((c) => c.url.startsWith(BASE));
}

self.addEventListener('install', (event) => {
  // 預先快取失敗時要讓安裝失敗（#340）：瀏覽器會保留舊版、下次再試；吞掉錯誤會讓新版帶著空快取啟用，離線就打不開。
  // 開發模式不註冊 Service Worker（main.tsx 只在正式建置註冊），所以這裡不必替開發模式留後路。
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch(`${BASE}precache.json`, { cache: 'reload' });
        if (!res.ok) throw new Error(`precache.json ${res.status}`);
        const files = await res.json();
        const cache = await caches.open(APP_CACHE);
        await cache.addAll(files.map((f) => new Request(`${BASE}${f}`, { cache: 'reload' })));
        const keys = await cache.keys();
        if (keys.length < files.length) throw new Error(`預先快取不完整：${keys.length}／${files.length}`);
        await cache.put(META, new Response(JSON.stringify({ build: BUILD, installedAt: Date.now() })));
      } catch (e) {
        await caches.delete(APP_CACHE);
        throw e;
      }
      // 程式都快取好了才通知頁面，頁面收到才顯示「已可離線使用」（#340）
      for (const c of await windowClients()) c.postMessage({ type: 'PRECACHED', build: BUILD });
      // 不自動 skipWaiting：開著的分頁還在用舊版程式。
      // 由頁面顯示「有新版本」，使用者選「現在更新」才傳 SKIP_WAITING（DESIGN 5.15、D53）。
    })(),
  );
});

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') void self.skipWaiting();
  // 頁面要決定能不能直接換版時，先問開著幾個視窗（#339）：其他分頁可能還有沒輸出的資料
  if (type === 'COUNT_WINDOWS' && event.ports && event.ports[0]) {
    const port = event.ports[0];
    event.waitUntil(windowClients().then((list) => port.postMessage({ windows: list.length })));
  }
});

/** 讀出程式快取的安裝時間（沒有中繼資料的舊快取視為最舊）。 */
async function installedAt(name) {
  try {
    const hit = await (await caches.open(name)).match(META);
    return hit ? Number((await hit.json()).installedAt) || 0 : 0;
  } catch {
    return 0;
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      // 程式快取：保留目前這版與前 KEEP_PREVIOUS 版（依安裝時間），更舊的刪掉（#339）
      const olderApps = [];
      for (const k of keys) {
        if (k.startsWith(APP_PREFIX) && k !== APP_CACHE) olderApps.push({ k, t: await installedAt(k) });
      }
      olderApps.sort((a, b) => b.t - a.t);
      const drop = olderApps.slice(KEEP_PREVIOUS).map((x) => x.k);
      // 字型與 wasm：名稱不是目前版本的都刪掉（#341）
      for (const k of keys) if (k.startsWith('sfh-assets-') && k !== ASSET_CACHE) drop.push(k);
      await Promise.all(drop.map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(BASE)) return;

  // 字型與 wasm：快取優先，沒快取才連網並存起來（網址帶 ?v=<字型雜湊>，換版不會拿到舊檔）
  if (FONT_OR_WASM.test(url.pathname)) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // 程式本身：先找這一版預先快取的；沒有就找前一版的快取（舊分頁要的舊檔，#339）；再沒有才連網。
  // 連網拿到的 assets/ 檔案（例如只在輸出時用到的大型區塊）存進這一版的快取，之後離線也能用（#341）。
  const navigate = req.mode === 'navigate';
  event.respondWith(
    caches.open(APP_CACHE).then(async (cache) => {
      const hit = await cache.match(navigate && !url.pathname.endsWith('.html') ? `${BASE}index.html` : req, { ignoreSearch: true });
      if (hit) return hit;
      if (!navigate) {
        const old = await caches.match(req, { ignoreSearch: true });
        if (old) return old;
      }
      try {
        const res = await fetch(req);
        if (res.ok && url.href.startsWith(`${BASE}assets/`)) await cache.put(req, res.clone());
        return res;
      } catch (e) {
        if (navigate) {
          const home = await cache.match(`${BASE}index.html`);
          if (home) return home;
        }
        throw e;
      }
    }),
  );
});
