// 文件模型：一份可序列化成 JSON 的區塊清單。PDF、Word、（之後的）預覽都只讀它。
// 長度單位一律是 pt；顏色是 #rrggbb。圖片是 PNG 位元組（序列化時轉 base64，見 serialize）。

export interface PageSetup {
  w: number;
  h: number;
  mx: number;
  mt: number;
  mb: number;
  footerFromBottom: number;
}

/** A4 直式／橫式（pt）。 */
export const A4_PORTRAIT: PageSetup = { w: 595.28, h: 841.89, mx: 56.7, mt: 56.7, mb: 70, footerFromBottom: 30 };
export const A4_LANDSCAPE: PageSetup = { w: 841.89, h: 595.28, mx: 42.5, mt: 42.5, mb: 60, footerFromBottom: 24 };

export type Align = 'left' | 'center' | 'right';

interface BlockBase {
  before?: number;
  after?: number;
  /** 和下一個區塊放在同一頁（小節說明行、比例條）。 */
  keepNext?: boolean;
  /** 區塊底色（標題、文字區塊用；PDF 畫成色塊，Word 改為段落網底）。 */
  bg?: string;
}
export interface HeadingBlock extends BlockBase {
  type: 'heading';
  text: string;
  size: number;
  color?: string;
}
export interface TextBlock extends BlockBase {
  type: 'text';
  text: string;
  size: number;
  color?: string;
}
export interface BulletsBlock extends BlockBase {
  type: 'bullets';
  items: string[];
  size: number;
}
export interface TableBlock extends BlockBase {
  type: 'table';
  widths: number[];
  header: string[];
  rows: string[][];
  /** 要強調的列（例如平均列）：粗體、淡色底。 */
  emphasisRows?: number[];
  align?: Align[];
  rowH: number;
  size: number;
  /** 素面表（班級總表）：沒有表頭底色與斑馬紋，只有橫線。 */
  plain?: boolean;
  /** 逐格標記，[列][欄]。best 另以粗體表示、low 只換底色（見 CELL_FILL）。 */
  marks?: (CellMark | null)[][];
  /** 儲存格左右留白，預設 GEO.cellPadX。 */
  padX?: number;
}
export type CellMark = 'best' | 'low';
export const CELL_FILL: Record<CellMark, string> = { best: '#e1f1e8', low: '#ffecd2' };
export const PLAIN = { ink: '#33291f', head: '#66554a', rule: '#ead9c3' } as const;
/** 橫條圖：每列「名稱｜橫條｜數值」。 */
export interface BarsBlock extends BlockBase {
  type: 'bars';
  /** mark：在條上畫一條刻線（0～1，例如班級平均）；note：數值右邊的小欄（例如和班級平均的差）。 */
  /** color：這一列自己的條色（沒給用整塊的 color）。 */
  rows: { label: string; text: string; ratio: number; mark?: number; note?: string; noteColor?: string; color?: string; tag?: string }[];
  labelW: number;
  valueW: number;
  color: string;
  noteW?: number;
  /** 圖上方的一行圖例。 */
  legend?: string;
}
/** 對照條的班級平均刻線色與圖例行高。 */
export const BAR_MARK = '#a84f00';
export const BAR_LEGEND_H = 16;
export interface ImageBlock extends BlockBase {
  type: 'image';
  png: Uint8Array;
  w: number;
  h: number;
}
/** 強制換頁（編輯器的「分頁」區塊）。 */
export interface PageBreakBlock extends BlockBase {
  type: 'pagebreak';
}
/** 細分隔線（編輯器的「分隔線」區塊）。 */
export interface RuleBlock extends BlockBase {
  type: 'rule';
  color?: string;
}
/** 多欄並排：每欄是一串區塊，欄寬依 widths 比例（沒給就均分）。PDF 畫成並排、Word 用無框線表格。 */
export interface ColumnsBlock extends BlockBase {
  type: 'columns';
  cols: Block[][];
  /** 各欄寬度比例（例如 [2,1]）。 */
  widths?: number[];
  /** 欄距（pt），預設 14。 */
  gap?: number;
}
/** 進階區塊：標題區（色塊＋大標＋副標）。 */
export interface HeroBlock extends BlockBase {
  type: 'hero';
  title: string;
  subtitle?: string;
  /** 色塊底色（預設暖橘）。 */
  fill?: string;
  /** 字色（預設白）。 */
  color?: string;
  size?: number;
}
/** 進階區塊：摘要數字列（幾張並排的數字卡）。 */
export interface StatsBlock extends BlockBase {
  type: 'stats';
  cards: { label: string; value: string }[];
  fill?: string;
  color?: string;
}
/** 進階區塊：稱讚（praise）或提示（hint）卡片，左側色條。 */
export interface CalloutBlock extends BlockBase {
  type: 'callout';
  tone: keyof typeof TONES;
  title?: string;
  text: string;
}
/** 個人回饋單的三個數字卡（5.42 B）：main 是橘底大字卡。說明文字換行不截斷。 */
export interface KpisBlock extends BlockBase {
  type: 'kpis';
  cards: { label: string; value: string; note?: string; main?: boolean }[];
}
/** 量表比例條（5.45 A）：各分數一段，段內寫百分比，上方圖例。 */
export interface StackBlock extends BlockBase {
  type: 'stack';
  segments: { label: string; count: number; color: string }[];
}
/** 開放題留言（5.45 A）：框成兩欄，太長的獨占一列；count > 1 標「× 次數」。 */
export interface QuotesBlock extends BlockBase {
  type: 'quotes';
  quotes: { text: string; count: number }[];
}
/** 票選公告版（5.45 B）的當選人大字卡：兩張一列。 */
export interface WinnersBlock extends BlockBase {
  type: 'winners';
  cards: { label: string; name: string; note: string }[];
}
/** 並排的填寫線（導師簽名、公布日期）。 */
export interface SignaturesBlock extends BlockBase {
  type: 'signatures';
  labels: string[];
}
export type Block = WinnersBlock | SignaturesBlock | StackBlock | QuotesBlock | KpisBlock | HeadingBlock | TextBlock | BulletsBlock | TableBlock | ImageBlock | PageBreakBlock | RuleBlock | ColumnsBlock | HeroBlock | StatsBlock | CalloutBlock | BarsBlock;

