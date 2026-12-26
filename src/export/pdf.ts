// PDF 輸出器：pdf-lib 畫圖、自己排版；字型先用 HarfBuzz 子集化（依字重只留用到的字元）再以 subset:false 內嵌。
// 禁用 pdf-lib 內建的 subset:true（實測會漏字，見 docs/decisions/2026-10-30-原型驗證結果.md）。
// 排版：同一個 drawBlock 同時服務整頁流動（paginate）與欄位／卡片內的固定位置繪製；多欄是各欄由同一個 y 起畫。
import type { PDFDocument, PDFFont, PDFImage } from 'pdf-lib';
import { subsetFor, type Fonts } from '../fonts/loader';
import { imageMime } from './image';
import { wrap } from './layout';
import { CELL_FILL, cellLineH, collectChars, contentWidth, GEO, HERO_FILL, normalizeDoc, pageOf, PLAIN, TONES, type BarsBlock, type Block, type DocModel, type TableBlock, type KpisBlock, BAR_LEGEND_H, BAR_MARK, KPI, kpiWidths, RUN, STACK, QUOTE, quoteCount, quoteRows, quoteText, inkOn, type StackBlock, type QuotesBlock, type WinnersBlock, WINNER, SIGN, TAG, winnerRows } from './model';

const hexParts = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export interface PdfResult {
  bytes: Uint8Array;
  pageCount: number;
  /** 字型沒有的字元（會顯示成空白方框）；介面可據此提醒使用者改用 Word 版或換字。 */
  missingChars: string[];
}

