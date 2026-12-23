// WOFF2 解壓的專用 Worker。
// 解壓端是 Emscripten 模組，會用 new Function 產生呼叫介面；頁面的內容安全政策（#347）不允許 eval，
// 直接在頁面執行會丟 EvalError，PDF 因此產不出來。專用 Worker 依自己的回應標頭套用政策
// （GitHub Pages 不送 CSP），所以頁面的政策不必放寬。這裡只處理本站自己的字型檔。
import decompress from 'woff2-encoder/decompress';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Uint8Array>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

scope.onmessage = async (e) => {
  try {
    const ttf = new Uint8Array(await decompress(e.data));
    // 複製成獨立的緩衝區再移交：原本那塊可能是 wasm 記憶體的檢視
    const copy = ttf.slice();
    scope.postMessage({ ttf: copy }, [copy.buffer]);
  } catch (err) {
    scope.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
