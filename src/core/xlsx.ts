import type { Cell } from './text';
import type { RowSource } from './table';

/**
 * xlsx 唯讀解析的薄封裝：用 fflate 解 zip（延遲載入，硬規則 9），
 * 自己讀 sharedStrings、styles（判斷日期格式）與各工作表的儲存格值。
 * 只讀「值」：公式取快取的計算結果、日期取 Date（以 UTC 牆上時間表示）。
 * 不讀樣式、合併儲存格、圖表。xlsx 輸出另案處理。
 */
export function xlsxSource(data: ArrayBuffer | Uint8Array): RowSource {
  return {
    async sheets() {
      const { unzipSync, strFromU8 } = await import('fflate');
      const files = unzipSync(data instanceof Uint8Array ? data : new Uint8Array(data));
      const text = (path: string): string | null => {
        const f = files[path];
        return f ? strFromU8(f) : null;
      };
      return parseXlsxParts({
        workbook: text('xl/workbook.xml'),
        rels: text('xl/_rels/workbook.xml.rels'),
        sharedStrings: text('xl/sharedStrings.xml'),
        styles: text('xl/styles.xml'),
        sheet: (target) => text(target),
      });
    },
  };
}

export interface XlsxParts {
  workbook: string | null;
  rels: string | null;
  sharedStrings: string | null;
  styles: string | null;
  /** 取工作表 XML；path 為 zip 內完整路徑，如 xl/worksheets/sheet1.xml。 */
  sheet: (path: string) => string | null;
}

const XML_ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

/** XML 實體一次解碼（Issue #253）：分多次取代會把「&#38;amp;」多解一層，字面上的「&amp;」變成「&」。 */
export function decodeXml(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (whole, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return XML_ENTITIES[e] ?? whole;
  });
}

/** 屬性的正規表示式依名稱快取：每個儲存格要讀好幾個屬性，每次重新編譯很浪費（Issue #265）。 */
const ATTR_RE = new Map<string, RegExp>();

function attr(tag: string, name: string): string | null {
  let re = ATTR_RE.get(name);
  if (!re) ATTR_RE.set(name, (re = new RegExp(`(?:^|\\s)${name}="([^"]*)"`)));
  const m = re.exec(tag);
  return m ? decodeXml(m[1] as string) : null;
}

/**
 * OOXML 字串的 _xHHHH_ 跳脫（Issue #383）：Excel 把歸位字元等寫成 _x000D_；
 * 字面上的 _x000D_ 則寫成 _x005F_x000D_，一次取代就能還原。換行統一成 \n。
 */
function decodeOoxml(s: string): string {
  if (!s.includes('_x')) return s;
  return s.replace(/_x([0-9a-f]{4})_/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))).replace(/\r\n?/g, '\n');
}

/** 取 <t>…</t> 的文字（含富文字多段），略過注音 <rPh>。 */
function textOf(xml: string): string {
  const noPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of noPhonetic.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)) out += decodeOoxml(decodeXml(m[1] ?? ''));
  return out;
}

function parseSharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textOf(m[1] ?? ''));
}

const BUILTIN_DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

function isDateFormat(code: string): boolean {
  const stripped = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '');
  return /[ymdhs]/i.test(stripped);
}

/** 回傳每個 cellXfs 索引是否為日期格式。 */
function parseDateStyles(xml: string | null): boolean[] {
  if (!xml) return [];
  const custom = new Map<number, string>();
  for (const m of xml.matchAll(/<numFmt\b([^>]*?)\/?>/g)) {
    const id = attr(m[1] ?? '', 'numFmtId');
    const code = attr(m[1] ?? '', 'formatCode');
    if (id !== null && code !== null) custom.set(Number(id), code);
  }
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (!xfs) return [];
  return [...(xfs[1] ?? '').matchAll(/<xf\b([^>]*?)\/?>/g)].map((m) => {
    const id = Number(attr(m[1] ?? '', 'numFmtId') ?? 0);
    const code = custom.get(id);
    return code !== undefined ? isDateFormat(code) : BUILTIN_DATE_IDS.has(id);
  });
}

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function rowIndex(ref: string): number {
  return Number(/\d+/.exec(ref)?.[0] ?? 1) - 1;
}

export function serialToDate(serial: number, date1904: boolean): Date {
  const base = date1904 ? 24107 : 25569;
  return new Date(Math.round((serial - base) * 86400000));
}

function parseSheet(xml: string, shared: string[], dateStyles: boolean[], date1904: boolean): Cell[][] {
  const rows: Cell[][] = [];
  // r 屬性（列、儲存格）是選用的（Issue #383）：省略時接在前一個之後
  let curRow = -1;
  let curCol = -1;
  for (const m of xml.matchAll(/<row\b([^>]*)>|<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    if (m[1] !== undefined) {
      const n = attr(m[1], 'r');
      curRow = n !== null ? Number(n) - 1 : curRow + 1;
      curCol = -1;
      continue;
    }
    const tag = m[2] ?? '';
    const body = m[3] ?? '';
    const ref = attr(tag, 'r');
    const type = attr(tag, 't');
    const style = Number(attr(tag, 's') ?? 0);
    const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
    let value: Cell = null;
    if (type === 'inlineStr') value = textOf(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
    else if (v !== undefined) {
      const raw = decodeXml(v);
      if (type === 's') value = shared[Number(raw)] ?? null;
      else if (type === 'str') value = decodeOoxml(raw);
      else if (type === 'b') value = raw === '1';
      else if (type === 'e') value = null;
      else if (type === 'd') value = new Date(raw.endsWith('Z') ? raw : raw + 'Z');
      else {
        const n = Number(raw);
        value = Number.isFinite(n) ? (dateStyles[style] ? serialToDate(n, date1904) : n) : null;
      }
    }
    curRow = ref !== null ? rowIndex(ref) : Math.max(curRow, 0);
    curCol = ref !== null ? colIndex(ref) : curCol + 1;
    const row = (rows[curRow] ??= []);
    row[curCol] = value;
  }
  for (let i = 0; i < rows.length; i++) {
    const row = (rows[i] ??= []);
    for (let j = 0; j < row.length; j++) row[j] ??= null;
  }
  return rows;
}

/** 純文字層的解析（不碰 zip），方便單元測試。 */
export function parseXlsxParts(parts: XlsxParts): { name: string; rows: Cell[][] }[] {
  if (!parts.workbook) return [];
  const shared = parseSharedStrings(parts.sharedStrings);
  const dateStyles = parseDateStyles(parts.styles);
  const date1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(parts.workbook);
  const targets = new Map<string, string>();
  for (const m of (parts.rels ?? '').matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const id = attr(m[1] ?? '', 'Id');
    const target = attr(m[1] ?? '', 'Target');
    if (id !== null && target !== null) targets.set(id, target);
  }
  const out: { name: string; rows: Cell[][] }[] = [];
  let n = 0;
  for (const m of parts.workbook.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    n++;
    const tag = m[1] ?? '';
    const name = attr(tag, 'name') ?? `Sheet${n}`;
    const rid = attr(tag, 'r:id');
    const target = rid !== null ? targets.get(rid) : undefined;
    const path = target ? (target.startsWith('/') ? target.slice(1) : `xl/${target}`) : `xl/worksheets/sheet${n}.xml`;
    const xml = parts.sheet(path);
    out.push({ name, rows: xml ? parseSheet(xml, shared, dateStyles, date1904) : [] });
  }
  return out;
}