/** 圓角矩形的 SVG 路徑（drawSvgPath 以頁面左上角為原點）。 */
const roundedRect = (x: number, y: number, w: number, h: number, r: number): string =>
  `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;

/** 項目文字整串都是字型缺的字（例如只有表情符號的留言）時，不畫那一項，避免出現空白的「・」（#214）。 */
export function dropBlankBullets(blocks: Block[], missing: Set<string>): Block[] {
  if (missing.size === 0) return blocks;
  const blank = (t: string) => [...t].every((c) => /\s/.test(c) || missing.has(c));
  return blocks.map((b): Block => {
    if (b.type === 'bullets') return { ...b, items: b.items.filter((t) => !blank(t)) };
    if (b.type === 'columns') return { ...b, cols: b.cols.map((c) => dropBlankBullets(c, missing)) };
    return b;
  });
}

/** 多份文件共用的部分：同一個 PDF、同一套字型與圖片。 */
interface Env {
  pdf: PDFDocument;
  rgb: typeof import('pdf-lib').rgb;
  regular: PDFFont;
  bold: PDFFont;
  missingChars: string[];
  embedImage: (b: Uint8Array) => Promise<PDFImage>;
  baseK: number;
}

export interface MergedPdfResult extends PdfResult {
  /** 每一份文件自己的頁數（不含補的空白頁）。 */
  pagesPerDoc: number[];
  blankPages: number;
}

export interface MergeOptions {
  /** 雙面列印：前一份頁數是奇數時，下一份前面補一張完全空白的頁。 */
  duplex?: boolean;
  title?: string;
  /** 每畫完一份呼叫一次；丟出例外＝取消。 */
  onDoc?: (done: number, total: number) => void;
}

/** 中途某一份畫不出來：`partial` 是前面已完成部分的 PDF（一份都沒完成時為 null）。 */
export class MergeError extends Error {
  constructor(
    public readonly done: number,
    public readonly partial: Uint8Array | null,
    public readonly cause: unknown,
  ) {
    super(`合併 PDF 在第 ${done + 1} 份中斷`);
  }
}

/** baseK：基線位置係數，0.5 為對照 Word 實測校準值。 */
/** opts.embed：測試用，直接內嵌指定字型而不子集化（拿來當「完整字型」的對照組）。 */
export async function renderPdf(rawDoc: DocModel, fonts: Fonts, opts: { baseK?: number; embed?: { regular: Uint8Array; bold: Uint8Array } } = {}): Promise<PdfResult> {
  const { bytes, pageCount, missingChars } = await renderPdfMany([rawDoc], fonts, opts);
  return { bytes, pageCount, missingChars };
}

/** 多份文件依序畫進同一個 PDF（全班合併）：每份從新的一頁開始，頁首、頁尾與頁碼照各自那一份；字型只嵌一次。 */
export async function renderPdfMany(rawDocs: DocModel[], fonts: Fonts, opts: MergeOptions & { baseK?: number; embed?: { regular: Uint8Array; bold: Uint8Array } } = {}): Promise<MergedPdfResult> {
  const docs = rawDocs.map(normalizeDoc);
  const [{ PDFDocument, rgb }, { default: fontkit }] = await Promise.all([import('pdf-lib'), import('@pdf-lib/fontkit')]);
  const needs = docs.map(collectChars);
  const chars = (weight: 'regular' | 'bold') => [...new Set(needs.flatMap((n) => [...n[weight]]))].join('');
  const need = { regular: chars('regular'), bold: chars('bold') };
  const [fr, fb] = opts.embed
    ? [opts.embed.regular, opts.embed.bold]
    : await Promise.all([subsetFor(fonts, 'regular', need.regular), subsetFor(fonts, 'bold', need.bold)]);

  const pdf = await PDFDocument.create();
  const images = new Map<Uint8Array, PDFImage>();
  const embedImage = async (b: Uint8Array) => {
    let img = images.get(b);
    if (!img) images.set(b, (img = await (imageMime(b) === 'image/jpeg' ? pdf.embedJpg(b) : pdf.embedPng(b))));
    return img;
  };
  pdf.registerFontkit(fontkit);
  // 關閉會換字形的 OpenType 特性：pdf-lib 的字寬表與文字對照表只收得到字碼直接對應的字形，
  // 換過的字形（「fi」連字、英文字母後面的數字）會被當成全形寬畫出來，超出右邊界，複製出來也是亂碼
  const features = { liga: false, clig: false, dlig: false, hlig: false, calt: false, locl: false };
  const regular = await pdf.embedFont(fr, { subset: false, features });
  const bold = await pdf.embedFont(fb, { subset: false, features });
  const has = new Set([...regular.getCharacterSet(), ...bold.getCharacterSet()]);
  const missingChars = [...new Set([...need.regular, ...need.bold])].filter((c) => !/[\s\p{Cc}]/u.test(c) && !has.has(c.codePointAt(0)!));
  const title = opts.title ?? docs[0]?.title;
  if (title) pdf.setTitle(title);
  pdf.setProducer('問卷回饋小幫手');
  pdf.setCreator('問卷回饋小幫手');

  const env: Env = { pdf, rgb, regular, bold, missingChars, embedImage, baseK: opts.baseK ?? 0.5 };
  const pagesPerDoc: number[] = [];
  let blankPages = 0;
  for (const [i, doc] of docs.entries()) {
    const before = pdf.getPageCount();
    try {
      const blank = opts.duplex === true && i > 0 && pagesPerDoc[i - 1]! % 2 === 1;
      if (blank) {
        const { width, height } = pdf.getPage(before - 1).getSize();
        pdf.addPage([width, height]);
      }
      pagesPerDoc.push(await drawDoc(env, doc));
      if (blank) blankPages++;
    } catch (e) {
      while (pdf.getPageCount() > before) pdf.removePage(pdf.getPageCount() - 1);
      throw new MergeError(i, i > 0 ? await pdf.save() : null, e);
    }
    if (opts.onDoc) {
      opts.onDoc(i + 1, docs.length);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return { bytes: await pdf.save(), pageCount: pdf.getPageCount(), pagesPerDoc, blankPages, missingChars };
}

/** 把一份文件畫到 env.pdf 的最後面，回傳這一份的頁數。 */
async function drawDoc(env: Env, doc: DocModel): Promise<number> {
  const { pdf, rgb, regular, bold, missingChars, embedImage } = env;
  const color = (h: string) => rgb(...hexParts(h));
  const P = pageOf(doc);
  const CW = contentWidth(P);
  const lineH = doc.lineH;
  const deco = doc.deco;
  const base = (top: number, h: number, size: number) => top + h / 2 + size * env.baseK;
  type F = typeof regular;
  const logo = deco?.logo ? await embedImage(deco.logo.png) : undefined;

  /** 頁首列：左右兩端＋細線；太長就換行往上長，不蓋到內文。 */
  const drawRun = (pg: ReturnType<typeof pdf.addPage>) => {
    const measure = (s: string) => regular.widthOfTextAtSize(s, RUN.size);
    const logoW = logo && deco?.logo ? deco.logo.w * (Math.min(deco.logo.h, P.mt - 24) / deco.logo.h) + 8 : 0;
    const avail = CW - logoW;
    const right = wrap(deco?.headerRight ?? '', measure, avail * 0.6);
    const rw = Math.max(0, ...right.map(measure));
    const left = wrap(deco?.headerText ?? '', measure, Math.max(40, avail - rw - 12));
    const ruleY = P.mt - RUN.ruleGap;
    const put = (lines: string[], x: (s: string) => number) =>
      lines.forEach((ln, i) => pg.drawText(ln, { x: x(ln), y: P.h - (ruleY - 6 - (lines.length - 1 - i) * RUN.lh), size: RUN.size, font: regular, color: color(RUN.color) }));
    put(left, () => P.mx);
    put(right, (s) => P.mx + avail - measure(s));
    pg.drawLine({ start: { x: P.mx, y: P.h - ruleY }, end: { x: P.mx + CW, y: P.h - ruleY }, thickness: 0.75, color: color(RUN.rule) });
  };

  const makePage = () => {
    const pg = pdf.addPage([P.w, P.h]);
    if (deco?.background) pg.drawRectangle({ x: 0, y: 0, width: P.w, height: P.h, color: color(deco.background) });
    if (deco?.frame) {
      const f = deco.frame;
      const inset = GEO.frameInset;
      if (f.rounded) pg.drawSvgPath(roundedRect(inset, inset, P.w - inset * 2, P.h - inset * 2, 14), { x: 0, y: P.h, borderColor: color(f.color), borderWidth: f.width });
      else pg.drawRectangle({ x: inset, y: inset, width: P.w - inset * 2, height: P.h - inset * 2, borderColor: color(f.color), borderWidth: f.width });
    }
    if (deco?.headerRight !== undefined) drawRun(pg);
    else if (deco?.headerText) pg.drawText(deco.headerText, { x: P.mx, y: P.h - (P.mt * 0.5 + 3), size: 9, font: regular, color: color('#8a97a5') });
    if (logo && deco?.logo) {
      const hh = Math.min(deco.logo.h, P.mt - 24),
        ww = deco.logo.w * (hh / deco.logo.h);
      pg.drawImage(logo, { x: P.w - P.mx - ww, y: P.h - 14 - hh, width: ww, height: hh });
    }
    return pg;
  };
  let page = makePage();
  const pages = [page];
  let y = P.mt;
  const newPage = () => {
    page = makePage();
    pages.push(page);
    y = P.mt;
  };
  const text = (s: string, x: number, topY: number, h: number, size: number, font: F, c: string) =>
    page.drawText(s, { x, y: P.h - base(topY, h, size), size, font, color: color(c) });
  const fillRect = (x: number, topY: number, w: number, h: number, c: string, border?: string) =>
    page.drawRectangle({ x, y: P.h - topY - h, width: w, height: h, color: color(c), ...(border ? { borderColor: color(border), borderWidth: 0.5 } : {}) });
  const mw = (font: F, size: number) => (s: string) => font.widthOfTextAtSize(s, size);

  const colWidths = (b: Extract<Block, { type: 'columns' }>, w: number): number[] => {
    const n = b.cols.length;
    const gap = b.gap ?? GEO.colGap;
    const weights = b.widths && b.widths.length === n ? b.widths : b.cols.map(() => 1);
    const sum = weights.reduce((a, c) => a + c, 0) || 1;
    return weights.map((wt) => ((w - gap * (n - 1)) * wt) / sum);
  };
  const scaled = (widths: number[], w: number) => {
    const sum = widths.reduce((a, c) => a + c, 0);
    return Math.abs(sum - w) < 0.5 || sum === 0 ? widths : widths.map((x) => (x * w) / sum);
  };

  /** 表格每一列的換行結果與列高（#290）：每格依欄寬換行，列高 = max(rowH, 行數 × 行高 ＋ 上下留白)。heightOf 與繪製共用。 */
  type RowLayout = { lines: string[][]; h: number };
  const rowLayout = (b: TableBlock, cells: string[], widths: number[], font: F): RowLayout => {
    const lh = cellLineH(b.size);
    const lines = widths.map((cw, i) => wrap(cells[i] ?? '', mw(font, b.size), Math.max(1, cw - (b.padX ?? GEO.cellPadX) * 2)));
    const n = Math.max(1, ...lines.map((l) => l.length));
    return { lines, h: Math.max(b.rowH, n * lh + GEO.cellPadY * 2) };
  };
  const tableLayout = (b: TableBlock, w: number): { widths: number[]; header: RowLayout; rows: RowLayout[] } => {
    const widths = scaled(b.widths, w);
    return { widths, header: rowLayout(b, b.header, widths, bold), rows: b.rows.map((r, ri) => rowLayout(b, r, widths, b.emphasisRows?.includes(ri) ? bold : regular)) };
  };
  const pageAvail = P.h - P.mt - P.mb;
  /** 橫條圖每列的名稱行與列高（名稱放不下就換行，不截斷）。 */
  const barRows = (b: BarsBlock) =>
    b.rows.map((r) => {
      const tagW = r.tag ? bold.widthOfTextAtSize(r.tag, TAG.size) + TAG.gap : 0;
      const lines = wrap(r.label, mw(regular, 10.5), b.labelW - tagW);
      return { ...r, lines, h: Math.max(GEO.barRow, lines.length * 14 + 4) };
    });
  /** 提示卡的內文行（每則留言一行起頭，#291）。 */
  const calloutLines = (b: Extract<Block, { type: 'callout' }>, w: number) => wrap(b.text, mw(regular, GEO.calloutSize), w - GEO.calloutBar - GEO.calloutPad * 2);

  /** 數字卡每張的換行結果；整列同高。heightOf 與繪製共用。 */
  const kpiLayout = (b: KpisBlock, w: number) => {
    const widths = kpiWidths(b.cards, w);
    const cards = b.cards.map((c, i) => {
      const iw = widths[i]! - KPI.padX * 2;
      return {
        ...c,
        w: widths[i]!,
        labels: wrap(c.label, mw(regular, KPI.labelSize), iw),
        // 長選項名稱在卡片內換行，不超出版心
        values: wrap(c.value, mw(bold, c.main ? KPI.mainSize : KPI.valueSize), iw),
        notes: c.note ? wrap(c.note, mw(regular, KPI.noteSize), iw) : [],
      };
    });
    const h = KPI.padY * 2 + Math.max(0, ...cards.map((c) => c.labels.length * KPI.labelLh + c.values.length * KPI.valueLh + c.notes.length * KPI.noteLh));
    return { cards, h };
  };

  /** 比例條的圖例：放不下就換行；每項不拆開。 */
  const legendRows = (b: StackBlock, w: number) => {
    const rows: { s: StackBlock['segments'][number]; x: number; lines: string[] }[][] = [[]];
    let cx = 0;
    for (const s of b.segments) {
      const lead = STACK.swatch + 4;
      const lines = wrap(s.label, mw(regular, STACK.legendSize), w - lead);
      const iw = lead + Math.max(0, ...lines.map((l) => regular.widthOfTextAtSize(l, STACK.legendSize)));
      if (cx > 0 && cx + iw > w) {
        rows.push([]);
        cx = 0;
      }
      rows[rows.length - 1]!.push({ s, x: cx, lines });
      cx += iw + STACK.legendGap;
    }
    return rows.map((items) => ({ items, h: Math.max(1, ...items.map((i) => i.lines.length)) * STACK.legendLh }));
  };
  const stackHeight = (b: StackBlock, w: number) => legendRows(b, w).reduce((a, r) => a + r.h, 0) + 4 + STACK.h;

  /** 留言框每列的換行結果與列高。 */
  const quoteLayout = (b: QuotesBlock, w: number) =>
    quoteRows(b.quotes, w).map((row) => {
      const cw = row.length === 2 || (row.length === 1 && isHalf(row[0]!, w)) ? (w - QUOTE.gap) / 2 : w;
      const cells = row.map((it) => ({ count: quoteCount(it.count), lines: wrap(quoteText(it.text), mw(regular, QUOTE.size), cw - QUOTE.padX * 2 - (it.count > 1 ? QUOTE.countW : 0)) }));
      return { cw, cells, h: QUOTE.padY * 2 + Math.max(1, ...cells.map((c) => c.lines.length)) * QUOTE.lh };
    });
  /** 單獨一則但屬於短留言（最後落單的）也只佔半欄。 */
  const isHalf = (it: QuotesBlock['quotes'][number], w: number) => quoteRows([it, { text: '', count: 1 }], w).length === 1;

  /** 當選人大字卡：每列兩張，姓名太長在卡片內換行。 */
  const winnerLayout = (b: WinnersBlock, w: number) =>
    winnerRows(b.cards).map((row) => {
      const cw = b.cards.length === 1 ? w : (w - WINNER.gap) / 2;
      const iw = cw - WINNER.padX * 2;
      const cells = row.map((c) => ({ labels: wrap(c.label, mw(regular, WINNER.labelSize), iw), names: wrap(c.name, mw(bold, WINNER.nameSize), iw), notes: wrap(c.note, mw(regular, WINNER.noteSize), iw) }));
      return { cw, cells, h: WINNER.padY * 2 + Math.max(...cells.map((c) => c.labels.length * WINNER.labelLh + c.names.length * WINNER.nameLh + c.notes.length * WINNER.noteLh)) };
    });

  /** 區塊高度（含前後間距），不分頁。多欄取最高的一欄。 */
  const heightOf = (b: Block, w: number): number => {
    const sp = (b.before ?? 0) + (b.after ?? 0);
    switch (b.type) {
      case 'heading':
      case 'text': {
        const font = b.type === 'heading' ? bold : regular;
        const lh = b.type === 'heading' ? Math.round(b.size * 1.5) : lineH;
        const iw = w - (b.bg ? GEO.textPad * 2 : 0);
        return wrap(b.text, mw(font, b.size), iw).length * lh + sp;
      }
      case 'bullets':
        return b.items.reduce((a, it) => a + wrap(it, mw(regular, b.size), w - 14).length * lineH + 3, 0) - 3 + sp;
      case 'table': {
        const t = tableLayout(b, w);
        return t.header.h + t.rows.reduce((a, r) => a + r.h, 0) + sp;
      }
      case 'image':
        return Math.min(b.h, (b.h * w) / Math.max(b.w, w)) + sp;
      case 'rule':
        return 1 + sp;
      case 'pagebreak':
        return 0;
      case 'hero': {
        const size = b.size ?? 22;
        const t = wrap(b.title, mw(bold, size), w - GEO.heroPad * 2).length * Math.round(size * 1.5);
        const s = b.subtitle ? 4 + wrap(b.subtitle, mw(regular, GEO.heroSubSize), w - GEO.heroPad * 2).length * GEO.heroSubLh : 0;
        return GEO.heroPad * 2 + t + s + sp;
      }
      case 'stats':
        return GEO.statsH + sp;
      case 'kpis':
        return kpiLayout(b, w).h + sp;
      case 'stack':
        return stackHeight(b, w) + sp;
      case 'winners':
        return winnerLayout(b, w).reduce((a, r) => a + r.h + WINNER.gap, -WINNER.gap) + sp;
      case 'signatures':
        return SIGN.lineGap + SIGN.lh + sp;
      case 'quotes':
        return quoteLayout(b, w).reduce((a, r) => a + r.h + QUOTE.gap, 0) + sp;
      case 'callout': {
        const t = b.title ? GEO.calloutTitleLh : 0;
        return GEO.calloutPad * 2 + t + calloutLines(b, w).length * lineH + sp;
      }
      case 'bars':
        return (b.legend ? BAR_LEGEND_H : 0) + barRows(b).reduce((a, r) => a + r.h, 0) + sp;
      case 'columns': {
        const ws = colWidths(b, w);
        return Math.max(0, ...b.cols.map((c, i) => c.reduce((a, x) => a + heightOf(x, ws[i]!), 0))) + sp;
      }
    }
  };

  const ensure = (h: number) => {
    if (y + h > P.h - P.mb + 0.01) newPage();
  };

  /** 整塊搬頁、不在中間換頁的區塊。 */
  const isAtomic = (b: Block): boolean => b.type === 'hero' || b.type === 'stats' || b.type === 'kpis' || b.type === 'stack' || b.type === 'winners' || b.type === 'signatures' || b.type === 'callout' || b.type === 'columns' || b.type === 'bars';
  /** 比一頁還高的提示卡改成分段畫（#291），不整塊搬頁。 */
  const splitCallout = (b: Block, w: number): boolean => b.type === 'callout' && heightOf({ ...b, before: 0, after: 0 }, w) > pageAvail;
  /** 標題後面至少要跟著一起放得下的高度（#300）：表格＝表頭＋第一列、圖片＝整張、整塊搬頁的區塊＝整塊（比一頁高就退回一行）。 */
  const keepWithNext = (rest: Block[], w: number): number => {
    const next = rest[0];
    if (!next) return lineH;
    if (next.keepNext && rest.length > 1) return heightOf(next, w) + keepWithNext(rest.slice(1), w);
    if (next.type === 'table') {
      const t = tableLayout(next, w);
      return (next.before ?? 0) + t.header.h + (t.rows[0]?.h ?? 0);
    }
    if (next.type === 'quotes') {
      // 第一框比一頁還高時會分段畫，只要放得下一行就接在標題後面
      const h = quoteLayout(next, w)[0]?.h ?? 0;
      return (next.before ?? 0) + (h <= pageAvail ? h : QUOTE.padY * 2 + QUOTE.lh);
    }
    if (next.type === 'image') return (next.before ?? 0) + Math.min(next.h, (next.h * w) / Math.max(next.w, w));
    if (next.type === 'callout' && splitCallout(next, w)) return (next.before ?? 0) + GEO.calloutPad + (next.title ? GEO.calloutTitleLh : 0) + lineH;
    if (isAtomic(next)) {
      const h = heightOf(next, w) - (next.after ?? 0);
      return h <= pageAvail ? h : lineH;
    }
    return lineH;
  };

  /** 畫一個區塊。paginate = true：整頁流動（可換頁）；false：在欄位或卡片內，位置固定、不換頁。 */
  const drawBlock = async (b: Block, x: number, w: number, paginate: boolean, rest: Block[] = []): Promise<void> => {
    const ens = paginate ? ensure : () => undefined;
    if (isAtomic(b) && !(paginate && splitCallout(b, w))) ens(heightOf(b, w));
    if (b.keepNext && paginate) ens(heightOf(b, w) + keepWithNext(rest, w));
    if (b.type !== 'pagebreak') y += b.before ?? 0;
    switch (b.type) {
      case 'heading':
      case 'text': {
        const font = b.type === 'heading' ? bold : regular;
        const lh = b.type === 'heading' ? Math.round(b.size * 1.5) : lineH;
        // 標題不可孤零零留在頁尾：至少要連同下一個區塊的開頭（表格兩列／一行文字）一起放得下
        if (b.type === 'heading' && paginate) {
          const lines = wrap(b.text, mw(font, b.size), w - (b.bg ? GEO.textPad * 2 : 0)).length;
          ens(lh * lines + (b.after ?? 0) + keepWithNext(rest, w));
        }
        const pad = b.bg ? GEO.textPad : 0;
        for (const ln of wrap(b.text, mw(font, b.size), w - pad * 2)) {
          ens(lh);
          if (b.bg) fillRect(x, y, w, lh, b.bg);
          text(ln, x + pad, y, lh, b.size, font, b.color ?? '#222222');
          y += lh;
        }
        y += b.after ?? 0;
        break;
      }
      case 'bullets': {
        const ind = 14;
        for (const item of b.items) {
          wrap(item, mw(regular, b.size), w - ind).forEach((ln, i) => {
            ens(lineH);
            if (i === 0) text('•', x + 2, y, lineH, b.size, regular, '#1f4e79');
            text(ln, x + ind, y, lineH, b.size, regular, '#222222');
            y += lineH;
          });
          y += 3;
        }
        y += (b.after ?? 0) - 3;
        break;
      }
      case 'table': {
        const { widths, header: hl, rows: rl } = tableLayout(b, w);
        const lh = cellLineH(b.size);
        const draw = (cells: string[], lay: RowLayout, topY: number, fill: string, c: string, font: F) => {
          let cx = x;
          const ri = b.rows.indexOf(cells);
          const padX = b.padX ?? GEO.cellPadX;
          cells.forEach((_, i) => {
            const cw = widths[i] ?? 0;
            const mark = b.marks?.[ri]?.[i];
            if (b.plain) {
              if (mark) fillRect(cx, topY, cw, lay.h, CELL_FILL[mark]);
              const head = ri < 0;
              page.drawLine({ start: { x: cx, y: P.h - topY - lay.h }, end: { x: cx + cw, y: P.h - topY - lay.h }, thickness: head ? 1.5 : 0.5, color: color(head ? PLAIN.ink : PLAIN.rule) });
            } else fillRect(cx, topY, cw, lay.h, mark ? CELL_FILL[mark] : fill, '#c9d6e3');
            const lines = lay.lines[i] ?? [''];
            const align = b.align?.[i] ?? (i === 0 ? 'left' : 'center');
            // 多行時整段垂直置中；單行時與原本一樣在列高內置中
            let ty = topY + (lay.h - lines.length * lh) / 2;
            for (const ln of lines) {
              const f = mark === 'best' ? bold : font;
              const tw = f.widthOfTextAtSize(ln, b.size);
              const tx = align === 'left' ? cx + padX : align === 'right' ? cx + cw - tw - padX : cx + (cw - tw) / 2;
              text(ln, tx, ty, lh, b.size, f, c);
              ty += lh;
            }
            cx += cw;
          });
        };
        const header = () => draw(b.header, hl, y, '#1f4e79', b.plain ? PLAIN.head : '#ffffff', bold);
        ens(hl.h + (rl[0]?.h ?? 0));
        header();
        y += hl.h;
        b.rows.forEach((r, ri) => {
          const lay = rl[ri]!;
          // 換頁判斷用這一列的實際高度；表頭重複。一列比整頁還高時照畫（不會發生在正常資料）
          if (paginate && y + lay.h > P.h - P.mb + 0.01 && y > P.mt + hl.h + 0.01) {
            newPage();
            header();
            y += hl.h;
          }
          const emph = b.emphasisRows?.includes(ri);
          draw(r, lay, y, emph ? '#dce8f4' : ri % 2 ? '#f2f6fa' : '#ffffff', b.plain ? PLAIN.ink : '#222222', emph ? bold : regular);
          y += lay.h;
        });
        y += b.after ?? 0;
        break;
      }
      case 'pagebreak':
        if (paginate && y > P.mt) newPage();
        break;
      case 'rule':
        ens(1);
        page.drawLine({ start: { x, y: P.h - y }, end: { x: x + w, y: P.h - y }, thickness: 0.75, color: color(b.color ?? '#c9d6e3') });
        y += 1 + (b.after ?? 0);
        break;
      case 'image': {
        const k = Math.min(1, w / b.w);
        const iw = b.w * k,
          ih = b.h * k;
        ens(ih);
        const img = await embedImage(b.png);
        page.drawImage(img, { x, y: P.h - y - ih, width: iw, height: ih });
        y += ih + (b.after ?? 0);
        break;
      }
      case 'hero': {
        const size = b.size ?? 22;
        const tl = Math.round(size * 1.5);
        const h = heightOf({ ...b, before: 0, after: 0 }, w);
        const iw = w - GEO.heroPad * 2;
        fillRect(x, y, w, h, b.fill ?? HERO_FILL);
        let ty = y + GEO.heroPad;
        for (const ln of wrap(b.title, mw(bold, size), iw)) {
          text(ln, x + GEO.heroPad, ty, tl, size, bold, b.color ?? '#ffffff');
          ty += tl;
        }
        if (b.subtitle) {
          ty += 4;
          for (const ln of wrap(b.subtitle, mw(regular, GEO.heroSubSize), iw)) {
            text(ln, x + GEO.heroPad, ty, GEO.heroSubLh, GEO.heroSubSize, regular, b.color ?? '#ffffff');
            ty += GEO.heroSubLh;
          }
        }
        y += h + (b.after ?? 0);
        break;
      }
      case 'stats': {
        const n = Math.max(1, b.cards.length);
        const cw = (w - GEO.statsGap * (n - 1)) / n;
        b.cards.forEach((it, i) => {
          const cx = x + i * (cw + GEO.statsGap);
          fillRect(cx, y, cw, GEO.statsH, b.fill ?? '#fff1de', '#ead9c3');
          // 字太長就縮小到放得進卡片（項目名稱不截斷）
          const fit = (f: F, s: string, size: number) => size * Math.min(1, (cw - 8) / Math.max(1, f.widthOfTextAtSize(s, size)));
          const vs = fit(bold, it.value, GEO.statsValueSize);
          const vw = bold.widthOfTextAtSize(it.value, vs);
          text(it.value, cx + (cw - vw) / 2, y + 6, 32, vs, bold, b.color ?? HERO_FILL);
          const ls = fit(regular, it.label, GEO.statsLabelSize);
          const lw = regular.widthOfTextAtSize(it.label, ls);
          text(it.label, cx + (cw - lw) / 2, y + 38, 18, ls, regular, '#66554a');
        });
        y += GEO.statsH + (b.after ?? 0);
        break;
      }
      case 'kpis': {
        const lay = kpiLayout(b, w);
        let cx = x;
        for (const c of lay.cards) {
          page.drawSvgPath(roundedRect(cx, y, c.w, lay.h, KPI.radius), {
            x: 0,
            y: P.h,
            color: color(c.main ? '#ffecd2' : '#ffffff'),
            ...(c.main ? {} : { borderColor: color('#ead9c3'), borderWidth: 0.75 }),
          });
          const tx = cx + KPI.padX;
          let ty = y + KPI.padY;
          for (const ln of c.labels) {
            text(ln, tx, ty, KPI.labelLh, KPI.labelSize, regular, RUN.color);
            ty += KPI.labelLh;
          }
          const size = c.main ? KPI.mainSize : KPI.valueSize;
          for (const ln of c.values) {
            text(ln, tx, ty, KPI.valueLh, size, bold, c.main ? HERO_FILL : PLAIN.ink);
            ty += KPI.valueLh;
          }
          for (const ln of c.notes) {
            text(ln, tx, ty, KPI.noteLh, KPI.noteSize, regular, RUN.color);
            ty += KPI.noteLh;
          }
          cx += c.w + KPI.gap;
        }
        y += lay.h + (b.after ?? 0);
        break;
      }
      case 'stack': {
        for (const row of legendRows(b, w)) {
          for (const it of row.items) {
            fillRect(x + it.x, y + (STACK.legendLh - STACK.swatch) / 2, STACK.swatch, STACK.swatch, it.s.color);
            it.lines.forEach((ln, i) => text(ln, x + it.x + STACK.swatch + 4, y + i * STACK.legendLh, STACK.legendLh, STACK.legendSize, regular, RUN.color));
          }
          y += row.h;
        }
        y += 4;
        const total = b.segments.reduce((a, s) => a + s.count, 0) || 1;
        let cx = x;
        for (const s of b.segments) {
          if (!s.count) continue;
          const sw = (w * s.count) / total;
          fillRect(cx, y, Math.max(0.5, sw - STACK.gap), STACK.h, s.color);
          const label = `${Math.round((s.count / total) * 100)}%`;
          const lw = bold.widthOfTextAtSize(label, STACK.size);
          // 段太窄就不寫字，人數看下面的表
          if (lw + 4 <= sw) text(label, cx + (sw - STACK.gap - lw) / 2, y, STACK.h, STACK.size, bold, inkOn(s.color));
          cx += sw;
        }
        y += STACK.h + (b.after ?? 0);
        break;
      }
      case 'winners': {
        winnerLayout(b, w).forEach((row, ri) => {
          if (ri > 0) y += WINNER.gap;
          let cx = x;
          for (const c of row.cells) {
            page.drawSvgPath(roundedRect(cx, y, row.cw, row.h, WINNER.radius), { x: 0, y: P.h, color: color(WINNER.fill) });
            let ty = y + WINNER.padY;
            const centered = (lines: string[], f: F, size: number, lh: number, ink: string) =>
              lines.forEach((ln) => {
                text(ln, cx + (row.cw - f.widthOfTextAtSize(ln, size)) / 2, ty, lh, size, f, ink);
                ty += lh;
              });
            centered(c.labels, regular, WINNER.labelSize, WINNER.labelLh, RUN.color);
            centered(c.names, bold, WINNER.nameSize, WINNER.nameLh, HERO_FILL);
            centered(c.notes, regular, WINNER.noteSize, WINNER.noteLh, RUN.color);
            cx += row.cw + WINNER.gap;
          }
          y += row.h;
        });
        y += b.after ?? 0;
        break;
      }
      case 'signatures': {
        const cw = (w - SIGN.gap * (b.labels.length - 1)) / Math.max(1, b.labels.length);
        b.labels.forEach((t, i) => {
          const cx = x + i * (cw + SIGN.gap);
          page.drawLine({ start: { x: cx, y: P.h - y }, end: { x: cx + cw, y: P.h - y }, thickness: 0.75, color: color(PLAIN.ink) });
          text(t, cx, y + SIGN.lineGap, SIGN.lh, SIGN.size, regular, RUN.color);
        });
        y += SIGN.lineGap + SIGN.lh + (b.after ?? 0);
        break;
      }
      case 'quotes': {
        const limit = P.h - P.mb + 0.01;
        for (const row of quoteLayout(b, w)) {
          // 一般情況整框一段畫完；比一頁還高時比照提示卡分段（#291），每段各自成框，次數只標在第一段
          const split = paginate && row.h > pageAvail;
          if (!split) ens(row.h);
          const total = Math.max(1, ...row.cells.map((c) => c.lines.length));
          let i = 0;
          do {
            let n = total - i;
            if (split) {
              if (y + QUOTE.padY * 2 + QUOTE.lh > limit) newPage();
              n = Math.max(1, Math.min(n, Math.floor((limit - y - QUOTE.padY * 2) / QUOTE.lh)));
            }
            const h = split ? QUOTE.padY * 2 + n * QUOTE.lh : row.h;
            let cx = x;
            for (const c of row.cells) {
              page.drawSvgPath(roundedRect(cx, y, row.cw, h, QUOTE.radius), { x: 0, y: P.h, color: color('#ffffff'), borderColor: color(QUOTE.edge), borderWidth: 0.75 });
              c.lines.slice(i, i + n).forEach((ln, k) => text(ln, cx + QUOTE.padX, y + QUOTE.padY + k * QUOTE.lh, QUOTE.lh, QUOTE.size, regular, PLAIN.ink));
              if (c.count && i === 0) text(c.count, cx + row.cw - QUOTE.padX - bold.widthOfTextAtSize(c.count, QUOTE.size), y + QUOTE.padY, QUOTE.lh, QUOTE.size, bold, HERO_FILL);
              cx += row.cw + QUOTE.gap;
            }
            y += h;
            i += n;
            if (split && i < total) newPage();
          } while (i < total);
          y += QUOTE.gap;
        }
        y += b.after ?? 0;
        break;
      }
      case 'callout': {
        const t = TONES[b.tone];
        const lines = calloutLines(b, w);
        const tx = x + GEO.calloutBar + GEO.calloutPad;
        const limit = P.h - P.mb + 0.01;
        // 一般情況整張卡片一段畫完；比一頁還高時（#291）從目前位置開始分段，每頁畫該段的底色與左色條，只有第一段有標題
        const split = paginate && splitCallout(b, w);
        let i = 0;
        let first = true;
        do {
          const titleH = first && b.title ? GEO.calloutTitleLh : 0;
          let n = lines.length - i;
          if (split) {
            if (y + GEO.calloutPad * 2 + titleH + lineH > limit) newPage();
            n = Math.max(1, Math.min(n, Math.floor((limit - y - GEO.calloutPad * 2 - titleH) / lineH)));
          }
          const h = GEO.calloutPad * 2 + titleH + n * lineH;
          fillRect(x, y, w, h, t.fill);
          fillRect(x, y, GEO.calloutBar, h, t.bar);
          let ty = y + GEO.calloutPad;
          if (titleH) {
            text(b.title!, tx, ty, GEO.calloutTitleLh, GEO.calloutSize, bold, t.ink);
            ty += GEO.calloutTitleLh;
          }
          for (const ln of lines.slice(i, i + n)) {
            text(ln, tx, ty, lineH, GEO.calloutSize, regular, '#222222');
            ty += lineH;
          }
          i += n;
          y += h;
          first = false;
          if (split && i < lines.length) newPage();
        } while (i < lines.length);
        y += b.after ?? 0;
        break;
      }
      case 'bars': {
        const trackX = x + b.labelW + GEO.barGap;
        const noteW = b.noteW ?? 0;
        const trackW = w - b.labelW - b.valueW - noteW - GEO.barGap * 2;
        if (b.legend) {
          ens(BAR_LEGEND_H + GEO.barRow);
          text(b.legend, x, y, BAR_LEGEND_H, 9, regular, PLAIN.head);
          y += BAR_LEGEND_H;
        }
        for (const r of barRows(b)) {
          ens(r.h);
          r.lines.forEach((ln, i) => text(ln, x, y + (r.h - r.lines.length * 14) / 2 + i * 14, 14, 10.5, regular, PLAIN.ink));
          if (r.tag) {
            const last = r.lines.length - 1;
            text(r.tag, x + regular.widthOfTextAtSize(r.lines[last]!, 10.5) + TAG.gap, y + (r.h - r.lines.length * 14) / 2 + last * 14, 14, TAG.size, bold, TAG.color);
          }
          const top = y + (r.h - GEO.barH) / 2;
          fillRect(trackX, top, trackW, GEO.barH, '#efe8dc');
          const fw = trackW * Math.max(0, Math.min(1, r.ratio));
          if (fw > 0) fillRect(trackX, top, fw, GEO.barH, r.color ?? b.color);
          if (r.mark !== undefined) fillRect(trackX + trackW * Math.max(0, Math.min(1, r.mark)) - 1, top - 2, 2, GEO.barH + 4, BAR_MARK);
          text(r.text, x + w - b.valueW - noteW, y, r.h, 10.5, bold, PLAIN.ink);
          if (r.note) text(r.note, x + w - noteW, y, r.h, 10.5, bold, r.noteColor ?? PLAIN.head);
          y += r.h;
        }
        y += b.after ?? 0;
        break;
      }
      case 'columns': {
        const ws = colWidths(b, w);
        const gap = b.gap ?? GEO.colGap;
        const top = y;
        let end = top;
        let cx = x;
        for (const [i, col] of b.cols.entries()) {
          y = top;
          for (const [bi, cb] of col.entries()) await drawBlock(cb, cx, ws[i]!, false, col.slice(bi + 1));
          end = Math.max(end, y);
          cx += ws[i]! + gap;
        }
        y = end + (b.after ?? 0);
        break;
      }
    }
  };

  const flow = async (blocks: Block[]): Promise<void> => {
    for (const [bi, b] of blocks.entries()) {
      // 多欄比一頁還高就放棄並排，改成各欄依序往下排（避免內容被切掉）
      if (b.type === 'columns' && heightOf(b, CW) > pageAvail) {
        // 攤平時保留多欄區塊本身的前後間距（#309）
        y += b.before ?? 0;
        await flow(b.cols.flat());
        y += b.after ?? 0;
        continue;
      }
      await drawBlock(b, P.mx, CW, true, blocks.slice(bi + 1));
    }
  };
  await flow(dropBlankBullets(doc.blocks, new Set(missingChars)));

  pages.forEach((p, i) => {
    p.drawText(`${doc.footerText}｜第 ${i + 1} 頁，共 ${pages.length} 頁`, { x: P.mx, y: P.footerFromBottom + 3, size: 9, font: regular, color: color('#8a97a5') });
  });
  return pages.length;
}
