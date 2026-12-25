import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { xlsxSource } from '../core/xlsx';
import { subsetFor, loadFonts, resetFontCache } from '../fonts/loader';
import { wordFontFor } from '../fonts/word-fonts';
import { BatchPartialError, renderBatchZip, safeFileName, uniqueNames } from './batch';
import { renderDocx } from './docx';
import { wrap } from './layout';
import { collectChars, diffText, fillVars, normalizeText, parseDoc, serializeDoc } from './model';
import { dropBlankBullets, renderPdf } from './pdf';
import { classSummaryDoc, personalFeedbackDoc } from './templates';
import { fakeClassSummary, fakeFeedback, nodeFontSource, RARE_BMP, RARE_OUTSIDE_FONT, stressFeedback, tablesOf } from './test-support';
import { seatCell } from './seatcell';
import { buildXlsx, classSummaryXlsx, colName, safeSheetName } from './xlsx';

describe('文件模型', () => {
  it('變數可以是中文，沒有的換成空字串', () => {
    expect(fillVars('{姓名} {座號} 號 {不存在}', { 姓名: '王小明', 座號: 5 })).toBe('王小明 5 號 ');
  });
  it('序列化後還原一致（含圖片）', () => {
    const doc = personalFeedbackDoc({ ...fakeFeedback(), chartPng: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) });
    const back = parseDoc(serializeDoc(doc));
    expect(back).toEqual(doc);
  });
  it('差距極小的負值不顯示 -0.0（#152）', () => {
    const near = personalFeedbackDoc({ ...fakeFeedback(), items: [{ label: '表達', mine: 5, classMean: 5.04 }], average: { mine: 5, classMean: 5.04 } });
    expect(JSON.stringify(near.blocks)).not.toContain('-0.0');
    expect(JSON.stringify(near.blocks)).toContain('+0.0');
  });
  it('個人回饋單有平均列且被標為強調列', () => {
    const doc = personalFeedbackDoc(fakeFeedback());
    const table = doc.blocks.find((b) => b.type === 'table');
    expect(table?.type === 'table' && table.rows.at(-1)?.[0]).toBe('平均');
    expect(table?.type === 'table' && table.emphasisRows).toEqual([5]);
  });
  it('班級總表欄寬加總等於內容寬度，最後一列是班級平均', () => {
    const doc = classSummaryDoc(fakeClassSummary(10));
    const [l, r] = tablesOf(doc.blocks);
    if (!l || !r) throw new Error('應有左右兩個表格');
    const total = [l, r].flatMap((t) => t.widths).reduce((a, b) => a + b, 0);
    expect(total + 20).toBeCloseTo(doc.page!.w - doc.page!.mx * 2, 3); // 20 = 欄距
    expect(r.rows.at(-1)?.[1]).toBe('班級平均');
    expect(l.header).toHaveLength(l.widths.length);
  });
  it('收集字元：強調列與標題算粗體', () => {
    const doc = personalFeedbackDoc(fakeFeedback());
    const c = collectChars(doc);
    expect(c.bold).toContain('平'); // 平均列
    expect(c.regular).toContain('報');
  });
});

