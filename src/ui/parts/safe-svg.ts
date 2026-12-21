// SafeSvg 的檢查（純函式，可單元測試）。圖表 SVG 由程式自己產生、題目等外部文字都已跳脫；
// 這裡是最後一道防線：萬一以後哪裡漏了跳脫，帶腳本的 SVG 也不會被插進頁面（#347）。

const SCRIPTY_TAG = /<\s*(script|foreignObject|iframe|object|embed)\b/i;
/** 標籤裡的事件屬性（onload=、onerror= …）；跳脫過的文字沒有真正的 <，不會誤判。 */
const EVENT_ATTR = /<[^>]*[\s/"']on[a-z]+\s*=/i;
const JS_URL = /<[^>]*(href|src)\s*=\s*["']?\s*javascript:/i;

export function isSafeSvg(svg: string): boolean {
  return /^\s*<svg[\s>]/i.test(svg) && !SCRIPTY_TAG.test(svg) && !EVENT_ATTR.test(svg) && !JS_URL.test(svg);
}
