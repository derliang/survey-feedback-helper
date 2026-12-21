// 內容安全政策（#347）：GitHub Pages 不能設定回應標頭，所以建置時把 meta CSP 插進 index.html。
// 這是縱深防禦：圖表 SVG 都已跳脫，萬一哪裡漏了，注入的腳本也不能執行、不能把權杖送到別的網站。
// Google 登入（GIS）、gapi 與 Picker 用到的網域都要放行；改這裡之後要在正式站實測一次「連接 Google」與挑選檔案。

const GOOGLE_SCRIPTS = ['https://accounts.google.com', 'https://apis.google.com', 'https://www.gstatic.com', 'https://ssl.gstatic.com'];
const GOOGLE_API = ['https://sheets.googleapis.com', 'https://www.googleapis.com', 'https://content.googleapis.com', 'https://accounts.google.com', 'https://apis.google.com', 'https://oauth2.googleapis.com'];
const GOOGLE_FRAMES = ['https://accounts.google.com', 'https://docs.google.com', 'https://drive.google.com', 'https://content.googleapis.com', 'https://apis.google.com'];

const directives: Record<string, string[]> = {
  'default-src': ["'self'"],
  // wasm：字型子集化（harfbuzz）與 woff2 解壓
  'script-src': ["'self'", "'wasm-unsafe-eval'", ...GOOGLE_SCRIPTS],
  'connect-src': ["'self'", ...GOOGLE_API],
  'frame-src': GOOGLE_FRAMES,
  // 圖表 SVG 的 style 屬性、index.html 的載入畫面樣式、Picker 對話框的樣式都需要 inline style
  'style-src': ["'self'", "'unsafe-inline'", 'https://accounts.google.com', 'https://www.gstatic.com'],
  'img-src': ["'self'", 'data:', 'blob:', 'https:'],
  'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
  'worker-src': ["'self'", 'blob:'],
  'manifest-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
};

export const APP_CSP = Object.entries(directives)
  .map(([k, v]) => `${k} ${v.join(' ')}`)
  .join('; ');

/** public/privacy.html 是純靜態頁：不允許任何腳本。 */
export const PRIVACY_CSP = "default-src 'self'; script-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'none'";

export function cspDirectives(csp: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out[name] = values;
  }
  return out;
}

/** 把 CSP meta 插在 <meta charset> 後面（要在任何 script、style 之前才會套用到它們）。 */
export function injectCsp(html: string, csp: string): string {
  const m = /<meta\s+charset=[^>]*>/i.exec(html);
  if (!m) throw new Error('index.html 找不到 <meta charset>，無法插入 CSP（#347）');
  const tag = `\n    <meta http-equiv="Content-Security-Policy" content="${csp.replace(/"/g, '&quot;')}" />`;
  const at = m.index + m[0].length;
  return html.slice(0, at) + tag + html.slice(at);
}
