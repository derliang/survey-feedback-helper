// xlsx 輸出：自寫（fflate 打包 zip）。沒有用 ExcelJS，原因見 docs/decisions/2026-11-01-xlsx輸出與分支保護.md。
// 支援：多工作表、欄寬、凍結列、列印標題列、固定幾種儲存格樣式（標題、表頭、文字、數字 0.0、強調列、百分比 0%）；文字用內嵌字串。
import { zipSync, strToU8 } from 'fflate';
import { normalizeText } from './model';
import { seatCell } from './seatcell';
import { classSummaryColumns, LOW_SAMPLE_NOTE, type ClassSummaryInput } from './templates';

export type XStyle = 'title' | 'sub' | 'header' | 'text' | 'num' | 'int' | 'boldNum' | 'emphText' | 'emphNum' | 'pct' | 'textAlt' | 'numAlt' | 'intAlt' | 'pctAlt' | 'boldNumAlt' | 'h1' | 'headerLight';
export type XValue = string | number | null;
export type XCell = XValue | { v: XValue; s: XStyle };

export interface XSheet {
  name: string;
  rows: XCell[][];
  /** 欄寬（字元數）。 */
  colWidths?: number[];
  /** 從上面凍結幾列（表頭）。 */
  freezeRows?: number;
  /** 從左邊凍結幾欄（到姓名欄為止）。 */
  freezeCols?: number;
  /** 列印時每頁重複的列（1 起算，含頭尾），例如 [3, 3]（#306）。 */
  printTitleRows?: [number, number];
  /** 資料表範圍：表頭在第幾列（1 起算）、下面幾列是資料。資料列加框線與斑馬紋。 */
  table?: { head: number; rows: number };
  /** 加原生資料橫條的欄（0 起算），範圍是資料表的資料列。 */
  dataBars?: { col: number; min: number; max: number }[];
  /** 資料列的列高（pt），簽到單要留手寫空間。 */
  dataRowHeight?: number;
  /** 直式列印（預設橫式）。 */
  portrait?: boolean;
  /** 有給就加頁尾：左邊是這段文字，右邊是「第 n／N 頁」。 */
  footerLeft?: string;
}

/**
 * 把「第 1 列是表頭」的工作表加上標題列與說明列（5.45 C）：第 1 列「問卷名稱＋表名」、
 * 第 2 列筆數與日期、第 3 列表頭；凍結到表頭列，表頭每頁重複。
 */
export function titledSheets(sheets: XSheet[], title: string, sub: string): XSheet[] {
  return sheets.map((sh) => ({
    ...sh,
    rows: [[{ v: `${title}\u3000${sh.name}`, s: 'title' }], [{ v: sub, s: 'sub' }], ...sh.rows],
    freezeRows: 3,
    printTitleRows: [3, 3],
    table: { head: 3, rows: sh.table?.rows ?? sh.rows.length - 1 },
  }));
}

// styles.xml 的 cellXfs 順序 = 這個陣列順序（0 = 預設）；*Alt 是斑馬紋底色版本
const STYLE_INDEX: Record<XStyle, number> = { title: 1, header: 2, text: 3, num: 4, emphText: 5, emphNum: 6, pct: 7, sub: 8, int: 9, boldNum: 10, textAlt: 11, numAlt: 12, intAlt: 13, pctAlt: 14, boldNumAlt: 15, h1: 16, headerLight: 17 };
const ALT: Partial<Record<XStyle, XStyle>> = { text: 'textAlt', num: 'numAlt', int: 'intAlt', pct: 'pctAlt', boldNum: 'boldNumAlt' };

const xf = (numFmt: number, font: number, fill: number, border: number, align = ''): string =>
  `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : '/>'}`;
const MID = 'vertical="center"';
const CENTER = 'horizontal="center" vertical="center"';
/** 一般與斑馬紋各一組：文字、0.0、一般數字、百分比、粗體 0.0。 */
const bodyXfs = (fill: number): string[] => [xf(0, 0, fill, 1, `${MID} wrapText="1"`), xf(164, 0, fill, 1, CENTER), xf(0, 0, fill, 1, CENTER), xf(9, 0, fill, 1, CENTER), xf(164, 3, fill, 1, CENTER)];
const [text, num, int, pct, boldNum] = bodyXfs(0);
const CELL_XFS = [
  xf(0, 0, 0, 0),
  xf(0, 1, 0, 0),
  xf(0, 2, 2, 1, `${CENTER} wrapText="1"`),
  text,
  num,
  xf(0, 3, 3, 1, MID),
  xf(164, 3, 3, 1, CENTER),
  pct,
  xf(0, 4, 0, 0),
  int,
  boldNum,
  ...bodyXfs(4),
  xf(0, 5, 0, 0),
  xf(0, 3, 3, 1, `${MID} wrapText="1"`),
];

