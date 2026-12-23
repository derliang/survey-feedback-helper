// WOFF2 解壓：woff2-encoder 的解壓端（wasm，體積小）。解壓一次、記憶體內重複使用。
// 呼叫端用 loadFonts() 取得，不要自己重複解壓（解壓 5 MB 在手機上可能要數秒）。
// 不用 wawoff2：它的 Emscripten 模組只在 Node 環境匯出，瀏覽器打包後永遠不會初始化。
// 瀏覽器裡放在專用 Worker 執行（原因見 woff2.worker.ts）；Node（測試、字型腳本）沒有 Worker，直接呼叫。

/** 解壓 WOFF2 成 TTF 位元組。 */
export async function woff2ToTtf(woff2: Uint8Array): Promise<Uint8Array> {
  if (typeof Worker === 'undefined') {
    const { default: decompress } = await import('woff2-encoder/decompress');
    return new Uint8Array(await decompress(woff2));
  }
  const worker = new Worker(new URL('./woff2.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<{ ttf?: Uint8Array; error?: string }>) =>
        e.data.ttf ? resolve(e.data.ttf) : reject(new Error(e.data.error ?? 'WOFF2 解壓失敗'));
      worker.onerror = (e) => reject(new Error(e.message || 'WOFF2 解壓的 Worker 載入失敗'));
      worker.postMessage(woff2);
    });
  } finally {
    worker.terminate();
  }
}
