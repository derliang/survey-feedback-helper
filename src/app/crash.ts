// 非同步例外（沒有被接住的 Promise 失敗）：用一則簡短提示讓老師知道剛才的動作沒完成（#350）。
// 只顯示在畫面上，不回報、不蒐集（規則 5）。同一段時間內連續發生只提示一次，避免洗版。

export const ASYNC_TOAST_GAP_MS = 10_000;

/** 監聽 unhandledrejection；回傳取消監聽的函式。 */
export function watchUnhandledRejections(target: EventTarget, notify: () => void, now: () => number = Date.now): () => void {
  let last = -Infinity;
  const onRejection = () => {
    const t = now();
    if (t - last < ASYNC_TOAST_GAP_MS) return;
    last = t;
    notify();
  };
  target.addEventListener('unhandledrejection', onRejection);
  return () => target.removeEventListener('unhandledrejection', onRejection);
}