describe('中文換行', () => {
  const m = (s: string) => [...s].length * 10;
  it('標點不出現在行首', () => {
    const lines = wrap('一二三四五，六七八九十', m, 50);
    expect(lines.every((l) => !'，。、'.includes(l[0]!))).toBe(true);
    expect(lines.join('')).toBe('一二三四五，六七八九十');
  });
  it('英數連續字元不拆開', () => {
    expect(wrap('一二三CO2排放', m, 50)[0]).not.toMatch(/C$|CO$/);
  });
  it('換行符號強制換行', () => {
    expect(wrap('甲\n乙', m, 500)).toEqual(['甲', '乙']);
  });
  it('行尾禁則：「（」「「」等開頭符號不留在行尾（#301）', () => {
    const a = wrap('一二三四（五六七八九十', m, 50);
    expect(a[0]).toBe('一二三四');
    expect(a.join('')).toBe('一二三四（五六七八九十');
    const b = wrap('一二三四「五六七八', m, 50);
    expect(b.every((l) => !'（「『《〈【'.includes([...l].at(-1)!))).toBe(true);
  });
  it('行首禁則：「……」「—」等不出現在行首（#301）', () => {
    const lines = wrap('一二三四五……六七八', m, 50);
    expect(lines.every((l) => !'…‥—～〕］｝．・'.includes(l[0]!))).toBe(true);
    expect(lines.join('')).toBe('一二三四五……六七八');
  });
  it('英文換行後行首、行尾不帶空白（#301）', () => {
    const src = 'The presentation was very clear and well organized overall';
    const lines = wrap(src, m, 200);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l).toBe(l.trim());
    expect(lines.join(' ')).toBe(src);
  });
});

describe('xlsx 輸出', () => {
  it('可被自家讀取器讀回（文字與數字）', async () => {
    const inp = fakeClassSummary(5);
    const sheets = await xlsxSource(classSummaryXlsx(inp)).sheets();
    expect(sheets.map((x) => x.name)).toEqual(['班級總表', '逐題統計', '留言']);
    const rows = sheets[0]!.rows;
    expect(rows[0]![0]).toContain('班級總表');
    expect(rows[2]).toEqual(['座號', '姓名', ...inp.items, '平均']);
    expect(rows[3]![1]).toBe(inp.students[0]!.name);
    expect(rows[3]![2]).toBe(inp.students[0]!.values[0]);
    expect(rows.at(-1)![1]).toBe('班級平均');
  });
  it('座號存成數字；前導 0 或非數字保留文字（#137）', async () => {
    expect(seatCell('5')).toBe(5);
    expect(seatCell(12)).toBe(12);
    expect(seatCell('05')).toEqual({ v: '05', s: 'text' });
    expect(seatCell('A3')).toEqual({ v: 'A3', s: 'text' });
    const rows = (await xlsxSource(classSummaryXlsx(fakeClassSummary(3))).sheets())[0]!.rows;
    expect(typeof rows[3]![0]).toBe('number');
  });
  it('特殊字元會跳脫、不合法的控制字元被去掉', async () => {
    const bytes = buildXlsx([{ name: 'a/b', rows: [['<&>"\u0001x', 1.25, null]] }]);
    const rows = (await xlsxSource(bytes).sheets())[0]!;
    expect(rows.name).toBe('a_b');
    expect(rows.rows[0]![0]).toBe('<&>"x');
    expect(rows.rows[0]![1]).toBe(1.25);
  });
  it('檔案結構完整，含凍結列與欄寬', () => {
    const files = unzipSync(classSummaryXlsx(fakeClassSummary(3)));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<cols>');
    expect(sheet).toContain('fitToWidth="1"'); // 列印時所有欄縮到一頁寬（LibreOffice 實測原本欄會被切到第二頁）
  });
  it('列印時表頭每頁重複：workbook.xml 有 _xlnm.Print_Titles（#306）', () => {
    const wb = strFromU8(unzipSync(classSummaryXlsx(fakeClassSummary(3)))['xl/workbook.xml']!);
    expect(wb).toContain(`<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'班級總表'!$3:$3</definedName><definedName name="_xlnm.Print_Titles" localSheetId="1">'逐題統計'!$3:$3</definedName>`);
    const two = strFromU8(unzipSync(buildXlsx([{ name: 'a', rows: [['x']] }, { name: "O'Neil", rows: [['h'], ['x']], printTitleRows: [1, 1] }]))['xl/workbook.xml']!);
    expect(two).toContain(`localSheetId="1">'O''Neil'!$1:$1</definedName>`);
    expect(two.indexOf('<definedNames>')).toBeGreaterThan(two.indexOf('</sheets>'));
    expect(strFromU8(unzipSync(buildXlsx([{ name: 'a', rows: [['x']] }]))['xl/workbook.xml']!)).not.toContain('definedNames');
  });
  it('欄號與工作表名稱', () => {
    expect([colName(0), colName(25), colName(26), colName(701), colName(702)]).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    const used = new Set<string>();
    expect(safeSheetName('同名', used)).toBe('同名');
    expect(safeSheetName('同名', used)).toBe('同名 (2)');
    expect(safeSheetName('x'.repeat(40), new Set())).toHaveLength(31);
  });
  it('工作表名稱：不切斷表情符號、去掉頭尾單引號、避開保留字 History（#303）', () => {
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    const emoji = safeSheetName('😀'.repeat(20), new Set());
    expect(emoji).not.toMatch(lone);
    expect(emoji.length).toBeLessThanOrEqual(31);
    const used = new Set<string>();
    safeSheetName('😀'.repeat(20), used);
    const second = safeSheetName('😀'.repeat(20), used);
    expect(second).not.toMatch(lone);
    expect(second.endsWith(' (2)')).toBe(true);
    expect(safeSheetName("'引號'", new Set())).toBe('引號');
    expect(safeSheetName("''", new Set())).toBe('工作表');
    expect(safeSheetName('History', new Set()).toLowerCase()).not.toBe('history');
    expect(safeSheetName('history', new Set()).toLowerCase()).not.toBe('history');
  });
});

