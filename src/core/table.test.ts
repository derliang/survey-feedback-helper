import { describe, expect, it } from 'vitest';
import { parseCsv, tableFromCsv, tableFromRows } from './table';
import { xlsxSource, parseXlsxParts, decodeXml, serialToDate } from './xlsx';
import { FIXTURE_XLSX_BASE64 } from './xlsx.fixture';
import { cellText, isDayFirstColumn, normalizeSeat, normalizeName, parseNumber, parseTimestamp, round1, diceSimilarity, levenshtein } from './text';

describe('parseCsv', () => {
  it('處理引號內逗號、換行與跳脫的雙引號', () => {
    expect(parseCsv('a,b\n"x,1","line1\nline2"\n"he said ""hi""",z')).toEqual([
      ['a', 'b'],
      ['x,1', 'line1\nline2'],
      ['he said "hi"', 'z'],
    ]);
  });
  it('BOM、CRLF、結尾換行不產生空列', () => {
    expect(parseCsv('﻿a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
  it('空字串得到空陣列；保留空欄位', () => {
    expect(parseCsv('')).toEqual([]);
  });
  it('分隔逗號後有空白時，引號照樣有效（Issue #254）', () => {
    expect(parseCsv('a, "b,c", d')).toEqual([['a', 'b,c', ' d']]);
    expect(parseCsv('a, "b,c" ,d\n')).toEqual([['a', 'b,c', 'd']]);
    expect(tableFromCsv('x,y,z\na, "b,c", d').rows).toEqual([['a', 'b,c', 'd']]);
    // 欄位中間的引號仍是內容
    expect(parseCsv('a,b "c" d')).toEqual([['a', 'b "c" d']]);
    expect(parseCsv('a,,c')).toEqual([['a', '', 'c']]);
  });
  it('最後一列沒有換行也要收進來', () => {
    expect(parseCsv('a\nb')).toEqual([['a'], ['b']]);
  });
});

describe('tableFromRows', () => {
  it('第一個非空白列當標題，略過空白列，資料補齊並去頭尾空白', () => {
    const t = tableFromRows([[], ['姓名', '分數', ''], [' 王小明 ', 8], [null, null], ['李小華']]);
    expect(t.headers).toEqual(['姓名', '分數']);
    expect(t.rows).toEqual([
      ['王小明', 8],
      ['李小華', null],
    ]);
  });
  it('全空輸入得到空表（空表邊界）', () => {
    expect(tableFromRows([])).toEqual({ headers: [], rows: [] });
    expect(tableFromRows([[null, ''], []])).toEqual({ headers: [], rows: [] });
  });
  it('只有標題沒有資料', () => {
    expect(tableFromCsv('a,b\n')).toEqual({ headers: ['a', 'b'], rows: [] });
  });
});

describe('xlsx 讀取（ExcelJS 產生的虛構檔）', () => {
  const bytes = Uint8Array.from(Buffer.from(FIXTURE_XLSX_BASE64, 'base64'));
  it('讀出工作表名稱（含需跳脫的字元）', async () => {
    const sheets = await xlsxSource(bytes).sheets();
    expect(sheets.map((s) => s.name)).toEqual(['回覆 & 資料', '第二頁']);
  });
  it('字串、日期、數字、小數、布林、公式結果與空格都對', async () => {
    const t = tableFromRows((await xlsxSource(bytes).sheets())[0]!.rows);
    expect(t.headers).toEqual(['時間戳記', '我的名字', '分數（0～10）：', '備註', '已讀']);
    expect(t.rows).toHaveLength(3);
    const [a, b, c] = t.rows;
    expect((a?.[0] as Date).toISOString()).toBe('2026-10-12T14:03:45.000Z');
    expect(a?.slice(1)).toEqual(['王小明', 8, '很好 <讚> & "棒"', true]);
    expect(b?.slice(1)).toEqual(['李小華', 7.5, null, false]);
    expect(c).toEqual([null, '陳大文', 9, '末列', null]);
  });
  it('第二個工作表', async () => {
    expect(tableFromRows((await xlsxSource(bytes.buffer.slice(0) as ArrayBuffer).sheets())[1]!.rows)).toEqual({ headers: ['a', 'b'], rows: [['x', 1]] });
  });
  it('壞檔（不是 zip）會丟錯而不是回傳假資料', async () => {
    await expect(xlsxSource(new Uint8Array([1, 2, 3, 4])).sheets()).rejects.toThrow();
  });
});

describe('parseXlsxParts 邊界', () => {
  it('缺少 workbook 回傳空陣列', () => {
    expect(parseXlsxParts({ workbook: null, rels: null, sharedStrings: null, styles: null, sheet: () => null })).toEqual([]);
  });
  it('內嵌字串、1904 日期系統、字串公式、錯誤值', () => {
    const sheet =
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>你好</t></is></c><c r="B1" s="1"><v>0</v></c><c r="C1" t="str"><f>x</f><v>結果</v></c><c r="D1" t="e"><v>#DIV/0!</v></c><c r="F1" t="s"><v>0</v></c></row></sheetData></worksheet>';
    const out = parseXlsxParts({
      workbook: '<workbook><workbookPr date1904="1"/><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
      rels: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      sharedStrings: '<sst><si><r><t>共</t></r><r><t>用</t></r><rPh><t>ignored</t></rPh></si></sst>',
      styles: '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
      sheet: () => sheet,
    });
    expect(out[0]?.rows[0]).toEqual(['你好', new Date(Date.UTC(1904, 0, 1)), '結果', null, null, '共用']);
  });
  it('xml 實體與序號轉日期', () => {
    expect(decodeXml('&lt;a&gt; &amp;amp; &#x4e2d;&#25991;')).toBe('<a> &amp; 中文');
    // Issue #253：數字實體寫成的「&」不可再被當成實體開頭多解一次
    expect(decodeXml('&#38;amp;')).toBe('&amp;');
    expect(decodeXml('&#x26;lt;')).toBe('&lt;');
    expect(decodeXml('沒有實體')).toBe('沒有實體');
    expect(serialToDate(25569, false).toISOString()).toBe('1970-01-01T00:00:00.000Z');
  });
});

describe('text 工具', () => {
  it('座號容忍 05、5號、全形、數字型別；0 與無數字為 null', () => {
    expect(normalizeSeat('05')).toBe(5);
    expect(normalizeSeat('５號')).toBe(5);
    expect(normalizeSeat(12)).toBe(12);
    expect(normalizeSeat('0')).toBeNull();
    expect(normalizeSeat('')).toBeNull();
    expect(normalizeSeat('無')).toBeNull();
    expect(normalizeSeat(2.5)).toBeNull();
  });
  it('姓名去空白與間隔號、全半形', () => {
    expect(normalizeName(' 王 小 明 ')).toBe('王小明');
    expect(normalizeName('ＡＢＣ')).toBe('ABC');
    expect(normalizeName(null)).toBe('');
  });
  it('parseNumber 嚴格：8分、八、空字串都不是數字', () => {
    expect(parseNumber(' 8 ')).toBe(8);
    expect(parseNumber('７.５')).toBe(7.5);
    expect(parseNumber('8分')).toBeNull();
    expect(parseNumber('八')).toBeNull();
    expect(parseNumber('')).toBeNull();
    expect(parseNumber(NaN)).toBeNull();
    expect(parseNumber(Infinity)).toBeNull();
    expect(parseNumber(null)).toBeNull();
  });
  it('parseTimestamp 認得 GMT+8、美式月/日/年、「年月日」（Issue #248）', () => {
    const base = Date.UTC(2026, 2, 5, 14, 3, 4);
    expect(parseTimestamp('2026/3/5 下午2:03:04')).toBe(base);
    expect(parseTimestamp('2026/3/5 下午 2:03:04 GMT+8')).toBe(base);
    expect(parseTimestamp('2026/03/05 2:03:04 PM GMT+8')).toBe(base);
    expect(parseTimestamp('2026/03/05 06:03:04 GMT')).toBe(base);
    expect(parseTimestamp('2026/03/05 01:03:04 GMT-5')).toBe(base);
    expect(parseTimestamp('3/5/2026 14:03:04')).toBe(base);
    expect(parseTimestamp('3/5/2026 2:03:04 PM')).toBe(base);
    expect(parseTimestamp('2026年3月5日 下午2:03:04')).toBe(base);
    expect(parseTimestamp('2026年3月5日')).toBe(Date.UTC(2026, 2, 5));
    // 第一段大於 12 一定是「日/月」；整欄有這種寫法時，其他筆也改讀成日/月
    expect(parseTimestamp('15/3/2026 08:00:00')).toBe(Date.UTC(2026, 2, 15, 8));
    expect(parseTimestamp('5/3/2026 14:03:04', true)).toBe(base);
    expect(isDayFirstColumn(['5/3/2026 10:00:00', '15/3/2026 10:00:00'])).toBe(true);
    expect(isDayFirstColumn(['3/5/2026 10:00:00', '2026/3/15 10:00:00', null])).toBe(false);
    expect(parseTimestamp('13/13/2026')).toBeNull();
  });
  it('parseTimestamp 解析 Google 表單的上午／下午格式與 ISO，壞日期為 null', () => {
    const base = Date.UTC(2026, 9, 12, 14, 3, 45);
    expect(parseTimestamp('2026/10/12 下午 2:03:45')).toBe(base);
    expect(parseTimestamp('2026/10/12 14:03:45')).toBe(base);
    expect(parseTimestamp('2026-10-12T14:03:45')).toBe(base);
    expect(parseTimestamp('2026/10/12 下午 12:00:00')).toBe(Date.UTC(2026, 9, 12, 12));
    expect(parseTimestamp('2026/10/12 上午 12:00:00')).toBe(Date.UTC(2026, 9, 12, 0));
    expect(parseTimestamp(new Date(base))).toBe(base);
    expect(parseTimestamp('2026/02/31 10:00:00')).toBeNull();
    expect(parseTimestamp('昨天')).toBeNull();
    expect(parseTimestamp('')).toBeNull();
    expect(parseTimestamp(new Date('x'))).toBeNull();
  });
  it('round1、相似度、編輯距離', () => {
    expect(round1(2.25)).toBe(2.3);
    expect(round1(8.04)).toBe(8);
    expect(levenshtein('王小明', '王小民')).toBe(1);
    expect(diceSimilarity('', '')).toBe(0);
    expect(diceSimilarity('a', 'a')).toBe(1);
    expect(cellText(new Date('x'))).toBe('');
  });
  it('日期儲存格顯示成牆上時間，不是 ISO（Issue #261）', () => {
    expect(cellText(new Date(Date.UTC(2026, 2, 5)))).toBe('2026/3/5');
    expect(cellText(new Date(Date.UTC(2026, 2, 5, 8, 5, 9)))).toBe('2026/3/5 08:05:09');
  });
});

describe('欄名列偵測（#209）', () => {
  it('上方有標題文字、下方有平均列時，取真正的欄名列並排除平均列', () => {
    const t = tableFromRows([
      ['115-1讀書心得上台分享 同學回饋單', null, null, null],
      ['班級', '報告者', '簡報內容', '台風'],
      ['301', '甲生', 9, 8],
      ['301', '乙生', 10, 9],
      ['平均', null, 9.5, 8.5],
    ]);
    expect(t.headers).toEqual(['班級', '報告者', '簡報內容', '台風']);
    expect(t.rows).toHaveLength(2);
  });
  it('欄名列尾端空白（#124）不被誤當成標題文字，第一筆回覆不會變成欄名（Issue #250）', () => {
    const t = tableFromRows([
      ['時間戳記', '姓名', '分數', '', '', '', '', ''],
      ['2026/3/5 10:00:00', '甲', '5', 'x', 'y', 'z', 'w', 'v'],
      ['2026/3/5 10:01:00', '乙', '4', 'x', 'y', 'z', 'w', 'v'],
    ]);
    expect(t.headers.slice(0, 3)).toEqual(['時間戳記', '姓名', '分數']);
    expect(t.headers[3]).toBe('未命名欄 D');
    expect(t.rows).toHaveLength(2);
    // 只有兩欄有名字、回覆列有八欄時也一樣
    const two = tableFromRows([
      ['姓名', '分數', '', '', '', ''],
      ['甲', 5, 'a', 'b', 'c', 'd'],
    ]);
    expect(two.headers.slice(0, 2)).toEqual(['姓名', '分數']);
    expect(two.rows).toHaveLength(1);
  });
  it('一般檔案（第一列就是欄名）不受影響', () => {
    const t = tableFromRows([['a', 'b', 'c'], [1, 2, 3], [4, 5, 6]]);
    expect(t.headers).toEqual(['a', 'b', 'c']);
    expect(t.rows).toHaveLength(2);
  });
});

describe('底部統計列（Issue #367）', () => {
  it('一般回應檔（標題在第 1 列）最後的「平均」「合計」列也排除，並記下排除了哪些', () => {
    const t = tableFromRows([
      ['時間戳記', '姓名', 'Q1', 'Q2'],
      ['2026/1/1 10:00:00', '甲', 4, 5],
      ['2026/1/1 10:01:00', '乙', 2, 3],
      [null, null, null, null],
      ['合計', null, 6, 8],
      ['平均', '', 3, '4'],
    ]);
    expect(t.rows).toHaveLength(2);
    expect(t.dropped).toEqual(['合計', '平均']);
  });
  it('英文 Average、Total 也認得；標籤在第二欄（第一欄空白）也算', () => {
    const t = tableFromRows([
      ['Timestamp', 'Name', 'Q1'],
      ['x', 'A', 4],
      [null, 'Average', 4],
      ['Total', null, 4],
    ]);
    expect(t.rows).toHaveLength(1);
    expect(t.dropped).toEqual(['Average', 'Total']);
  });
  it('其他格有文字（真的有人叫「平均」或回答平均）時不排除', () => {
    const t = tableFromRows([
      ['姓名', '意見'],
      ['甲', '很好'],
      ['平均', '我覺得還可以'],
    ]);
    expect(t.rows).toHaveLength(2);
    expect(t.dropped).toBeUndefined();
  });
});

describe('parseXlsxParts（Issue #383）', () => {
  const parse = (sheet: string, shared: string | null = null) =>
    parseXlsxParts({ workbook: '<sheets><sheet name="A"/></sheets>', rels: null, sharedStrings: shared, styles: null, sheet: () => sheet })[0]!.rows;

  it('列與儲存格省略 r 屬性時照順序排', () => {
    expect(parse('<row><c><v>1</v></c><c><v>2</v></c></row><row/><row><c r="B3"><v>3</v></c><c><v>4</v></c></row>')).toEqual([[1, 2], [], [null, 3, 4]]);
  });
  it('_xHHHH_ 跳脫還原，字面寫法保留', () => {
    const shared = '<si><t>甲_x000D_\n乙</t></si><si><t>_x005F_x000D_</t></si>';
    expect(parse('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>丙_x000D_</t></is></c></row>', shared)).toEqual([['甲\n乙', '_x000D_', '丙\n']]);
  });
});