/** 頁面裝飾：背景色、頁框、頁首文字、Logo（每頁都畫）。 */
export interface PageDeco {
  background?: string;
  frame?: { color: string; width: number; rounded: boolean };
  headerText?: string;
  /** 有值時頁首改成左右兩端＋下方細線（個人回饋單的頁首列，5.42 B）。 */
  headerRight?: string;
  logo?: { png: Uint8Array; w: number; h: number };
}

export interface DocModel {
  blocks: Block[];
  footerText: string;
  /** 內文固定行高（pt）。 */
  lineH: number;
  page?: PageSetup;
  deco?: PageDeco;
  /** 檔案標題（PDF／Word 的文件屬性）。 */
  title?: string;
}

export const pageOf = (doc: DocModel): PageSetup => doc.page ?? A4_PORTRAIT;
export const contentWidth = (p: PageSetup): number => p.w - p.mx * 2;

/** 變數替換：`{姓名}`。變數名稱可以是中文（規則 `[^{}]+`，原型曾因只認 \w 出過錯）；沒有的變數換成空字串。 */
export function fillVars(text: string, vars: Record<string, string | number | undefined>): string {
  return text.replace(/\{([^{}]+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}

/**
 * 差距文字（#297）：兩個值先四捨五入到顯示位數再相減，表上的數字自己相減才對得起來；
 * 結果為 0 時顯示「+0.0」（不出現 -0.0，#152）。
 */
export function diffText(a: number, b: number, digits = 1): string {
  const r = (n: number) => Number(n.toFixed(digits));
  const s = (r(a) - r(b)).toFixed(digits);
  return Number(s) === 0 ? `+${(0).toFixed(digits)}` : (Number(s) > 0 ? '+' : '') + s;
}

/** 去掉表單檔名帶來的「(回覆)」「(Responses)」「(Form Responses 1)」「 - 表單回覆 1」與多餘空白（#144、#298）。 */
export function cleanTopic(topic: string): string {
  return topic
    .replace(/\s+-\s+(表單回覆|表單回應|form responses)\s*\d*\s*$/i, '')
    .replace(/\s*\((回覆|回應|responses|form responses \d*)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 填完變數後的標題整理：頭尾空白去掉；事項名稱本身已含「回饋單」時，不再重複結尾的「回饋單」（#144）。 */
export function tidyFilled(text: string): string {
  // 事項名稱以「回饋」結尾時，範本接上「回饋單」會變「回饋回饋單」
  const t = text.trim().replace(/回饋回饋單/g, '回饋單');
  return /回饋單.*回饋單$/.test(t) ? t.slice(0, -3) : t;
}

/**
 * 文字正規化（#302）：Windows 換行轉 `\n`、Tab 轉空白，去掉控制字元、`\uFFFE`／`\uFFFF` 與孤立的代理字元。
 * 輸出器各自的處理不一致（docx 套件會刪控制字元、PDF 會畫成空隙、缺字提示會列出看不見的字），所以在輸出入口統一走一次。
 */
export function normalizeText(s: string): string {
  return (
    s
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, ' ')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g, '')
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
  );
}

/** 整份文件的文字都走一次 normalizeText（不改原物件）。 */
export function normalizeDoc(doc: DocModel): DocModel {
  const n = normalizeText;
  const block = (b: Block): Block => {
    switch (b.type) {
      case 'heading':
      case 'text':
        return { ...b, text: n(b.text) };
      case 'bullets':
        return { ...b, items: b.items.map(n) };
      case 'table':
        return { ...b, header: b.header.map(n), rows: b.rows.map((r) => r.map(n)) };
      case 'hero':
        return { ...b, title: n(b.title), ...(b.subtitle !== undefined ? { subtitle: n(b.subtitle) } : {}) };
      case 'stats':
        return { ...b, cards: b.cards.map((c) => ({ label: n(c.label), value: n(c.value) })) };
      case 'callout':
        return { ...b, text: n(b.text), ...(b.title !== undefined ? { title: n(b.title) } : {}) };
      case 'winners':
        return { ...b, cards: b.cards.map((c) => ({ label: n(c.label), name: n(c.name), note: n(c.note) })) };
      case 'signatures':
        return { ...b, labels: b.labels.map(n) };
      case 'stack':
        return { ...b, segments: b.segments.map((x) => ({ ...x, label: n(x.label) })) };
      case 'quotes':
        return { ...b, quotes: b.quotes.map((x) => ({ ...x, text: n(x.text) })) };
      case 'kpis':
        return { ...b, cards: b.cards.map((c) => ({ ...c, label: n(c.label), value: n(c.value), ...(c.note !== undefined ? { note: n(c.note) } : {}) })) };
      case 'bars':
        return { ...b, rows: b.rows.map((r) => ({ ...r, label: n(r.label), text: n(r.text), ...(r.tag !== undefined ? { tag: n(r.tag) } : {}), ...(r.note !== undefined ? { note: n(r.note) } : {}) })), ...(b.legend !== undefined ? { legend: n(b.legend) } : {}) };
      case 'columns':
        return { ...b, cols: b.cols.map((c) => c.map(block)) };
      default:
        return b;
    }
  };
  const out: DocModel = { ...doc, blocks: doc.blocks.map(block), footerText: n(doc.footerText) };
  if (doc.title !== undefined) out.title = n(doc.title);
  if (doc.deco) {
    const { headerText, headerRight } = doc.deco;
    out.deco = { ...doc.deco, ...(headerText !== undefined ? { headerText: n(headerText) } : {}), ...(headerRight !== undefined ? { headerRight: n(headerRight) } : {}) };
  }
  return out;
}

/** 序列化成 JSON（圖片轉 base64）。文件模型存進設定檔、或日後預覽用。 */
export function serializeDoc(doc: DocModel): string {
  return JSON.stringify(doc, (_k, v: unknown) => (v instanceof Uint8Array ? { $png: toBase64(v) } : v));
}

export function parseDoc(json: string): DocModel {
  return JSON.parse(json, (_k, v: unknown) => {
    if (v && typeof v === 'object' && '$png' in v) return fromBase64((v as { $png: string }).$png);
    return v;
  }) as DocModel;
}

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** 進階區塊的固定尺寸（PDF 與 Word 共用，兩邊才排得一樣）。 */
export const GEO = { heroPad: 16, heroSubLh: 18, heroSubSize: 11, calloutPad: 10, calloutBar: 4, calloutSize: 11, calloutTitleLh: 18, statsH: 64, statsGap: 8, statsValueSize: 20, statsLabelSize: 10, textPad: 6, barRow: 20, barH: 9, barGap: 8, colGap: 14, frameInset: 18, cellPadX: 8, cellPadY: 3 };

/** 數字卡尺寸（PDF、Word、列印共用）：主卡寬度是其他卡的 1.6 倍。 */
export const KPI = { padX: 9, padY: 8, gap: 8, radius: 7, labelSize: 9, labelLh: 14, mainSize: 31, valueSize: 20, valueLh: 40, noteSize: 9, noteLh: 13, mainWeight: 1.6 };
export const kpiWidths = (cards: KpisBlock['cards'], w: number): number[] => {
  const weights = cards.map((c) => (c.main ? KPI.mainWeight : 1));
  const sum = weights.reduce((a, c) => a + c, 0) || 1;
  return weights.map((wt) => ((w - KPI.gap * (cards.length - 1)) * wt) / sum);
};
/** 頁首列（5.42 B）：字級、行高，以及基線與細線到內文頂端的距離。 */
export const RUN = { size: 9, lh: 14, ruleGap: 14, color: '#66554a', rule: '#ead9c3' };

/** 表格儲存格換行時的行高（PDF 與 Word 共用，#290）：單行時列高仍是 rowH，多行時列高 = 行數 × 行高 ＋ 上下留白。 */
export const cellLineH = (size: number): number => Math.round(size * 1.45);

/** 比例條與留言框的尺寸（PDF、Word、列印共用）。 */
export const STACK = { h: 22, gap: 1.5, size: 10, legendSize: 9, legendLh: 14, swatch: 8, legendGap: 12 };
export const QUOTE = { padX: 11, padY: 7, gap: 7, radius: 7, size: 10.5, lh: 16, countW: 30, edge: '#ead9c3' };
/** 一則留言框裡的文字（含引號）。 */
export const quoteText = (t: string): string => `「${t}」`;
export const quoteCount = (n: number): string => (n > 1 ? `× ${n}` : '');

/** 橘→灰→藍的五個色標，量表級數不是 5 時線性內插。 */
const SCALE_STOPS = ['#cf5f12', '#eaa06a', '#ddd5c8', '#7f9be3', '#2554d8'];
export function scaleColor(i: number, n: number): string {
  const t = n <= 1 ? 1 : (i / (n - 1)) * (SCALE_STOPS.length - 1);
  const lo = Math.floor(t);
  const hi = Math.min(SCALE_STOPS.length - 1, lo + 1);
  const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const a = rgb(SCALE_STOPS[lo]!),
    b = rgb(SCALE_STOPS[hi]!);
  return `#${a.map((v, k) => Math.round(v + (b[k]! - v) * (t - lo)).toString(16).padStart(2, '0')).join('')}`;
}
/** 色塊上的字色：深色底用白字。 */
export const inkOn = (hex: string): string => {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) as [number, number, number];
  return r * 0.299 + g * 0.587 + b * 0.114 < 140 ? '#ffffff' : '#33291f';
};

/**
 * 留言分列：兩則一列，太長的獨占一列。用字寬估算（中日韓算一個字寬、其他 0.55），
 * 三個輸出器才會分出一樣的列。
 */
export function quoteRows<T extends { text: string; count: number }>(items: T[], width: number): T[][] {
  const half = (width - QUOTE.gap) / 2 - QUOTE.padX * 2 - QUOTE.countW;
  const long = (t: string) => [...quoteText(t)].reduce((a, c) => a + (c.charCodeAt(0) < 0x2e80 ? 0.55 : 1), 0) * QUOTE.size > half || t.includes('\n');
  const rows: T[][] = [];
  let open: T[] | null = null;
  for (const it of items) {
    if (long(it.text)) rows.push([it]);
    else if (open) {
      open.push(it);
      open = null;
    } else rows.push((open = [it]));
  }
  return rows;
}

/** 留言框一列的估計高度（Word 與列印版用來判斷能不能整框放在同一頁）。 */
export function quoteRowEstimate(row: { text: string; count: number }[], width: number): number {
  const cw = row.length === 2 ? (width - QUOTE.gap) / 2 : width;
  const inner = cw - QUOTE.padX * 2 - QUOTE.countW;
  const lines = (t: string) => quoteText(t).split('\n').reduce((a, p) => a + Math.max(1, Math.ceil(([...p].reduce((x, c) => x + (c.charCodeAt(0) < 0x2e80 ? 0.55 : 1), 0) * QUOTE.size) / inner)), 0);
  return QUOTE.padY * 2 + Math.max(...row.map((it) => lines(it.text))) * QUOTE.lh;
}

/** 當選人大字卡與填寫線的尺寸（PDF、Word、列印共用）。 */
export const WINNER = { padX: 10, padY: 9, gap: 8, radius: 7, labelSize: 9.5, labelLh: 14, nameSize: 28, nameLh: 38, noteSize: 9.5, noteLh: 14, fill: '#ffecd2' };
export const SIGN = { gap: 30, lh: 16, size: 10, lineGap: 5 };
export const TAG = { color: '#2f6f55', size: 9, gap: 5 };
/** 大字卡分列：兩張一列，只有一張時佔整列。 */
export const winnerRows = <T,>(cards: T[]): T[][] => Array.from({ length: Math.ceil(cards.length / 2) }, (_, i) => cards.slice(i * 2, i * 2 + 2));

export const TONES = {
  praise: { fill: '#e3f3e6', bar: '#2f8f4e', ink: '#1d5c33' },
  hint: { fill: '#fff1d6', bar: '#c98512', ink: '#7a4f00' },
  // 5.42 B：沒有明顯左色條（條色同底色）的三種框
  quote: { fill: '#fbf5ea', bar: '#fbf5ea', ink: '#33291f' },
  teacher: { fill: '#e1f1e8', bar: '#e1f1e8', ink: '#2f6f55' },
  next: { fill: '#ffecd2', bar: '#ffecd2', ink: '#a84f00' },
} as const;
export const HERO_FILL = '#a84f00';

const eachBlock = (blocks: Block[], fn: (b: Block) => void): void => {
  for (const b of blocks) {
    fn(b);
    if (b.type === 'columns') b.cols.forEach((c) => eachBlock(c, fn));
  }
};

/** 收集各字重實際用到的字元（粗體：標題、表頭、強調列、進階區塊的大字；其餘一般字重），給字型子集化用。 */
export function collectChars(doc: DocModel): { regular: string; bold: string } {
  const reg = new Set('•｜第頁，共 0123456789'),
    // 粗體字集不可為空（子集化空字集會失敗）：編輯器的文件可能完全沒有標題或表格
    bol = new Set<string>('0123456789');
  const add = (set: Set<string>, t?: string) => {
    if (t) for (const c of t) set.add(c);
  };
  add(reg, doc.footerText);
  add(reg, doc.deco?.headerText);
  add(reg, doc.deco?.headerRight);
  eachBlock(doc.blocks, (b) => {
    if (b.type === 'heading') add(bol, b.text);
    else if (b.type === 'text') add(reg, b.text);
    else if (b.type === 'bullets') b.items.forEach((t) => add(reg, t));
    else if (b.type === 'table') {
      b.header.forEach((t) => add(bol, t));
      b.rows.forEach((r, ri) => r.forEach((t, i) => add(b.emphasisRows?.includes(ri) || b.marks?.[ri]?.[i] === 'best' ? bol : reg, t)));
    } else if (b.type === 'hero') {
      add(bol, b.title);
      add(reg, b.subtitle);
    } else if (b.type === 'stats') b.cards.forEach((it) => (add(bol, it.value), add(reg, it.label)));
    else if (b.type === 'kpis') b.cards.forEach((it) => (add(bol, it.value), add(reg, it.label), add(reg, it.note)));
    else if (b.type === 'winners') b.cards.forEach((c) => (add(reg, c.label), add(bol, c.name), add(reg, c.note)));
    else if (b.type === 'signatures') b.labels.forEach((t) => add(reg, t));
    else if (b.type === 'stack') b.segments.forEach((x) => (add(reg, x.label), add(bol, '%')));
    else if (b.type === 'quotes') b.quotes.forEach((x) => (add(reg, quoteText(x.text)), add(bol, quoteCount(x.count))));
    else if (b.type === 'bars') {
      add(reg, b.legend ?? '');
      b.rows.forEach((r) => (add(reg, r.label), add(bol, r.text), add(bol, r.note ?? ''), add(bol, r.tag)));
    }
    else if (b.type === 'callout') {
      add(bol, b.title);
      add(reg, b.text);
    }
  });
  return { regular: [...reg].join(''), bold: [...bol].join('') };
}
