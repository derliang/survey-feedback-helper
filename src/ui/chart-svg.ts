// 自製 SVG 圖表（不用圖表套件）。回傳 SVG 字串：畫面直接嵌入，輸出時另轉 PNG。
// 畫面用設計 token（CSS 變數，跟著深色模式走）；輸出用固定色碼（紙本一律淺底）。
import { wrap } from '../export/layout';

export interface Palette {
  ink: string;
  muted: string;
  grid: string;
  a: string;
  b: string;
  bg: string;
  /** 空心點與分段間隙的填色；沒給就用 bg（透明底時用卡片色）。 */
  hole?: string;
}

export const SCREEN: Palette = { ink: 'var(--ink)', muted: 'var(--ink3)', grid: 'var(--line-soft)', a: 'var(--d1)', b: 'var(--d2)', bg: 'transparent' };
export const PRINT: Palette = { ink: '#14171f', muted: '#5b6373', grid: '#e3e6ec', a: '#2554d8', b: '#cf5f12', bg: '#ffffff' };

const PRINT_VARS: Record<string, string> = {
  '--ink': PRINT.ink,
  '--ink3': PRINT.muted,
  '--line-soft': PRINT.grid,
  '--d1': PRINT.a,
  '--d2': PRINT.b,
  '--bar-muted': '#7f889b',
  '--card': '#ffffff',
};

/** 把畫面用的圖表（CSS 變數、透明底）換成紙本淺色版：另存圖片時不隨深色模式變色（紙張永遠淺色）。 */
export function toPrintSvg(svg: string): string {
  const out = svg.replace(/var\((--[a-z0-9-]+)\)/g, (m, name: string) => PRINT_VARS[name] ?? m);
  const dim = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(out);
  if (!dim) return out;
  return out.replace(/(<svg[^>]*>)/, `$1<rect width="${dim[1]}" height="${dim[2]}" style="fill:${PRINT.bg}"/>`);
}

/**
 * 另存的圖片版面（5.45 D）：白底，依序是題目、說明列、圖、頁尾（左：學校與程式名；右：日期）。
 * chart 是 toPrintSvg 之後的圖表。
 */
export function chartCardSvg(chart: string, o: { title: string; sub: string; footer: string; date: string }): string {
  const { w, h } = svgSize(chart);
  const pad = 24;
  const inner = w;
  const outer = inner + pad * 2;
  const text = (lines: string[], y: number, size: number, lh: number, color: string, extra = '') =>
    lines.map((l, i) => `<text x="${pad}" y="${f1(y + i * lh + size)}" font-size="${size}"${extra} style="fill:${color}">${esc(l)}</text>`).join('');
  const title = labelLines(o.title, 22, inner);
  const sub = labelLines(o.sub, 13, inner);
  const foot = labelLines(o.footer, 12, inner - 90);
  const subY = pad + title.length * 30 + 4;
  const chartY = subY + sub.length * 19 + 12;
  const lineY = chartY + h + 12;
  const height = lineY + 10 + foot.length * 17 + pad - 6;
  const body =
    text(title, pad, 22, 30, PRINT.ink, ' font-weight="700"') +
    text(sub, subY, 13, 19, PRINT.muted) +
    chart.replace('<svg', `<svg x="${pad}" y="${chartY}"`) +
    `<rect x="${pad}" y="${lineY}" width="${inner}" height="1" style="fill:${PRINT.grid}"/>` +
    text(foot, lineY + 8, 12, 17, PRINT.muted) +
    `<text x="${outer - pad}" y="${lineY + 20}" text-anchor="end" font-size="12" style="fill:${PRINT.muted}">${esc(o.date)}</text>`;
  return wrapSvg(outer, height, o.title, PRINT, body);
}

/** 圖表尺寸（取自 viewBox）。 */
export function svgSize(svg: string): { w: number; h: number } {
  const dim = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svg);
  return { w: dim ? Number(dim[1]) : 560, h: dim ? Number(dim[2]) : 300 };
}

