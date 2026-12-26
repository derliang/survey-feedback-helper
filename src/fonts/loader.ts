// 字型載入：抓 WOFF2（Service Worker 會快取）→ 解壓一次 → 記憶體內重複使用。
// HarfBuzz wasm 同樣只抓一次。全部延遲載入：只有按下輸出時才會執行。
import { initSubset, subsetTtf } from './subset';
import { woff2ToTtf } from './woff2';

export const FONT_FAMILY = 'Noto Sans TC';
export const FONT_FILE = 'fonts/NotoSansTC-VF.woff2';

export interface FontSource {
  /** 取得 WOFF2 位元組（瀏覽器：fetch；測試：讀檔）。 */
  fetchFont(): Promise<Uint8Array>;
  /** 取得 HarfBuzz 子集化 wasm（位元組或 fetch 的 Response）。 */
  fetchWasm(): Promise<BufferSource | Response>;
  /** 選用：字型版本（建置時算的 woff2 雜湊）。沒有時用內容雜湊當快取鍵。 */
  version?: string;
  /** 選用：解壓後 TTF 的快取（鍵見 ttfCacheKey）。手機 6 倍降速下解壓要數秒，快取後只剩讀取。 */
  ttfCache?: {
    get(key: string): Promise<Uint8Array | undefined>;
    put(key: string, ttf: Uint8Array): Promise<void>;
  };
}

const TTF_CACHE = 'sfh-ttf-v2';

/** TTF 快取鍵：有字型版本用版本，否則用 woff2 內容的 SHA-256（不用長度，避免換字型但大小相同時讀到舊檔）。 */
export async function ttfCacheKey(woff2: Uint8Array, version?: string): Promise<string> {
  if (version) return `v-${version}`;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', woff2 as BufferSource));
  return `sha-${Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
/** 瀏覽器的解壓後 TTF 快取（Cache Storage，約 11 MB）；不支援或失敗時視為沒有快取。 */
export const browserTtfCache: NonNullable<FontSource['ttfCache']> = {
  async get(key) {
    try {
      const hit = await (await caches.open(TTF_CACHE)).match(`ttf/${key}`);
      return hit ? new Uint8Array(await hit.arrayBuffer()) : undefined;
    } catch {
      return undefined;
    }
  },
  async put(key, ttf) {
    try {
      await caches.delete(TTF_CACHE); // 只留最新版
      await caches.delete('sfh-ttf-v1'); // 舊版以長度當鍵的快取
      await (await caches.open(TTF_CACHE)).put(`ttf/${key}`, new Response(ttf as BlobPart));
    } catch {
      /* 配額不足等：下次再解壓即可 */
    }
  },
};

type ControllerSource = Pick<ServiceWorkerContainer, 'controller' | 'addEventListener'>;

/**
 * 第一次造訪時 Service Worker 可能還在安裝，這時抓的字型與 wasm 不會經過它、也就不會進快取（#418），
 * 之後離線就無法輸出。等它接管頁面後再抓一次，讓它存起來（通常由瀏覽器的 HTTP 快取供應，不重新下載）。
 */
export function recacheWhenControlled(
  url: string,
  sw: ControllerSource | undefined = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker,
  fetchFn: (u: string) => Promise<unknown> = (u) => fetch(u),
): void {
  if (!sw || sw.controller) return;
  sw.addEventListener('controllerchange', () => void fetchFn(url).catch(() => undefined), { once: true });
}

/** 瀏覽器預設來源。字型放在 public/fonts，wasm 由 Vite 打成獨立檔案（?url）。 */
export function browserFontSource(): FontSource {
  const version = typeof __FONT_VERSION__ === 'string' ? __FONT_VERSION__ : undefined;
  return {
    version,
    ttfCache: typeof caches === 'undefined' ? undefined : browserTtfCache,
    async fetchFont() {
      // 網址帶版本：Service Worker 以完整網址快取，換字型後不會拿到舊檔（#341）
      const url = `${import.meta.env.BASE_URL}${FONT_FILE}${version ? `?v=${version}` : ''}`;
      recacheWhenControlled(url);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`字型下載失敗（${res.status}）`);
      return new Uint8Array(await res.arrayBuffer());
    },
    async fetchWasm() {
      const { default: url } = await import('harfbuzzjs/dist/harfbuzz-subset.wasm?url');
      recacheWhenControlled(url);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`wasm 下載失敗（${res.status}）`);
      return res;
    },
  };
}

export interface Fonts {
  /** 完整可變字型（TTF），輸出時依用到的字元與字重子集化。 */
  ttf: Uint8Array;
}

let cache: { source: FontSource; fonts: Promise<Fonts> } | undefined;
let defaultSource: FontSource | undefined;

/** 瀏覽器預設來源的單例：快取以來源物件比對，預設來源必須是同一個物件才會命中（#295）。 */
export function defaultFontSource(): FontSource {
  return (defaultSource ??= browserFontSource());
}

/** 載入字型與子集化引擎；同一來源只做一次（含解壓）。失敗時清除快取，下次可重試。 */
export function loadFonts(source: FontSource = defaultFontSource()): Promise<Fonts> {
  if (cache?.source === source) return cache.fonts;
  const fonts = (async () => {
    const [woff2] = await Promise.all([source.fetchFont(), source.fetchWasm().then(initSubset)]);
    const key = source.ttfCache ? await ttfCacheKey(woff2, source.version) : '';
    const cached = await source.ttfCache?.get(key);
    if (cached) return { ttf: cached };
    const ttf = await woff2ToTtf(woff2);
    void source.ttfCache?.put(key, ttf);
    return { ttf };
  })();
  cache = { source, fonts };
  fonts.catch(() => {
    if (cache?.fonts === fonts) cache = undefined;
  });
  return fonts;
}

export type Weight = 'regular' | 'bold';
export const WEIGHT_VALUE: Record<Weight, number> = { regular: 400, bold: 700 };

/** 依字重與用到的字元子集化，回傳靜態 TTF（PDF 內嵌用）。 */
export function subsetFor(fonts: Fonts, weight: Weight, text: string): Promise<Uint8Array> {
  return subsetTtf(fonts.ttf, text, { pinWeight: WEIGHT_VALUE[weight] });
}

/** 測試用：清掉快取。 */
export function resetFontCache(): void {
  cache = undefined;
}