describe('批次檔名', () => {
  it('清理非法字元並避免重名', () => {
    expect(safeFileName('a/b:c?.')).toBe('a_b_c_');
    expect(uniqueNames(['01 王小明', '01 王小明', '01 王小明'], '.pdf')).toEqual(['01 王小明.pdf', '01 王小明 (2).pdf', '01 王小明 (3).pdf']);
  });
});

describe('字型管線（真實字型）', () => {
  it('解壓一次後重複使用，子集化後遠小於完整字型，且依字重不同', async () => {
    resetFontCache();
    const fonts = await loadFonts(nodeFontSource);
    expect(await loadFonts(nodeFontSource)).toBe(fonts); // 同一份，不重複解壓
    expect(fonts.ttf.length).toBeGreaterThan(5_000_000);
    const reg = await subsetFor(fonts, 'regular', '問卷回饋小幫手 0123456789');
    const bold = await subsetFor(fonts, 'bold', '問卷回饋小幫手 0123456789');
    expect(reg.length).toBeLessThan(60_000);
    expect(bold.length).toBeLessThan(60_000);
    expect(Buffer.from(reg).equals(Buffer.from(bold))).toBe(false); // 固定了不同字重
    // 輸出是靜態字型：沒有 fvar 變化軸表
    expect(Buffer.from(reg).includes(Buffer.from('fvar'))).toBe(false);
  }, 60_000);
});

describe('解壓後字型快取', () => {
  it('第二次（記憶體清空後）從快取取得，不再解壓；版本不同則重新解壓', async () => {
    const store = new Map<string, Uint8Array>();
    const src = { ...nodeFontSource, ttfCache: { get: async (v: string) => store.get(v), put: async (v: string, t: Uint8Array) => void store.set(v, t) } };
    resetFontCache();
    const a = await loadFonts(src);
    expect(store.size).toBe(1);
    resetFontCache();
    const b = await loadFonts(src);
    expect(b.ttf).toBe([...store.values()][0]); // 直接用快取的那份
    expect(Buffer.from(b.ttf).equals(Buffer.from(a.ttf))).toBe(true);
    store.clear();
    resetFontCache();
    await loadFonts(src);
    expect(store.size).toBe(1);
  }, 60_000);
});