/** 圖表標題（取自 aria-label），用來當另存圖片的檔名。 */
export function svgTitle(svg: string): string {
  const m = /aria-label="([^"]*)"/.exec(svg);
  return (m?.[1] ?? '圖表').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const f1 = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const FONT = `font-family="'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif"`;

/**
 * role：一般圖表整張是一張圖（img）；長條可逐一聚焦的圖表用 group，
 * 否則 img 的子元素在無障礙樹裡被當成裝飾，讀屏讀不到長條的名稱（#328）。
 */
export function wrapSvg(w: number, h: number, title: string, p: Palette, body: string, role: 'img' | 'group' = 'img'): string {
  const bg = p.bg === 'transparent' ? '' : `<rect width="${w}" height="${h}" style="fill:${p.bg}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="${role}" aria-label="${esc(title)}" ${FONT}>${bg}${body}</svg>`;
}

/** 長條的 Tab 停駐點：只有第一根是 0，其餘 -1，用方向鍵在長條間移動（#328）。 */
const barTab = (i: number): string => (i === 0 ? '0' : '-1');

/** 文字太長時截短（SVG 不會自動換行）。 */
export function clip(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`;
}

/** 名稱換行（不截斷）：SVG 不會自己換行，用字元寬度的保守估計切行。 */
export function labelLines(text: string, size: number, maxW: number): string[] {
  const width = (s: string) => [...s].reduce((a, c) => a + (c.charCodeAt(0) > 0x2e7f ? 1 : /[mwMW@%]/.test(c) ? 0.95 : /[A-Z]/.test(c) ? 0.75 : c === ' ' ? 0.35 : 0.6), 0) * size;
  return wrap(text, width, maxW);
}
export const LABEL_LH = 15;
/** 一列的高度：名稱行數放不進原本列高才加高。 */
export const rowHeight = (base: number, lines: number): number => Math.max(base, lines * LABEL_LH + 8);
/** 名稱（靠右、多行時以 centerY 為中心）。 */
export function labelText(lines: string[], x: number, centerY: number, size: number, fill: string): string {
  const top = centerY - ((lines.length - 1) * LABEL_LH) / 2;
  return lines.map((ln, i) => `<text x="${x}" y="${f1(top + i * LABEL_LH + size * 0.36)}" text-anchor="end" font-size="${size}" style="fill:${fill}">${esc(ln)}</text>`).join('');
}

export interface BarRow {
  label: string;
  value: number;
  /** 數值旁的說明，例如「3 人（25%）」；沒給就顯示數值。 */
  note?: string;
  /** 突顯（例如當選者）；未突顯的用較淡的色。 */
  strong?: boolean;
  /** 指定這一條的顏色（量表分布的橘到藍）。 */
  color?: string;
}

/** 橫條圖：一列一個選項。 */
export function barsSvg(rows: readonly BarRow[], o: { title: string; max?: number; w?: number; palette?: Palette; emphasis?: boolean }): string {
  const p = o.palette ?? SCREEN;
  const w = o.w ?? 560;
  const rowH = 32;
  const narrow = w < 420;
  const labelW = narrow ? 104 : 150;
  const noteW = narrow ? 84 : 88;
  // 名稱不截斷（5.45 D）：放不下就換行、那一列加高
  const names = rows.map((r) => labelLines(r.label, 14, labelW - 8));
  const heights = names.map((l) => rowHeight(rowH, l.length));
  const h = (heights.reduce((a, x) => a + x, 0) || rowH) + 8;
  let at = 4;
  const max = o.max ?? Math.max(1, ...rows.map((r) => r.value));
  const barW = w - labelW - noteW - 8;
  const body = rows
    .map((r, i) => {
      // 長條固定在這一列的垂直中央
      const y = at + (heights[i]! - rowH) / 2;
      at += heights[i]!;
      const len = Math.max(0, Math.min(1, r.value / max)) * barW;
      const color = r.color ?? (o.emphasis && r.strong === false ? 'var(--bar-muted)' : p.a);
      const fill = p === PRINT && color.startsWith('var') ? '#7f889b' : color;
      return (
        labelText(names[i]!, labelW - 8, y + 15, 14, p.ink) +
        `<rect x="${labelW}" y="${y + 6}" width="${f1(barW)}" height="18" rx="3" style="fill:${p.grid}"/>` +
        `<g class="bar" tabindex="${barTab(i)}" role="img" aria-label="${esc(r.label)}\u3000${esc(r.note ?? f1(r.value))}"><title>${esc(r.label)}\u3000${esc(r.note ?? f1(r.value))}</title><rect x="${labelW}" y="${y + 6}" width="${f1(len)}" height="18" rx="3" style="fill:${fill}"/></g>` +
        `<text x="${labelW + barW + 8}" y="${y + 20}" font-size="14" style="fill:${p.ink}">${esc(r.note ?? f1(r.value))}</text>`
      );
    })
    .join('');
  return wrapSvg(w, h, o.title, p, body, 'group');
}

export interface PairRow {
  label: string;
  a: number | null;
  b: number | null;
}

const pairedLabels = (labels: readonly string[], w: number): string[][] => labels.map((l) => labelLines(l, 13, (w < 420 ? 96 : 130) - 8));

/** 成對橫條的圖高：圖例 26 ＋ 每列至少 38（名稱換行就加高）＋ 6。輸出用它算 PNG 與文件裡的圖高，題數多時不被裁切（#144）。 */
export const pairedBarsHeight = (labels: readonly string[], w = 560): number =>
  26 + (labels.length ? pairedLabels(labels, w).reduce((a, l) => a + rowHeight(38, l.length), 0) : 38) + 6;

/** 成對橫條：每列兩條（例如「你」和「班級平均」）。 */
export function pairedBarsSvg(
  rows: readonly PairRow[],
  o: { title: string; max: number; aName: string; bName: string; w?: number; h?: number; palette?: Palette },
): string {
  const p = o.palette ?? SCREEN;
  const w = o.w ?? 560;
  const legendH = 26;
  const h = o.h ?? pairedBarsHeight(rows.map((r) => r.label), w);
  const names = pairedLabels(rows.map((r) => r.label), w);
  let at = legendH;
  const narrow = w < 420;
  const labelW = narrow ? 96 : 130;
  const barW = w - labelW - 48;
  const bar = (v: number | null, y: number, color: string) =>
    v === null
      ? `<text x="${labelW}" y="${y + 11}" font-size="12" style="fill:${p.muted}">—</text>`
      : `<rect x="${labelW}" y="${y}" width="${f1(Math.max(0, Math.min(1, v / o.max)) * barW)}" height="12" rx="2" style="fill:${color}"/>` +
        `<text x="${labelW + Math.max(0, Math.min(1, v / o.max)) * barW + 6}" y="${y + 11}" font-size="12" style="fill:${p.ink}">${f1(Math.round(v * 10) / 10)}</text>`;
  const legend =
    `<rect x="${labelW}" y="6" width="12" height="12" rx="2" style="fill:${p.a}"/><text x="${labelW + 18}" y="17" font-size="13" style="fill:${p.ink}">${esc(o.aName)}</text>` +
    `<rect x="${labelW + (narrow ? 90 : 110)}" y="6" width="12" height="12" rx="2" style="fill:${p.b}"/><text x="${labelW + (narrow ? 108 : 128)}" y="17" font-size="13" style="fill:${p.ink}">${esc(o.bName)}</text>`;
  const body =
    legend +
    rows
      .map((r, i) => {
        const rh = rowHeight(38, names[i]!.length);
        const y = at + (rh - 38) / 2;
        at += rh;
        return `${labelText(names[i]!, labelW - 8, y + 18, 13, p.ink)}${bar(r.a, y + 4, p.a)}${bar(r.b, y + 20, p.b)}`;
      })
      .join('');
  return wrapSvg(w, h, o.title, p, body);
}

/** 直條圖（分布）：每個分數一根。 */
export function columnsSvg(values: readonly number[], labels: readonly string[], o: { title: string; w?: number; h?: number; palette?: Palette }): string {
  const p = o.palette ?? SCREEN;
  const w = o.w ?? 560;
  const h = o.h ?? 220;
  const top = 22;
  const bottom = 28;
  const max = Math.max(1, ...values);
  const n = Math.max(values.length, 1);
  const slot = (w - 16) / n;
  const bw = Math.min(40, slot * 0.7);
  const body = values
    .map((v, i) => {
      const bh = (v / max) * (h - top - bottom);
      const x = 8 + i * slot + (slot - bw) / 2;
      return (
        `<g class="bar" tabindex="${barTab(i)}" role="img" aria-label="${esc(labels[i] ?? '')}\u3000${v}"><title>${esc(labels[i] ?? '')}\u3000${v}</title><rect x="${f1(x)}" y="${f1(h - bottom - bh)}" width="${f1(bw)}" height="${f1(bh)}" rx="2" style="fill:${p.a}"/></g>` +
        `<text x="${f1(x + bw / 2)}" y="${f1(h - bottom - bh - 5)}" text-anchor="middle" font-size="12" style="fill:${p.ink}">${v}</text>` +
        `<text x="${f1(x + bw / 2)}" y="${h - 9}" text-anchor="middle" font-size="12" style="fill:${p.muted}">${esc(labels[i] ?? '')}</text>`
      );
    })
    .join('');
  return wrapSvg(w, h, o.title, p, `<line x1="8" y1="${h - bottom}" x2="${w - 8}" y2="${h - bottom}" style="stroke:${p.grid}" stroke-width="1"/>${body}`, 'group');
}

export interface LineSeries {
  label: string;
  values: readonly (number | null)[];
}

/** 折線圖：在線尾直接標題名與分數，不靠圖例對色（線用不同灰階深淺＋最後一點標示）。 */
export function linesSvg(series: readonly LineSeries[], xLabels: readonly string[], o: { title: string; max: number; min?: number; w?: number; h?: number; palette?: Palette }): string {
  const p = o.palette ?? SCREEN;
  const w = o.w ?? 560;
  const h = o.h ?? 220;
  const padL = 30;
  const padR = w < 420 ? 110 : 150;
  const padT = 14;
  const padB = 28;
  const lo = o.min ?? 0;
  const n = Math.max(xLabels.length, 2);
  const x = (i: number) => padL + (i * (w - padL - padR)) / (n - 1);
  const y = (v: number) => padT + (1 - (v - lo) / (o.max - lo || 1)) * (h - padT - padB);
  const colors = [p.a, p.b, p.ink, p.muted];
  const grid = [lo, (lo + o.max) / 2, o.max]
    .map((g) => `<line x1="${padL}" x2="${w - padR}" y1="${f1(y(g))}" y2="${f1(y(g))}" style="stroke:${p.grid}"/><text x="${padL - 4}" y="${f1(y(g) + 4)}" text-anchor="end" font-size="11" style="fill:${p.muted}">${f1(g)}</text>`)
    .join('');
  const xl = xLabels.map((l, i) => `<text x="${f1(x(i))}" y="${h - 8}" text-anchor="middle" font-size="11" style="fill:${p.muted}">${esc(clip(l, 6))}</text>`).join('');
  const lines = series
    .map((s, si) => {
      const c = colors[si % colors.length]!;
      const pts = s.values.map((v, i) => (v === null ? null : ([x(i), y(v), v] as const)));
      const path = pts.filter((q): q is NonNullable<typeof q> => q !== null).map((q, i) => `${i === 0 ? 'M' : 'L'}${f1(q[0])} ${f1(q[1])}`).join(' ');
      const dots = pts.map((q) => (q ? `<circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="3" style="fill:${c}"/>` : '')).join('');
      const last = [...pts].reverse().find((q) => q !== null);
      const tag = last ? `<text x="${f1(last[0] + 8)}" y="${f1(last[1] + 4)}" font-size="12" style="fill:${p.ink}">${esc(clip(s.label, w < 420 ? 5 : 8))} ${f1(Math.round(last[2] * 10) / 10)}</text>` : '';
      return `<path d="${path}" fill="none" stroke-width="2" style="stroke:${c}"/>${dots}${tag}`;
    })
    .join('');
  return wrapSvg(w, h, o.title, p, grid + xl + lines);
}
