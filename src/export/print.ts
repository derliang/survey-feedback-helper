// 桌機備用：瀏覽器列印。PDF 輸出失敗（字型下載不到、記憶體不足）時，把同一份 DocModel 轉成列印用 HTML，
// 交給瀏覽器的列印視窗（可另存 PDF）。字型用系統字型，換行會和 PDF 版略有差異。
// docToHtml 是純函式（可測）；printDoc 才碰 DOM。
import { imageMime } from './image';
import { CELL_FILL, contentWidth, GEO, HERO_FILL, normalizeDoc, pageOf, PLAIN, TONES, type Block, type DocModel, BAR_LEGEND_H, BAR_MARK, KPI, RUN, STACK, QUOTE, quoteCount, quoteRows, quoteText, inkOn, WINNER, SIGN, TAG, quoteRowEstimate } from './model';

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nl = (s: string): string => esc(s).replace(/\n/g, '<br>');
const pt = (n: number): string => `${+n.toFixed(2)}pt`;

function b64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
const png = (b: Uint8Array): string => `data:${imageMime(b) ?? 'image/png'};base64,${b64(b)}`;

function blockHtml(b: Block, doc: DocModel, w: number): string {
  const sp = `${b.before ? `margin-top:${pt(b.before)};` : ''}margin-bottom:${pt(b.after ?? 0)};${b.keepNext ? 'break-after:avoid;' : ''}`;
  switch (b.type) {
    case 'heading':
      return `<div style="${sp}font-size:${pt(b.size)};line-height:${pt(Math.round(b.size * 1.5))};font-weight:700;color:${b.color ?? '#222'};${b.bg ? `background:${b.bg};padding:0 ${pt(GEO.textPad)};` : ''}break-after:avoid">${nl(b.text)}</div>`;
    case 'text':
      return `<div style="${sp}font-size:${pt(b.size)};line-height:${pt(doc.lineH)};color:${b.color ?? '#222'};${b.bg ? `background:${b.bg};padding:0 ${pt(GEO.textPad)};` : ''}">${nl(b.text)}</div>`;
    case 'bullets':
      return `<ul style="${sp}margin-left:0;padding-left:14pt;font-size:${pt(b.size)};line-height:${pt(doc.lineH)}">${b.items.map((i) => `<li>${nl(i)}</li>`).join('')}</ul>`;
    case 'table': {
      const sum = b.widths.reduce((a, c) => a + c, 0) || 1;
      const al = (i: number) => b.align?.[i] ?? (i === 0 ? 'left' : 'center');
      const pad = b.padX !== undefined ? `padding:0 ${pt(b.padX)};` : '';
      const cell = (t: string, i: number, tag: 'th' | 'td', style: string) => `<${tag} style="width:${((b.widths[i] ?? 0) / sum) * 100}%;text-align:${al(i)};${pad}${b.plain ? `border:0;border-bottom:${tag === 'th' ? `1.5pt solid ${PLAIN.ink}` : `0.5pt solid ${PLAIN.rule}`};height:${pt(b.rowH)};` : ''}${style}">${esc(t)}</${tag}>`;
      const head = `<tr>${b.header.map((t, i) => cell(t, i, 'th', b.plain ? `color:${PLAIN.head}` : 'background:#1f4e79;color:#fff')).join('')}</tr>`;
      const rows = b.rows
        .map((r, ri) => {
          const emph = b.emphasisRows?.includes(ri);
          const bg = (i: number) => {
            const m = b.marks?.[ri]?.[i];
            return m ? CELL_FILL[m] : b.plain ? 'transparent' : emph ? '#dce8f4' : ri % 2 ? '#f2f6fa' : '#fff';
          };
          return `<tr>${r.map((t, i) => cell(t, i, 'td', `background:${bg(i)};${emph || b.marks?.[ri]?.[i] === 'best' ? 'font-weight:700' : ''}`)).join('')}</tr>`;
        })
        .join('');
      return `<table class="t" style="${sp}font-size:${pt(b.size)};height:auto"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
    }
    case 'image':
      return `<div style="${sp}"><img src="${png(b.png)}" style="width:${pt(b.w)};height:${pt(b.h)};max-width:100%"></div>`;
    case 'pagebreak':
      return '<div style="break-after:page"></div>';
    case 'rule':
      return `<hr style="${sp}border:0;border-top:0.75pt solid ${b.color ?? '#c9d6e3'}">`;
    case 'hero':
      return `<div style="${sp}background:${b.fill ?? HERO_FILL};color:${b.color ?? '#fff'};padding:${pt(GEO.heroPad)}"><div style="font-size:${pt(b.size ?? 22)};font-weight:700;line-height:1.5">${nl(b.title)}</div>${b.subtitle ? `<div style="margin-top:4pt;font-size:${pt(GEO.heroSubSize)};line-height:${pt(GEO.heroSubLh)}">${nl(b.subtitle)}</div>` : ''}</div>`;
    case 'stats':
      return `<div style="${sp}display:flex;gap:${pt(GEO.statsGap)}">${b.cards
        .map((it) => `<div style="flex:1;height:${pt(GEO.statsH)};background:${b.fill ?? '#fff1de'};border:0.5pt solid #ead9c3;text-align:center;display:flex;flex-direction:column;justify-content:center"><div style="font-size:${pt(GEO.statsValueSize)};font-weight:700;color:${b.color ?? HERO_FILL}">${esc(it.value)}</div><div style="font-size:${pt(GEO.statsLabelSize)};color:#66554a">${esc(it.label)}</div></div>`)
        .join('')}</div>`;
    case 'kpis':
      return `<div style="${sp}display:flex;gap:${pt(KPI.gap)};align-items:stretch;break-inside:avoid">${b.cards
        .map((c) => `<div style="flex:${c.main ? KPI.mainWeight : 1} 1 0;min-width:0;overflow-wrap:anywhere;padding:${pt(KPI.padY)} ${pt(KPI.padX)};border-radius:${pt(KPI.radius)};background:${c.main ? '#ffecd2' : '#fff'};border:0.75pt solid ${c.main ? '#ffecd2' : '#ead9c3'}"><div style="font-size:${pt(KPI.labelSize)};line-height:${pt(KPI.labelLh)};color:${RUN.color}">${esc(c.label)}</div><div style="font-size:${pt(c.main ? KPI.mainSize : KPI.valueSize)};line-height:${pt(KPI.valueLh)};font-weight:700;color:${c.main ? HERO_FILL : PLAIN.ink}">${esc(c.value)}</div>${c.note ? `<div style="font-size:${pt(KPI.noteSize)};line-height:${pt(KPI.noteLh)};color:${RUN.color}">${esc(c.note)}</div>` : ''}</div>`)
        .join('')}</div>`;
    case 'stack': {
      const total = b.segments.reduce((a, s) => a + s.count, 0) || 1;
      return `<div style="${sp}break-inside:avoid"><div style="display:flex;flex-wrap:wrap;gap:0 ${pt(STACK.legendGap)};margin-bottom:4pt;font-size:${pt(STACK.legendSize)};line-height:${pt(STACK.legendLh)};color:${RUN.color}">${b.segments
        .map((s) => `<span style="overflow-wrap:anywhere"><i style="display:inline-block;width:${pt(STACK.swatch)};height:${pt(STACK.swatch)};background:${s.color};margin-right:4pt"></i>${esc(s.label)}</span>`)
        .join('')}</div><div style="display:flex;gap:${pt(STACK.gap)};height:${pt(STACK.h)}">${b.segments
        .filter((s) => s.count > 0)
        .map((s) => `<span style="flex:${s.count} 1 0;min-width:0;overflow:hidden;background:${s.color};color:${inkOn(s.color)};font-size:${pt(STACK.size)};font-weight:700;line-height:${pt(STACK.h)};text-align:center">${(s.count / total) * w >= 30 ? `${Math.round((s.count / total) * 100)}%` : ''}</span>`)
        .join('')}</div></div>`;
    }
    case 'winners': {
      const width = b.cards.length === 1 ? '100%' : `calc(50% - ${pt(WINNER.gap / 2)})`;
      const line = (t: string, size: number, lh: number, style: string) => `<div style="font-size:${pt(size)};line-height:${pt(lh)};${style}">${esc(t)}</div>`;
      return `<div style="${sp}display:flex;flex-wrap:wrap;gap:${pt(WINNER.gap)};break-inside:avoid">${b.cards
        .map((c) => `<div style="width:${width};text-align:center;overflow-wrap:anywhere;padding:${pt(WINNER.padY)} ${pt(WINNER.padX)};border-radius:${pt(WINNER.radius)};background:${WINNER.fill}">${line(c.label, WINNER.labelSize, WINNER.labelLh, `color:${RUN.color}`)}${line(c.name, WINNER.nameSize, WINNER.nameLh, `font-weight:700;color:${HERO_FILL}`)}${line(c.note, WINNER.noteSize, WINNER.noteLh, `color:${RUN.color}`)}</div>`)
        .join('')}</div>`;
    }
    case 'signatures':
      return `<div style="${sp}display:flex;gap:${pt(SIGN.gap)};break-inside:avoid">${b.labels
        .map((t) => `<div style="flex:1;border-top:0.75pt solid ${PLAIN.ink};padding-top:${pt(SIGN.lineGap)};font-size:${pt(SIGN.size)};line-height:${pt(SIGN.lh)};color:${RUN.color}">${esc(t)}</div>`)
        .join('')}</div>`;
    case 'quotes': {
      const P = pageOf(doc);
      const pageBody = P.h - P.mt - P.mb;
      const isHalf = (it: { text: string; count: number }) => quoteRows([it, { text: '', count: 1 }], w).length === 1;
      const box = (it: { text: string; count: number }, width: string) =>
        `<div style="width:${width};display:flex;gap:6pt;justify-content:space-between;padding:${pt(QUOTE.padY)} ${pt(QUOTE.padX)};border:0.75pt solid ${QUOTE.edge};border-radius:${pt(QUOTE.radius)};background:#fff;font-size:${pt(QUOTE.size)};line-height:${pt(QUOTE.lh)};color:${PLAIN.ink}"><span style="min-width:0;overflow-wrap:anywhere">${nl(quoteText(it.text))}</span>${it.count > 1 ? `<b style="flex:none;color:${HERO_FILL}">${quoteCount(it.count)}</b>` : ''}</div>`;
      return `<div style="${sp}">${quoteRows(b.quotes, w)
        .map((row) => `<div style="display:flex;gap:${pt(QUOTE.gap)};margin-bottom:${pt(QUOTE.gap)};break-inside:${quoteRowEstimate(row, w) <= pageBody ? 'avoid' : 'auto'}">${row.map((it) => box(it, row.length === 2 || isHalf(it) ? `calc(50% - ${pt(QUOTE.gap / 2)})` : '100%')).join('')}</div>`)
        .join('')}</div>`;
    }
    case 'callout': {
      const t = TONES[b.tone];
      return `<div style="${sp}background:${t.fill};border-left:${pt(GEO.calloutBar)} solid ${t.bar};padding:${pt(GEO.calloutPad)};break-inside:avoid">${b.title ? `<div style="font-size:${pt(GEO.calloutSize)};font-weight:700;color:${t.ink};line-height:${pt(GEO.calloutTitleLh)}">${nl(b.title)}</div>` : ''}<div style="font-size:${pt(GEO.calloutSize)};line-height:${pt(doc.lineH)}">${nl(b.text)}</div></div>`;
    }
    case 'bars':
      return `<div style="${sp}">${b.legend ? `<div style="font-size:9pt;line-height:${pt(BAR_LEGEND_H)};color:${PLAIN.head}">${esc(b.legend)}</div>` : ''}${b.rows
        .map(
          (r) =>
            `<div style="display:flex;align-items:center;gap:${pt(GEO.barGap)};min-height:${pt(GEO.barRow)};font-size:10.5pt;color:${PLAIN.ink}"><span style="width:${pt(b.labelW)};flex:none;overflow-wrap:anywhere">${esc(r.label)}${r.tag ? `<b style="margin-left:${pt(TAG.gap)};font-size:${pt(TAG.size)};color:${TAG.color}">${esc(r.tag)}</b>` : ''}</span><span style="flex:1;position:relative;height:${pt(GEO.barH)};background:#efe8dc"><span style="display:block;height:100%;width:${Math.max(0, Math.min(1, r.ratio)) * 100}%;background:${r.color ?? b.color}"></span>${r.mark !== undefined ? `<span style="position:absolute;top:-2pt;bottom:-2pt;left:calc(${Math.max(0, Math.min(1, r.mark)) * 100}% - 1pt);width:2pt;background:${BAR_MARK}"></span>` : ''}</span><b style="width:${pt(b.valueW)}">${esc(r.text)}</b>${b.noteW ? `<b style="width:${pt(b.noteW)};color:${r.noteColor ?? PLAIN.head}">${esc(r.note ?? '')}</b>` : ''}</div>`,
        )
        .join('')}</div>`;
    case 'columns': {
      const n = b.cols.length;
      const gap = b.gap ?? GEO.colGap;
      const wt = b.widths && b.widths.length === n ? b.widths : b.cols.map(() => 1);
      return `<div style="${sp}display:flex;gap:${pt(gap)};align-items:flex-start">${b.cols
        .map((c, i) => `<div style="flex:${wt[i]} 1 0;min-width:0">${c.map((x) => blockHtml(x, doc, w)).join('')}</div>`)
        .join('')}</div>`;
    }
  }
}

/** 文字放進 CSS 字串（頁邊方塊的 content）：引號、反斜線、角括號與換行改用字碼跳脫。 */
const cssStr = (s: string): string => `"${s.replace(/["\\<>\n\r]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;

/**
 * DocModel → 完整的列印用 HTML（含 @page 尺寸與邊界、頁面背景、頁框、頁首文字、Logo、頁尾文字）。
 * 頁尾不可用固定定位壓進下邊界，Chrome 會因此多印一張只有頁尾的白紙。
 * marginBoxes（Chrome／Edge）：頁尾文字放頁邊方塊，每頁都有；其他瀏覽器接在內容最後。
 */
export function docToHtml(rawDoc: DocModel, marginBoxes = true): string {
  const doc = normalizeDoc(rawDoc);
  const P = pageOf(doc);
  const d = doc.deco;
  const inner = doc.blocks.map((b) => blockHtml(b, doc, contentWidth(P))).join('\n');
  const logo = d?.logo ? `<img src="${png(d.logo.png)}" style="height:${pt(Math.min(d.logo.h, P.mt - 24))}">` : '';
  const run = d?.headerRight !== undefined;
  // 頁首列：Chrome／Edge 用頁邊方塊（固定定位放進上邊界會印不出來）；其他瀏覽器與有 Logo 時接在內容最前面
  const runInBoxes = run && marginBoxes && !logo;
  const runHeight = RUN.ruleGap + RUN.lh + 3;
  const head = run
    ? runInBoxes
      ? ''
      : `<div class="hd run"><span>${esc(d?.headerText ?? '')}</span><span class="rt">${esc(d?.headerRight ?? '')}${logo}</span></div>`
    : d?.headerText || logo
      ? `<div class="hd"><span>${esc(d?.headerText ?? '')}</span>${logo}</div>`
      : '';
  const topMargin = run && !runInBoxes ? Math.max(0, P.mt - runHeight) : P.mt;
  const runBox = (name: string, text: string, align: string, width: string) =>
    `@${name}{content:${cssStr(text)};width:${width};text-align:${align};vertical-align:bottom;margin-bottom:${pt(RUN.ruleGap)};padding-bottom:3pt;border-bottom:0.75pt solid ${RUN.rule};font-family:"Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif;font-size:${pt(RUN.size)};color:${RUN.color}}`;
  const runBoxes = runInBoxes ? `${runBox('top-left', d?.headerText ?? '', 'left', '50%')}${runBox('top-right', d?.headerRight ?? '', 'right', '50%')}` : '';
  const frame = d?.frame ? `<div class="fr" style="border:${pt(d.frame.width)} solid ${d.frame.color};border-radius:${d.frame.rounded ? '14pt' : '0'}"></div>` : '';
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(doc.title ?? '列印')}</title><style>
@page{size:${pt(P.w)} ${pt(P.h)};margin:${pt(topMargin)} ${pt(P.mx)} ${pt(P.mb)} ${pt(P.mx)};${d?.background ? `background:${d.background};` : ''}${runBoxes}${marginBoxes ? `@bottom-left{content:${cssStr(doc.footerText)};font-family:"Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif;font-size:9pt;color:#8a97a5}` : ''}@bottom-right{content:"第 " counter(page) " 頁";font-size:9pt;color:#8a97a5}}
*{box-sizing:border-box}
html,body{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:"Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif;font-size:11pt;color:#222;${d?.background ? `background:${d.background};` : ''}}
table.t{border-collapse:collapse;width:100%;table-layout:fixed}
table.t th,table.t td{border:0.5pt solid #c9d6e3;height:24pt;padding:0 8pt;font-weight:inherit}
table.t th{font-weight:700}
thead{display:table-header-group}tr{break-inside:avoid}
ul{margin-top:0}
.fr{position:fixed;left:${pt(GEO.frameInset - P.mx)};right:${pt(GEO.frameInset - P.mx)};top:${pt(GEO.frameInset - P.mt)};bottom:${pt(GEO.frameInset - P.mb)};pointer-events:none}
.hd{position:fixed;top:${pt(-P.mt * 0.6)};left:0;right:0;display:flex;justify-content:space-between;align-items:center;font-size:9pt;color:#8a97a5}
.hd.run{position:static;margin-bottom:${pt(RUN.ruleGap)};gap:12pt;align-items:flex-end;padding-bottom:3pt;border-bottom:0.75pt solid ${RUN.rule};color:${RUN.color};line-height:${pt(RUN.lh)};overflow-wrap:anywhere}.hd.run .rt{display:flex;align-items:center;gap:6pt;text-align:right;max-width:60%;flex:none}
.ft{margin-top:8pt;break-before:avoid;font-size:9pt;color:#8a97a5}
</style></head><body>${frame}${head}${inner}${marginBoxes ? '' : `<div class="ft">${esc(doc.footerText)}</div>`}</body></html>`;
}

/** 輸出頁的成品預覽：和列印同一份 HTML，另加螢幕用的紙張寬度、邊界、頁框與頁首位置。 */
export function previewHtml(rawDoc: DocModel): string {
  const P = pageOf(normalizeDoc(rawDoc));
  const inset = pt(GEO.frameInset);
  const css = `html{background:#fff}body{width:${pt(P.w)};min-height:${pt(P.h)};position:relative;padding:${pt(P.mt)} ${pt(P.mx)} ${pt(P.mb)}}.ft{position:absolute;left:${pt(P.mx)};bottom:${pt(P.mb / 2)}}.fr{left:${inset};right:${inset};top:${inset};bottom:${inset}}.hd{top:${pt(P.mt * 0.4)};left:${pt(P.mx)};right:${pt(P.mx)}}.hd.run{position:absolute;margin:0;top:${pt(P.mt - RUN.ruleGap - RUN.lh - 3)}}`;
  return docToHtml(rawDoc, false).replace('</style>', `${css}</style>`);
}

/** 列印對話框可能不觸發 afterprint、主視窗也沒重新取得焦點時的保險清理時間。 */
const SAFETY_MS = 10 * 60_000;

/**
 * 在隱藏的 iframe 裡載入列印版 HTML 並呼叫瀏覽器列印。
 * 只在列印對話框關閉後（afterprint，或主視窗重新取得焦點）才移除 iframe：Safari、Firefox 的 print() 不會等對話框關閉，
 * 固定 60 秒就移除會讓停在對話框的列印變空白（#310）。另有 10 分鐘保險清理；resolve 只會呼叫一次。
 */
export function printDoc(doc: DocModel): Promise<void> {
  return new Promise((resolve, reject) => {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    let finished = false;
    let safety: ReturnType<typeof setTimeout> | undefined;
    const onFocus = () => later();
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(safety);
      window.removeEventListener('focus', onFocus);
      f.remove();
      resolve();
    };
    // 對話框關閉的訊號到了以後稍等再移除，避免列印還在送出時就拿掉內容
    const later = () => setTimeout(done, 1000);
    f.onload = () => {
      const w = f.contentWindow;
      if (!w) return reject(new Error('無法開啟列印視窗'));
      w.onafterprint = later;
      w.focus();
      w.print();
      window.addEventListener('focus', onFocus, { once: true });
      safety = setTimeout(done, SAFETY_MS);
    };
    f.srcdoc = docToHtml(doc, 'CSSMarginRule' in globalThis);
    document.body.appendChild(f);
  });
}