describe('PDF／Word／批次輸出', () => {
  it('PDF：個人回饋單、班級總表可產生且為有效 PDF；班級總表多頁時表頭重複', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const one = await renderPdf(personalFeedbackDoc(fakeFeedback()), fonts);
    expect(strFromU8(one.bytes.subarray(0, 5))).toBe('%PDF-');
    expect(one.pageCount).toBe(1);
    expect(one.bytes.length).toBeLessThan(250_000);
    const many = await renderPdf(classSummaryDoc(fakeClassSummary(60)), fonts);
    expect(many.pageCount).toBeGreaterThan(1);
  }, 60_000);

  it('Word：docx 結構正確（字型、橫式、固定行高、表頭重複、頁碼欄位）', async () => {
    const bytes = await renderDocx(classSummaryDoc(fakeClassSummary(40)), { fontName: wordFontFor('windows') });
    const files = unzipSync(bytes);
    const doc = strFromU8(files['word/document.xml']!);
    expect(doc).toContain('Microsoft JhengHei');
    expect(doc).toContain('w:orient="landscape"');
    expect(doc).toContain('w:lineRule="exact"');
    expect(doc).toContain('w:tblHeader');
    expect(doc).toContain('班級平均');
    expect(strFromU8(files['word/footer1.xml']!)).toContain('PAGE');
    expect(strFromU8(files['word/footer1.xml']!)).toContain('NUMPAGES');
    const fb = strFromU8(unzipSync(await renderDocx(personalFeedbackDoc(fakeFeedback()), { fontName: wordFontFor('mac') }))['word/document.xml']!);
    expect(fb).toContain('PingFang TC');
    expect(fb).toContain('平均');
  });

  it('分頁與分隔線：PDF 換頁、Word 有分頁與底線段落', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const doc = { blocks: [{ type: 'text' as const, text: '第一頁', size: 11 }, { type: 'rule' as const, after: 4 }, { type: 'pagebreak' as const }, { type: 'text' as const, text: '第二頁', size: 11 }], footerText: 'x', lineH: 18 };
    expect((await renderPdf(doc, fonts)).pageCount).toBe(2);
    const xml = strFromU8(unzipSync(await renderDocx(doc, { fontName: wordFontFor('windows') }))['word/document.xml']!);
    expect(xml).toContain('w:pageBreakBefore');
    expect(xml).toContain('w:pBdr');
  }, 60_000);

  it('批次 zip：每位學生一個 PDF，檔名不重複，進度回報', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const progress: number[] = [];
    const items = [1, 2, 3].map((seat) => ({ name: '同名', doc: personalFeedbackDoc(fakeFeedback(seat)) }));
    const zip = await renderBatchZip(items, fonts, (d) => progress.push(d));
    const files = unzipSync(zip);
    expect(Object.keys(files).sort()).toEqual(['同名 (2).pdf', '同名 (3).pdf', '同名.pdf']);
    expect(progress).toEqual([1, 2, 3]);
    for (const f of Object.values(files)) expect(strFromU8(f.subarray(0, 5))).toBe('%PDF-');
  }, 60_000);
});

