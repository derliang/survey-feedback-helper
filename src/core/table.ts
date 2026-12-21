import { type Cell, cellText, isBlankCell, parseNumber, parseTimestamp } from './text';

/** 資料表：第一列標題，其餘為資料列。csv、xlsx、Google 試算表都先轉成這個形狀。 */
export interface Table {
  headers: string[];
  rows: Cell[][];
  /** 讀檔時排除的底部統計列（「合計」「平均」…，依原檔由上到下）；沒有排除時不設（Issue #367）。 */
  dropped?: string[];
}

/** 讀檔介面：xlsx 與 Google 試算表的讀取器只要產生「已解析的列」即可。 */
export interface RowSource {
  /** 一個檔案可能有多個工作表。 */
  sheets(): Promise<{ name: string; rows: Cell[][] }[]>;
}

/** RFC 4180 的 csv 解析：支援 BOM、引號內逗號與換行、"" 跳脫、CRLF。 */
export function parseCsv(text: string, delimiter = ','): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  /** 剛結束引號欄位：到分隔符之前的空白略過（`"b,c" , d`）。 */
  let afterQuote = false;
  let touched = false;
  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = '';
    touched = false;
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else field += ch;
    } else if (ch === '"' && field.trim() === '' && !afterQuote) {
      // 分隔逗號後面習慣加空白（`a, "b,c"`）：引號前的空白不算內容，照樣進入引號模式（Issue #254）
      field = '';
      inQuotes = true;
      touched = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
      afterQuote = false;
      touched = true;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      afterQuote = false;
      endRow();
    } else if (afterQuote && (ch === ' ' || ch === '\t')) {
      touched = true;
    } else {
      afterQuote = false;
      field += ch;
      touched = true;
    }
  }
  if (touched || field !== '' || row.length > 0) endRow();
  return rows;
}

/** 0 起算的欄序轉成試算表欄字母（0→A、26→AA）。 */
export function columnLetter(i: number): string {
  let n = i;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

function filledCount(r: readonly Cell[]): number {
  return r.filter((c) => !isBlankCell(c)).length;
}

/** 像回覆內容的格子（數字、日期或時間）：真正的欄名列不會有這種格子。 */
function looksLikeValue(c: Cell | undefined): boolean {
  if (typeof c === 'number' || c instanceof Date) return true;
  return parseNumber(c) !== null || parseTimestamp(c) !== null;
}

/**
 * 欄名列偵測（Issue #209）：老師常在表格上方加標題文字（只有一兩格有字，而且在最左邊）。
 * 第一個非空白列只有最左兩格內有字、又不到前 10 列最大值的一半時，改取之後第一個達到六成的列當欄名；
 * 但那一列若含數字或時間（多半是第一筆回覆），就維持原樣——那是「欄名列尾端空白」（#124），不是標題文字（Issue #250）。
 */
function detectHeaderRow(raw: readonly (readonly Cell[])[], first: number): number {
  const window = raw.slice(first, first + 10);
  const max = Math.max(...window.map(filledCount));
  const top = raw[first] as readonly Cell[];
  const filled = filledCount(top);
  const onlyLeft = top.every((c, i) => i < 2 || isBlankCell(c));
  if (filled > 2 || !onlyLeft || filled * 2 >= max) return first;
  const idx = window.findIndex((r) => filledCount(r) >= max * 0.6);
  if (idx < 0) return first;
  const cand = window[idx] as readonly Cell[];
  return cand.some(looksLikeValue) ? first : first + idx;
}

const SUMMARY_LABEL = /^(平均|合計|總計|小計|總平均|平均值|總和|average|avg|mean|total|sum|subtotal)[:：]?$/i;

/**
 * 老師自己加在表格最下面的統計列：第一個有字的格子（在最左兩欄）是「平均／合計／Total…」，
 * 其他有字的格子都是數字（Issue #367）。回傳那個標籤；不是就回傳 null。
 */
function summaryLabel(r: readonly Cell[]): string | null {
  const first = r.findIndex((c) => !isBlankCell(c));
  if (first < 0 || first > 1) return null;
  const label = cellText(r[first]);
  if (!SUMMARY_LABEL.test(label)) return null;
  return r.every((c, i) => i === first || isBlankCell(c) || parseNumber(c) !== null) ? label : null;
}

/**
 * 把列陣列整理成資料表：第一個非空白列當標題，資料列補齊到標題長度，
 * 整列空白的資料列略過。標題重複時保留（對應時會依序取用）。
 */
export function tableFromRows(raw: readonly (readonly Cell[])[]): Table {
  let first = raw.findIndex((r) => r.some((c) => !isBlankCell(c)));
  if (first < 0) return { headers: [], rows: [] };
  first = detectHeaderRow(raw, first);
  const headers = (raw[first] as readonly Cell[]).map(cellText);
  // 尾端沒有欄名的欄：整欄空白才略過；資料列有值就保留，給預設欄名請老師在欄位對應確認（Issue #124）
  const titleSkipped = first > raw.findIndex((r) => r.some((c) => !isBlankCell(c)));
  let body = raw.slice(first + 1);
  // 最下面「平均／合計」類統計列排除（Issue #367）：一般回應檔要求標籤在最左兩欄、其他格都是數字；
  // 上方有標題文字的整理過表格（#209）沿用較寬的規則：任一格是統計標籤就算
  const dropped: string[] = [];
  while (body.length > 0) {
    const lastRow = body[body.length - 1] as readonly Cell[];
    if (!lastRow.some((c) => !isBlankCell(c))) {
      body = body.slice(0, -1);
      continue;
    }
    const loose = titleSkipped ? lastRow.find((c) => typeof c === 'string' && SUMMARY_LABEL.test(c.trim())) : undefined;
    const label = summaryLabel(lastRow) ?? (loose === undefined ? null : cellText(loose));
    if (label === null) break;
    dropped.unshift(label);
    body = body.slice(0, -1);
  }
  const lastFilled = body.reduce((m, r) => {
    for (let i = r.length - 1; i > m; i--) if (!isBlankCell(r[i])) return i;
    return m;
  }, -1);
  let lastNamed = headers.length - 1;
  while (lastNamed >= 0 && headers[lastNamed] === '') lastNamed--;
  headers.length = Math.max(lastNamed, lastFilled) + 1;
  for (let i = lastNamed + 1; i < headers.length; i++) headers[i] = `未命名欄 ${columnLetter(i)}`;
  const rows: Cell[][] = [];
  for (const r of body) {
    if (!r.some((c) => !isBlankCell(c))) continue;
    const padded: Cell[] = headers.map((_, i) => {
      const c = r[i] ?? null;
      return typeof c === 'string' ? c.trim() : c;
    });
    rows.push(padded);
  }
  return dropped.length > 0 ? { headers, rows, dropped } : { headers, rows };
}

export function tableFromCsv(text: string, delimiter = ','): Table {
  return tableFromRows(parseCsv(text, delimiter));
}