// 暖色主題（DESIGN 5.45 C），顏色取自模擬頁 改版-Excel版面
const solid = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
const font = (size: number, extra = '') => `<font>${extra}<sz val="${size}"/><name val="Microsoft JhengHei"/><family val="2"/></font>`;
const side = (name: string) => `<${name} style="thin"><color rgb="FFE4D8C8"/></${name}>`;
const BAR_COLOR = 'FFCFD9F6';

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts>
<fonts count="6">${font(11)}${font(14, '<b/><color rgb="FFA84F00"/>')}${font(11, '<b/><color rgb="FFFFFFFF"/>')}${font(11, '<b/>')}${font(11, '<color rgb="FF66554A"/>')}${font(20, '<b/>')}</fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${solid('A84F00')}${solid('FFECD2')}${solid('FAF5EC')}</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${CELL_XFS.length}">${CELL_XFS.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const esc = (s: string) =>
  normalizeText(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** 欄號轉字母：0 → A、26 → AA。 */
export function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** 截到最多 n 個 UTF-16 單位，不切斷代理對（表情符號等，#303）。 */
const cut = (s: string, n: number): string => {
  const t = s.slice(0, n);
  return /[\uD800-\uDBFF]$/.test(t) ? t.slice(0, -1) : t;
};

/** 工作表名稱：最多 31 字、不可含 []:*?/\、不可以單引號開頭或結尾、不可為保留字 History、不可重複（同名加序號）。 */
export function safeSheetName(name: string, used: Set<string>): string {
  let base = cut(name.replace(/[[\]:*?/\\]/g, '_').replace(/^[\s']+|[\s']+$/g, '') || '工作表', 31).replace(/'+$/, '');
  if (base.toLowerCase() === 'history') base = `${base}_`;
  let out = base,
    n = 2;
  while (used.has(out.toLowerCase())) {
    const suffix = ` (${n++})`;
    out = cut(base, 31 - suffix.length) + suffix;
  }
  used.add(out.toLowerCase());
  return out;
}

function sheetXml(sh: XSheet): string {
  const rows = sh.rows
    .map((row, r) => {
      const cells = row
        .map((c, ci) => {
          let cell: { v: XValue; s?: XStyle } = c !== null && typeof c === 'object' ? c : { v: c };
          const data = sh.table ? r - sh.table.head : -1;
          if (data >= 0 && data < sh.table!.rows) {
            const s = cell.s ?? (typeof cell.v === 'number' ? 'int' : 'text');
            cell = { v: cell.v, s: data % 2 === 1 ? (ALT[s] ?? s) : s };
          }
          const ref = `${colName(ci)}${r + 1}`;
          const style = cell.s ? ` s="${STYLE_INDEX[cell.s]}"` : '';
          if (cell.v === null || cell.v === undefined || cell.v === '') return style ? `<c r="${ref}"${style}/>` : '';
          if (typeof cell.v === 'number') return Number.isFinite(cell.v) ? `<c r="${ref}"${style}><v>${cell.v}</v></c>` : `<c r="${ref}"${style}/>`;
          return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(cell.v)}</t></is></c>`;
        })
        .join('');
      const ht = sh.dataRowHeight && sh.table && r >= sh.table.head && r < sh.table.head + sh.table.rows ? ` ht="${sh.dataRowHeight}" customHeight="1"` : '';
      return `<row r="${r + 1}"${ht}>${cells}</row>`;
    })
    .join('');
  const cols = sh.colWidths?.length
    ? `<cols>${sh.colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : '';
  const x = sh.freezeCols ?? 0;
  const y = sh.freezeRows ?? 0;
  const active = x && y ? 'bottomRight' : y ? 'bottomLeft' : 'topRight';
  const freeze =
    x || y
      ? `<sheetViews><sheetView workbookViewId="0"><pane${x ? ` xSplit="${x}"` : ''}${y ? ` ySplit="${y}"` : ''} topLeftCell="${colName(x)}${y + 1}" activePane="${active}" state="frozen"/></sheetView></sheetViews>`
      : '';
  const bars = (sh.table?.rows ? (sh.dataBars ?? []) : [])
    .map((b, i) => {
      const col = colName(b.col);
      return `<conditionalFormatting sqref="${col}${sh.table!.head + 1}:${col}${sh.table!.head + sh.table!.rows}"><cfRule type="dataBar" priority="${i + 1}"><dataBar minLength="0" maxLength="100"><cfvo type="num" val="${b.min}"/><cfvo type="num" val="${b.max}"/><color rgb="${BAR_COLOR}"/></dataBar></cfRule></conditionalFormatting>`;
    })
    .join('');
  // 頁尾文字裡的 & 是控制碼的開頭，要寫成 &&
  const footer = sh.footerLeft === undefined ? '' : `<headerFooter><oddFooter>${esc(`&L${sh.footerLeft.replace(/&/g, '&&')}&R第 &P／&N 頁`)}</oddFooter></headerFooter>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${freeze}${cols}<sheetData>${rows}</sheetData>${bars}<pageSetup paperSize="9" orientation="${sh.portrait ? 'portrait' : 'landscape'}" fitToWidth="1" fitToHeight="0"/>${footer}</worksheet>`;
}

/** 列印標題列（每頁重複的表頭）：workbook.xml 的 _xlnm.Print_Titles 定義名稱；工作表名稱中的單引號要變兩個。 */
function printTitles(sheets: XSheet[], names: string[]): string {
  const defs = sheets
    .map((s, i) => (s.printTitleRows ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${esc(`'${names[i]!.replace(/'/g, "''")}'!$${s.printTitleRows[0]}:$${s.printTitleRows[1]}`)}</definedName>` : ''))
    .join('');
  return defs ? `<definedNames>${defs}</definedNames>` : '';
}

/** 組出 xlsx 檔（Uint8Array）。 */
export function buildXlsx(sheets: XSheet[]): Uint8Array {
  if (sheets.length === 0) throw new Error('至少要有一個工作表');
  const used = new Set<string>();
  const names = sheets.map((s) => safeSheetName(s.name, used));
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}</Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
        .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets>${printTitles(sheets, names)}</workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(STYLES_XML),
  };
  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s));
  });
  return zipSync(files, { level: 6 });
}

/** 班級回饋的 xlsx：班級總表、逐題統計、留言（數字存成數字，可再計算；平均列強調）。欄位與 Word／PDF 共用 classSummaryColumns（#294）。 */
export function classSummaryXlsx(inp: ClassSummaryInput): Uint8Array {
  const n = (v: number | null): XCell => ({ v, s: 'num' });
  const en = (v: number | null): XCell => ({ v, s: 'emphNum' });
  const th = (header: string[]): XCell[] => header.map((v) => ({ v, s: 'header' }));
  const { header, mixed, withN, lowAny } = classSummaryColumns(inp);
  const max = inp.scaleMax ?? 10;
  const people = inp.students.length;
  const lead = mixed ? 1 : 0;
  const overall = inp.classOverall === null ? [] : [`班級總平均 ${inp.classOverall.toFixed(1)}`];
  const sub = [...(inp.responses === undefined ? [] : [`${inp.responses} 筆回覆`]), `${people} 人`, ...overall, ...(inp.date ? [`產生日期 ${inp.date}`] : [])].join(' · ');
  const topic = [inp.className, inp.topic].filter(Boolean).join(' ');
  const head = (title: string): XCell[][] => [[{ v: title, s: 'title' }], [{ v: sub, s: 'sub' }]];
  const fixed = { freezeRows: 3, printTitleRows: [3, 3] as [number, number] };

  const total: XSheet = {
    name: '班級總表',
    rows: [
      ...head(`${topic}\u3000班級總表`),
      th(header),
      ...inp.students.map((s): XCell[] => [
        ...(mixed ? [s.class ?? ''] : []),
        seatCell(s.seat),
        s.name,
        ...s.values.map(n),
        { v: s.mean, s: 'boldNum' },
        ...(withN ? [s.raters === undefined ? '' : s.lowSample ? `${s.raters}＊` : s.raters] : []),
      ]),
      [...(mixed ? [{ v: '', s: 'emphText' as const }] : []), { v: '', s: 'emphText' }, { v: '班級平均', s: 'emphText' }, ...inp.classMeans.map(en), en(inp.classOverall), ...(withN ? [{ v: '', s: 'emphText' as const }] : [])],
      ...(lowAny ? [[], [LOW_SAMPLE_NOTE]] : []),
    ],
    colWidths: [...(mixed ? [10] : []), 8, 14, ...inp.items.map(() => 14), 10, ...(withN ? [10] : [])],
    freezeCols: lead + 2,
    table: { head: 3, rows: people },
    dataBars: inp.items.map((_, i) => ({ col: lead + 2 + i, min: 0, max })),
    ...fixed,
  };

  const stats: XSheet = {
    name: '逐題統計',
    rows: [
      ...head(`${topic}\u3000逐題統計`),
      th(['項目', '班級平均', '最高', '最低']),
      ...inp.items.map((label, i): XCell[] => {
        const got = inp.students.map((s) => s.values[i]).filter((v): v is number => typeof v === 'number');
        return [label, n(inp.classMeans[i] ?? null), n(got.length ? Math.max(...got) : null), n(got.length ? Math.min(...got) : null)];
      }),
    ],
    colWidths: [32, 14, 14, 14],
    table: { head: 3, rows: inp.items.length },
    dataBars: [1, 2, 3].map((col) => ({ col, min: 0, max })),
    ...fixed,
  };

  const comments = inp.comments ?? [];
  const notes: XSheet = {
    name: '留言',
    rows: [
      ...head(`${topic}\u3000留言`),
      th([...(mixed ? ['班級'] : []), '座號', '姓名', '留言']),
      ...comments.map((c): XCell[] => [...(mixed ? [c.class ?? ''] : []), seatCell(c.seat), c.name, c.text]),
    ],
    colWidths: [...(mixed ? [10] : []), 8, 14, 80],
    freezeCols: lead + 2,
    table: { head: 3, rows: comments.length },
    ...fixed,
  };
  return buildXlsx([total, stats, notes]);
}