describe('罕用字與超長留言', () => {
  it('超長英數串逐字拆開，不超出行寬', () => {
    const m = (t: string) => [...t].length * 10;
    const lines = wrap('https://example.com/' + 'x'.repeat(100), m, 200);
    expect(lines.length).toBeGreaterThan(5);
    expect(lines.every((l) => m(l) <= 200)).toBe(true);
    expect(lines.join('')).toBe('https://example.com/' + 'x'.repeat(100));
  });
  it('PDF：BMP 罕用字、假名、符號都有字形；字型沒有的字（超出 BMP、簡體、韓文、表情）如實回報', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const r = await renderPdf(personalFeedbackDoc(stressFeedback()), fonts);
    expect(strFromU8(r.bytes.subarray(0, 5))).toBe('%PDF-');
    for (const c of RARE_BMP) expect(r.missingChars).not.toContain(c);
    for (const c of RARE_OUTSIDE_FONT) expect(r.missingChars).toContain(c);
    expect(r.pageCount).toBeGreaterThan(1); // 超長留言會多頁，且不當掉
    expect((await renderPdf(personalFeedbackDoc(fakeFeedback()), fonts)).missingChars).toEqual([]);
  }, 60_000);
  it('Word：罕用字與超長留言原樣寫入且 XML 合法（超出 BMP 的字不被拆成半個）', async () => {
    const doc = strFromU8(unzipSync(await renderDocx(personalFeedbackDoc(stressFeedback())))['word/document.xml']!);
    for (const c of RARE_BMP + RARE_OUTSIDE_FONT) expect(doc).toContain(c);
    expect(doc).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/); // 沒有孤立的高代理碼
    expect(doc).toContain('a1b2c3d4e5');
  });
  it('xlsx：罕用字原樣保存', async () => {
    const bytes = buildXlsx([{ name: '罕用字', rows: [[RARE_BMP + RARE_OUTSIDE_FONT, 'x'.repeat(5000)]] }]);
    const row = (await xlsxSource(bytes).sheets())[0]!.rows[0]!;
    expect(row[0]).toBe(RARE_BMP + RARE_OUTSIDE_FONT);
    expect(String(row[1])).toHaveLength(5000);
  });
});

// 手動檢查用：EXPORT_DUMP_DIR=某資料夾 npx vitest run src/export/export.test.ts，會把輸出檔寫出來，拿去 Word／Excel 開。
describe.skipIf(!process.env.EXPORT_DUMP_DIR)('輸出檔傾印（手動）', () => {
  it('寫出 xlsx／docx／pdf', async () => {
    const dir = process.env.EXPORT_DUMP_DIR!;
    mkdirSync(dir, { recursive: true });
    const fonts = await loadFonts(nodeFontSource);
    writeFileSync(`${dir}/班級總表.xlsx`, classSummaryXlsx(fakeClassSummary(35)));
    writeFileSync(`${dir}/班級總表.docx`, await renderDocx(classSummaryDoc(fakeClassSummary(35))));
    writeFileSync(`${dir}/個人回饋單.docx`, await renderDocx(personalFeedbackDoc(fakeFeedback(3, 8))));
    writeFileSync(`${dir}/個人回饋單.pdf`, (await renderPdf(personalFeedbackDoc(fakeFeedback(3, 8)), fonts)).bytes);
    writeFileSync(`${dir}/班級總表.pdf`, (await renderPdf(classSummaryDoc(fakeClassSummary(35)), fonts)).bytes);
    writeFileSync(`${dir}/罕用字超長留言.docx`, await renderDocx(personalFeedbackDoc(stressFeedback())));
    writeFileSync(`${dir}/罕用字超長留言.pdf`, (await renderPdf(personalFeedbackDoc(stressFeedback()), fonts)).bytes);
    writeFileSync(`${dir}/批次.zip`, await renderBatchZip([1, 2, 3].map((n) => ({ name: `0${n} 示範`, doc: personalFeedbackDoc(fakeFeedback(n)) })), fonts));
  }, 60_000);

  it('批次 zip 中途失敗：保留已完成的檔案（P3）', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const good = personalFeedbackDoc(fakeFeedback(1));
    const items = [{ name: 'A', doc: good }, { name: 'B', doc: good }, { name: 'C', doc: null as never }];
    const err = (await renderBatchZip(items, fonts).catch((e: unknown) => e)) as BatchPartialError;
    expect(err).toBeInstanceOf(BatchPartialError);
    expect([err.done, err.total, err.failedName]).toEqual([2, 3, 'C.pdf']);
    expect(Object.keys(unzipSync(err.partialZip!)).sort()).toEqual(['A.pdf', 'B.pdf']);
  }, 60_000);
});

