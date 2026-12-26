// 註冊 Service Worker（快取程式、字型與 wasm）。不支援或失敗時靜默略過：輸出照常運作，只是每次都重新下載。
// onWaiting：已有舊版在運作、新版裝好在等待時呼叫（第一次安裝不會呼叫，新版直接啟用）。
//   windows 是新版 SW 回報的「這個網站開著幾個視窗」，多於 1 個時不要自動換版（#339）。
// onFirstReady：第一次安裝、SW 回報全部檔案都快取好之後才呼叫（#340）。

/** 定期檢查新版的間隔（#355）。 */
export const UPDATE_CHECK_EVERY_MS = 60 * 60 * 1000;
/** 切回畫面時，距離上次檢查超過這麼久才再檢查。 */
export const VISIBLE_RECHECK_MS = 10 * 60 * 1000;
/** 等新版 SW 回報視窗數的時間；超過就當成有多個視窗。 */
export const WINDOW_COUNT_TIMEOUT_MS = 1_000;

type WaitingHandler = (apply: () => void, windows: number) => void;

let currentReg: ServiceWorkerRegistration | null = null;

export async function registerAssetCache(onWaiting?: WaitingHandler, onFirstReady?: () => void): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  if (currentReg) return true;
  try {
    const base = import.meta.env.BASE_URL;
    const sw = navigator.serviceWorker;
    const firstTime = !sw.controller;
    // 先掛好訊息監聽再註冊，免得錯過安裝完成的通知
    if (firstTime && onFirstReady) {
      let announced = false;
      sw.addEventListener('message', (e: MessageEvent) => {
        if (announced || !isPrecachedMessage(e.data)) return;
        announced = true;
        onFirstReady();
      });
      sw.startMessages();
    }
    const reg = await sw.register(`${base}sw.js`, { scope: base });
    currentReg = reg;
    if (onWaiting) watchWaiting(reg, onWaiting);
    scheduleUpdateChecks(() => reg.update());
    return true;
  } catch {
    return false;
  }
}

/** SW 安裝完成、全部預先快取好時送來的訊息。 */
export function isPrecachedMessage(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'PRECACHED';
}

interface MessageTarget {
  postMessage(message: unknown, transfer: Transferable[]): void;
}

/** 問等待中的新版 SW：這個網站開著幾個視窗。沒回應或出錯時回 2（當成多個，不自動換版）。 */
export function askWindowCount(worker: MessageTarget, timeoutMs = WINDOW_COUNT_TIMEOUT_MS): Promise<number> {
  return new Promise((resolve) => {
    let channel: MessageChannel | undefined;
    let done = false;
    const finish = (n: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      channel?.port1.close();
      resolve(n);
    };
    const timer = setTimeout(() => finish(2), timeoutMs);
    try {
      channel = new MessageChannel();
      channel.port1.onmessage = (e: MessageEvent) => {
        const n = (e.data as { windows?: unknown } | null)?.windows;
        finish(typeof n === 'number' && n >= 0 ? n : 2);
      };
      worker.postMessage({ type: 'COUNT_WINDOWS' }, [channel.port2]);
    } catch {
      finish(2);
    }
  });
}

interface VisibilityDoc {
  visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', fn: () => void): void;
  removeEventListener(type: 'visibilitychange', fn: () => void): void;
}

/** 每小時、以及切回畫面且超過 10 分鐘沒檢查時，請瀏覽器重新檢查 sw.js。回傳停止函式。 */
export function scheduleUpdateChecks(update: () => unknown, doc: VisibilityDoc | undefined = typeof document === 'undefined' ? undefined : document): () => void {
  let last = Date.now();
  const run = () => {
    last = Date.now();
    try {
      void Promise.resolve(update()).catch(() => undefined);
    } catch {
      /* 離線或 SW 已移除：下次再試 */
    }
  };
  const timer = setInterval(run, UPDATE_CHECK_EVERY_MS);
  const onVisible = () => {
    if (doc?.visibilityState === 'visible' && Date.now() - last >= VISIBLE_RECHECK_MS) run();
  };
  doc?.addEventListener('visibilitychange', onVisible);
  return () => {
    clearInterval(timer);
    doc?.removeEventListener('visibilitychange', onVisible);
  };
}

export type UpdateCheck = { state: 'newer' | 'latest'; online: string } | { state: 'failed' };

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * 設定頁「檢查更新」：讀線上的 version.json（只取版本資訊，不帶任何資料），
 * 和目前版本不同就請瀏覽器檢查 sw.js，新版裝好後會跳出「有新版本」。
 */
export async function checkForUpdate(current: string, fetchFn: FetchLike = (u, i) => fetch(u, i), update: () => unknown = () => currentReg?.update()): Promise<UpdateCheck> {
  try {
    const res = await fetchFn(`${import.meta.env.BASE_URL}version.json`, { cache: 'no-store' });
    if (!res.ok) return { state: 'failed' };
    const online = ((await res.json()) as { version?: unknown }).version;
    if (typeof online !== 'string' || !online) return { state: 'failed' };
    if (online === current) return { state: 'latest', online };
    try {
      await update();
    } catch {
      /* 檢查 sw.js 失敗不影響回報 */
    }
    return { state: 'newer', online };
  } catch {
    return { state: 'failed' };
  }
}

function watchWaiting(reg: ServiceWorkerRegistration, onWaiting: WaitingHandler): void {
  let applying = false;
  const apply = () => {
    const w = reg.waiting;
    if (!w) return;
    applying = true;
    w.postMessage({ type: 'SKIP_WAITING' });
  };
  // 只在是我們要求更新時才重新載入，別的分頁換版時不打斷這個分頁
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (applying) location.reload();
  });
  let asked: ServiceWorker | null = null;
  const check = () => {
    const w = reg.waiting;
    // 沒有 active 就是第一次安裝、沒有舊版可換：WebKit 在第一次安裝時，事件送到頁面前 controller 就可能有值了（#447）
    if (!w || !reg.active || !navigator.serviceWorker.controller || asked === w) return;
    asked = w;
    void askWindowCount(w).then((n) => onWaiting(apply, n));
  };
  check();
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed') check();
    });
  });
}