describe('班級總表評分人數欄（Issue #215）', () => {
  const withRaters = () => {
    const inp = fakeClassSummary(3);
    inp.students = inp.students.map((s, i) => ({ ...s, raters: i === 0 ? 1 : 5, lowSample: i === 0 }));
    return inp;
  };
  it('xlsx 多一欄「評分人數」，人數少的加＊並附註', async () => {
    const rows = (await xlsxSource(classSummaryXlsx(withRaters())).sheets())[0]!.rows;
    expect(rows[2]!.at(-1)).toBe('評分人數');
    expect(rows[3]!.at(-1)).toBe('1＊');
    expect(rows[4]!.at(-1)).toBe(5);
    expect(JSON.stringify(rows)).toContain('評分人數很少');
  });
  it('Word／PDF 表格也有評分人數欄與註腳；沒給人數時維持原樣', () => {
    const doc = classSummaryDoc(withRaters());
    const tbl = tablesOf(doc.blocks)[0]!;
    expect(tbl.header.at(-1)).toBe('評分人數');
    expect(tbl.rows[0]!.at(-1)).toBe('1＊');
    expect(JSON.stringify(doc.blocks)).toContain('評分人數很少');
    const plain = classSummaryDoc(fakeClassSummary(3));
    expect(tablesOf(plain.blocks)[0]!.header).not.toContain('評分人數');
  });
});

describe('PDF 缺字的留言（#214）', () => {
  it('只有字型缺的字（表情符號）的項目不畫，其餘留言保留', () => {
    const miss = new Set(['😀', '👍']);
    const out = dropBlankBullets([{ type: 'bullets', size: 11, items: ['😀', ' 👍 😀 ', '很棒😀', '清楚'] }], miss);
    expect((out[0] as { items: string[] }).items).toEqual(['很棒😀', '清楚']);
  });
  it('實際渲染：表情符號留言不再讓缺字檢查之外多出空白項目（不當掉、仍回報缺字）', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const inp = fakeFeedback();
    inp.praise = ['😀', ...inp.praise];
    const r = await renderPdf(personalFeedbackDoc(inp), fonts);
    expect(r.missingChars).toContain('😀');
    expect(strFromU8(r.bytes.subarray(0, 5))).toBe('%PDF-');
  });
});

describe('Word 細節（#292、#307）', () => {
  it('文件預設語言為 zh-TW（拼字與校對不把中文標紅線）', async () => {
    const files = unzipSync(await renderDocx({ blocks: [{ type: 'text', text: '你好', size: 11 }], footerText: 'x', lineH: 18 }));
    expect(strFromU8(files['word/styles.xml']!)).toMatch(/<w:lang w:val="zh-TW" w:eastAsia="zh-TW"\/>/);
  });
  it('文字、項目、提示卡與表格內的換行輸出成 <w:br/>，不變成空白', async () => {
    const doc = {
      blocks: [
        { type: 'text' as const, text: '老師第一段\n老師第二段', size: 11 },
        { type: 'bullets' as const, items: ['第一行\r\n第二行'], size: 11 },
        { type: 'callout' as const, tone: 'praise' as const, title: '留言', text: '甲\n乙\n丙' },
      ],
      footerText: 'x',
      lineH: 18,
    };
    const xml = strFromU8(unzipSync(await renderDocx(doc))['word/document.xml']!);
    expect(xml.match(/<w:br\/>/g)?.length).toBe(4);
    expect(xml).not.toMatch(/<w:t[^>]*>[^<]*\n/);
    expect(xml).toContain('老師第二段');
  });
});

describe('文字正規化（#302）', () => {
  it('normalizeText：Windows 換行轉 \\n、去掉控制字元與孤立代理字元，保留表情符號與一般換行', () => {
    expect(normalizeText('第一行\r\n第二行\r第三行')).toBe('第一行\n第二行\n第三行');
    expect(normalizeText('a\u0001b\u000Bc\u007Fd\uFFFEe\uFFFF')).toBe('abcde');
    expect(normalizeText('甲\uD83D乙\uDE00丙😀')).toBe('甲乙丙😀');
    expect(normalizeText('欄\t位')).toBe('欄 位');
  });
  it('PDF：控制字元與孤立代理字元不會出現在缺字清單', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const doc = { blocks: [{ type: 'bullets' as const, items: ['好\u0001棒\u000B！\uD83D', '第一行\r\n第二行'], size: 11 }], footerText: 'x', lineH: 18 };
    const r = await renderPdf(doc, fonts);
    expect(r.missingChars).toEqual([]);
  }, 60_000);
  it('xlsx：\\uFFFE、\\uFFFF 與孤立代理字元也被去掉', async () => {
    const rows = (await xlsxSource(buildXlsx([{ name: 'a', rows: [['x\uFFFEy\uFFFF\uD83Dz']] }])).sheets())[0]!.rows;
    expect(rows[0]![0]).toBe('xyz');
  });
});

describe('差距以顯示值計算（#297）', () => {
  it('diffText：先四捨五入到顯示位數再相減，表上數字相減對得起來', () => {
    expect(diffText(6.66, 7.94)).toBe('-1.2');
    expect(diffText(7.94, 6.66)).toBe('+1.2');
    expect(diffText(5, 5.04)).toBe('+0.0');
    expect(diffText(9.5, 8)).toBe('+1.5');
    expect(diffText(1.234, 1.0, 2)).toBe('+0.23');
  });
  it('個人回饋單每列：差距 = 你的平均 − 班級平均（以顯示值計）', () => {
    const inp = { ...fakeFeedback(), items: [{ label: '表達', mine: 6.66, classMean: 7.94 }], average: { mine: 6.66, classMean: 7.94 } };
    const t = personalFeedbackDoc(inp).blocks.find((b) => b.type === 'table');
    if (t?.type !== 'table') throw new Error('應有表格');
    for (const r of t.rows) expect(Number(r[3])).toBeCloseTo(Number(r[1]) - Number(r[2]), 6);
  });
});

describe('Word 表格儲存格可長高（#290）', () => {
  it('表格列高為「最小值」、儲存格行距固定，長題目不被固定列高裁掉', async () => {
    const inp = fakeClassSummary(3);
    inp.items = ['報告內容的完整度與組織架構（1 分最低、10 分最高）', ...inp.items.slice(1)];
    const xml = strFromU8(unzipSync(await renderDocx(classSummaryDoc(inp)))['word/document.xml']!);
    const rows = xml.match(/<w:trHeight [^>]*\/>/g) ?? [];
    // 成績表與橫條列（20pt = 400）都是最小值；數字卡、橫條本身是固定高
    const cells = rows.filter((r) => r.includes('w:val="400"'));
    expect(cells.length).toBeGreaterThan(0);
    for (const r of cells) expect(r).toContain('w:hRule="atLeast"');
    expect(xml).toContain('報告內容的完整度與組織架構（1 分最低、10 分最高）');
  });
  it('很長的提示卡允許跨頁拆開（不設「不可跨頁」），短的維持整塊', async () => {
    const long = { type: 'callout' as const, tone: 'praise' as const, title: '留言', text: Array.from({ length: 60 }, (_, i) => `第${i + 1}則留言內容`).join('\n') };
    const short = { type: 'callout' as const, tone: 'praise' as const, title: '留言', text: '很棒' };
    const x1 = strFromU8(unzipSync(await renderDocx({ blocks: [long], footerText: 'x', lineH: 18 }))['word/document.xml']!);
    const x2 = strFromU8(unzipSync(await renderDocx({ blocks: [short], footerText: 'x', lineH: 18 }))['word/document.xml']!);
    expect(x1).not.toContain('<w:cantSplit/>');
    expect(x2).toContain('<w:cantSplit/>');
  });
});
