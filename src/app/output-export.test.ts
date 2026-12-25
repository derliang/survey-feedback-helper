// 輸出接線（src/app/output.ts、render.ts）與輸出檔內容的測試：2026-12-21 檢視的輸出類 issue。全部是虛構資料。
import { describe, expect, it } from 'vitest';
import { tableFromCsv } from '../core';
import { defaultStatsOpts, opinionQuestions, runFeedback, runVote } from './analysis';
import { analyzeColumns, detectScale } from './columns';
import { classSummaryInput, displayTopic, opinionReport, opinionSheets, openKey, personalInputs, voteReport, voteSheets, feedbackKey, reportSheetSub } from './output';
import { classDocFromTemplate, personalDocFromTemplate } from './render';
import { tablesOf } from '../export/test-support';
import { builtinTemplates } from '../editor/builtin';
import { emptyReview } from './review';
import type { Session } from './store';
import { emptyCourseState } from './course-app';

function session(csv: string, roles: Record<string, string>, kind: Session['kind'], extra: Partial<Session> = {}): Session {
  const table = tableFromCsv(csv);
  const cols = analyzeColumns(table).map((c) => ({ ...c, role: (roles[c.header] ?? 'ignore') as never, confirm: false }));
  return {
    fileName: 't.csv', sourceLabel: 'Excel 檔', name: '測試問卷', table, cols, kind, kindReason: '', kindConfirmed: true,
    scale: detectScale(table, cols), scaleConfirmed: true, sheetPool: null, mappingConfirmed: true, recognition: null, surveyId: 's1', previousRows: null,
    rosterRows: null, rosterMixed: false, rosterSkipped: false, rosterName: '', resolutions: {}, excluded: [], titleMerges: {}, checkHandled: [], course: emptyCourseState(),
    demo: false,
    ...extra,
  };
}

const FB = ['填寫者,被評者,內容,台風,意見', '王大明,林雅婷,8,9,講得很清楚', '陳家豪,林雅婷,6,7,不錯', '林雅婷,王大明,7,8,很好', '陳家豪,王大明,5,6,'].join('\n');
const FB_ROLES = { 填寫者: 'respondentName', 被評者: 'targetName', 內容: 'score', 台風: 'score', 意見: 'comment' };

const OPINION = ['喜歡的科目,滿意度,想說的', '國文,4,好', '國文,5,', '數學,3,太難', '英文,4,', '數學,5,'].join('\n');
const OPINION_ROLES = { 喜歡的科目: 'choice', 滿意度: 'score', 想說的: 'comment' };

describe('Excel 列印時表頭每頁重複（#306）', () => {
  it('意見調查與票選的每張表都設定第 1 列為列印標題', () => {
    const s = session(OPINION, OPINION_ROLES, 'opinion');
    const qs = opinionQuestions(s, defaultStatsOpts());
    for (const sh of opinionSheets(qs, emptyReview('s1'), s.scale.min)) expect(sh.printTitleRows).toEqual([1, 1]);
    const v = runVote(session(['填寫者,班長', 'A,甲', 'B,乙'].join('\n'), { 填寫者: 'respondentName', 班長: 'choice' }, 'vote'), defaultStatsOpts());
    for (const sh of voteSheets(v)) expect(sh.printTitleRows).toEqual([1, 1]);
  });
});

describe('Excel 版面（5.45 C）', () => {
  const xlsxSource = async (b: Uint8Array) => (await import('../core/xlsx')).xlsxSource(b);
  const xml = async (bytes: Uint8Array, n: number) => {
    const { strFromU8, unzipSync } = await import('fflate');
    return strFromU8(unzipSync(bytes)[`xl/worksheets/sheet${n}.xml`]!);
  };
  const feedback = () => {
    const s = session(FB, FB_ROLES, 'feedback', { name: '讀書報告' });
    const summary = runFeedback(s, defaultStatsOpts());
    const hidden = summary.targets.flatMap((t) => t.comments).find((c) => c.text === '不錯')!;
    const review = { ...emptyReview('s1'), status: { [feedbackKey(hidden.recordId)]: 'hide' as const } };
    return classSummaryInput(s, summary, { review, raters: [] }, new Date(2026, 11, 24));
  };

  it('回饋三張表：標題列、說明列、留言不含隱藏的、凍結到姓名欄、資料橫條', async () => {
    const { classSummaryXlsx } = await import('../export/xlsx');
    const bytes = classSummaryXlsx(feedback());
    const sheets = await (await xlsxSource(bytes)).sheets();
    expect(sheets.map((x) => x.name)).toEqual(['班級總表', '逐題統計', '留言']);
    for (const sh of sheets) expect(sh.rows[1]![0]).toContain('4 筆回覆 · 2 人 · 班級總平均');
    expect(sheets[0]!.rows[1]![0]).toContain('產生日期 2026/12/24');
    expect(sheets[1]!.rows.slice(2).map((r) => r[0])).toEqual(['項目', '內容', '台風']);
    const notes = sheets[2]!.rows.slice(3).map((r) => r[2]);
    expect(notes).toContain('講得很清楚');
    expect(notes).not.toContain('不錯');
    const first = await xml(bytes, 1);
    expect(first).toContain('<pane xSplit="2" ySplit="3" topLeftCell="C4" activePane="bottomRight" state="frozen"/>');
    // 橫條只蓋學生列（第 4～5 列），不蓋班級平均列
    expect(first).toContain('<conditionalFormatting sqref="C4:C5"><cfRule type="dataBar"');
    expect(first.indexOf('</sheetData>')).toBeLessThan(first.indexOf('<conditionalFormatting'));
    expect(first.indexOf('<conditionalFormatting')).toBeLessThan(first.indexOf('<pageSetup '));
  });

  it('意見調查與票選加標題列，表頭在第 3 列、每頁重複', async () => {
    const { buildXlsx, titledSheets } = await import('../export/xlsx');
    const s = session(OPINION, OPINION_ROLES, 'opinion', { name: '課程調查' });
    const qs = opinionQuestions(s, defaultStatsOpts());
    const sheets = titledSheets(opinionSheets(qs, emptyReview('s1'), s.scale.min), '課程調查', reportSheetSub(s, qs, new Date(2026, 11, 24)));
    for (const sh of sheets) expect([sh.freezeRows, sh.printTitleRows]).toEqual([3, [3, 3]]);
    const bytes = buildXlsx(sheets);
    const read = await (await xlsxSource(bytes)).sheets();
    expect(read[1]!.rows.slice(0, 2).map((r) => r[0])).toEqual(['課程調查\u3000選項與分布', '5 筆回覆 · 3 題 · 產生日期 2026/12/24']);
    expect(await xml(bytes, 2)).toContain(`<conditionalFormatting sqref="D4:D${read[1]!.rows.length}">`);

    const v = runVote(session(['填寫者,班長', 'A,甲', 'B,乙'].join('\n'), { 填寫者: 'respondentName', 班長: 'choice' }, 'vote'), defaultStatsOpts());
    const voteBytes = buildXlsx(titledSheets(voteSheets(v), '幹部選舉', reportSheetSub(s, null)));
    expect(await xml(voteBytes, 2)).toContain('xSplit="3" ySplit="3" topLeftCell="D4"');
  });
});

describe('意見調查 Excel「選項與分布」存數字（#304）', () => {
  it('評分題的分數與比例、選擇題的比例都是數字，比例套百分比格式', () => {
    const s = session(OPINION, OPINION_ROLES, 'opinion');
    const qs = opinionQuestions(s, defaultStatsOpts());
    const detail = opinionSheets(qs, emptyReview('s1'), s.scale.min).find((x) => x.name === '選項與分布')!;
    const scoreRows = detail.rows.filter((r) => r[0] === '滿意度');
    expect(scoreRows.length).toBeGreaterThan(0);
    for (const r of scoreRows) {
      expect(typeof r[1]).toBe('number');
      expect(r[3]).toEqual({ v: expect.any(Number), s: 'pct' });
    }
    const five = scoreRows.find((r) => r[1] === 5)!;
    expect((five[3] as { v: number }).v).toBeCloseTo(2 / 5);
    const choice = detail.rows.find((r) => r[0] === '喜歡的科目' && r[1] === '國文')!;
    expect(choice[3]).toEqual({ v: 0.4, s: 'pct' });
  });
  it('xlsx 樣式表有百分比格式（numFmtId 9）且儲存格為數值', async () => {
    const { buildXlsx } = await import('../export/xlsx');
    const { strFromU8, unzipSync } = await import('fflate');
    const files = unzipSync(buildXlsx([{ name: 'a', rows: [[{ v: 0.45, s: 'pct' }]] }]));
    expect(strFromU8(files['xl/styles.xml']!)).toMatch(/<xf numFmtId="9"/);
    expect(strFromU8(files['xl/worksheets/sheet1.xml']!)).toMatch(/<c r="A1" s="\d+"><v>0.45<\/v><\/c>/);
  });
});

describe('意見調查 Word／PDF 報告有評分題分布（#308）與自訂量表標籤（#239）', () => {
  const tableAfter = (doc: ReturnType<typeof opinionReport>, heading: string) => {
    const i = doc.blocks.findIndex((b) => b.type === 'heading' && b.text === heading);
    return doc.blocks.slice(i + 1).find((b) => b.type === 'table' || b.type === 'heading');
  };
  it('評分題後面有分數與人數表（分數橫排）與比例條', () => {
    const s = session(OPINION, OPINION_ROLES, 'opinion');
    const qs = opinionQuestions(s, defaultStatsOpts());
    const t = tableAfter(opinionReport(s, qs, emptyReview('s1')), '滿意度');
    expect(t?.type).toBe('table');
    if (t?.type !== 'table') return;
    const points = s.scale.max - s.scale.min + 1;
    expect(t.header).toEqual(['分數', ...Array.from({ length: points }, (_, i) => String(s.scale.min + i))]);
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0]!.at(-1)).toBe('2');
    const bar = opinionReport(s, qs, emptyReview('s1')).blocks.find((b) => b.type === 'stack');
    expect(bar?.type === 'stack' && bar.segments.map((x) => x.count).reduce((a, c) => a + c, 0)).toBe(5);
  });
  it('有自訂量表標籤時，報告與 Excel 都帶標籤；沒自訂時維持只有分數', () => {
    const base = session(OPINION, OPINION_ROLES, 'opinion');
    const labels = Array.from({ length: base.scale.max - base.scale.min + 1 }, (_, i) => ({ value: base.scale.min + i, label: `第${i + 1}級` }));
    const s = { ...base, scaleLabels: labels };
    const qs = opinionQuestions(s, defaultStatsOpts());
    const bar = opinionReport(s, qs, emptyReview('s1')).blocks.find((b) => b.type === 'stack');
    if (bar?.type !== 'stack') throw new Error('應有比例條');
    expect(bar.segments.at(-1)!.label).toBe(`${s.scale.max} 第${labels.length}級`);
    const detail = opinionSheets(qs, emptyReview('s1'), s.scale.min, labels).find((x) => x.name === '選項與分布')!;
    expect(detail.rows[0]!.map((c) => (typeof c === 'object' && c ? c.v : c))).toEqual(['題目', '選項或分數', '人數', '比例', '量表標籤']);
    const row = detail.rows.find((r) => r[0] === '滿意度' && r[1] === s.scale.max)!;
    expect(row[4]).toBe(`第${labels.length}級`);
    // 沒自訂：不加欄、報告第一欄只有分數
    const plain = opinionSheets(opinionQuestions(base, defaultStatsOpts()), emptyReview('s1'), base.scale.min, null).find((x) => x.name === '選項與分布')!;
    expect(plain.rows[0]).toHaveLength(4);
  });
});

describe('標題與檔名不帶「(回覆)」（#298）', () => {
  it('displayTopic 去掉表單檔名的「(回覆)」；班級總表 Excel、意見調查與票選報告標題都用它', async () => {
    const s = session(OPINION, OPINION_ROLES, 'opinion', { name: '分組專題報告 (回覆)' });
    expect(displayTopic(s)).toBe('分組專題報告');
    const qs = opinionQuestions(s, defaultStatsOpts());
    const rep = opinionReport(s, qs, emptyReview('s1'));
    expect(rep.title).toBe('分組專題報告 班級報告');
    expect(JSON.stringify(rep)).not.toContain('(回覆)');
    const vs = session(['填寫者,班長', 'A,甲', 'B,乙'].join('\n'), { 填寫者: 'respondentName', 班長: 'choice' }, 'vote', { name: '班級幹部選舉 (回覆)' });
    expect(JSON.stringify(voteReport(vs, runVote(vs, defaultStatsOpts())))).not.toContain('(回覆)');
    const fs = session(FB, FB_ROLES, 'feedback', { name: '分組專題報告 (回覆)' });
    const c = classSummaryInput(fs, runFeedback(fs, defaultStatsOpts()));
    expect(c.topic).toBe('分組專題報告');
    const { classSummaryXlsx } = await import('../export/xlsx');
    const { strFromU8, unzipSync } = await import('fflate');
    expect(strFromU8(unzipSync(classSummaryXlsx(c))['xl/worksheets/sheet1.xml']!)).not.toContain('(回覆)');
  });
});

describe('班級總表：評分人數欄、混班（#294）與表格只有一份實作（#309）', () => {
  const MIX = ['填寫者,被評者班級,被評者座號,被評者,內容,台風', 'A,102,1,李二,8,9', 'B,101,2,王一,7,8', 'C,101,1,陳三,6,7', 'D,102,2,林四,5,6', 'E,101,1,陳三,9,9'].join('\n');
  const MIX_ROLES = { 填寫者: 'respondentName', 被評者班級: 'targetClass', 被評者座號: 'targetSeat', 被評者: 'targetName', 內容: 'score', 台風: 'score' };
  it('兩班：標題含兩班、依班級再依座號排序，表格多一欄「班級」', async () => {
    const s = session(MIX, MIX_ROLES, 'feedback');
    const c = classSummaryInput(s, runFeedback(s, defaultStatsOpts()));
    expect(c.className).toBe('101、102');
    expect(c.students.map((x) => `${x.class}-${x.seat}`)).toEqual(['101-1', '101-2', '102-1', '102-2']);
    const d = classDocFromTemplate(builtinTemplates()[1]!, c, { version: 'teacher' });
    const t = tablesOf(d.blocks)[0]!;
    expect(t.header.slice(0, 3)).toEqual(['班級', '座號', '姓名']);
    expect(t.rows[0]!.slice(0, 3)).toEqual(['101', '1', '陳三']);
    const { xlsxSource } = await import('../core/xlsx');
    const { classSummaryXlsx } = await import('../export/xlsx');
    const rows = (await xlsxSource(classSummaryXlsx(c)).sheets())[0]!.rows;
    expect(rows[0]![0]).toContain('101、102');
    expect(rows[2]).toEqual(t.header);
  });
  it('單一班級不加班級欄；Word／PDF 與 Excel 表頭相同，都有「評分人數」與註記', async () => {
    const s = session(FB, FB_ROLES, 'feedback');
    const c = classSummaryInput(s, runFeedback(s, defaultStatsOpts()));
    const d = classDocFromTemplate(builtinTemplates()[1]!, c, { version: 'teacher' });
    const [t, right] = tablesOf(d.blocks);
    if (!t) throw new Error('應有表格');
    expect(t.header).not.toContain('班級');
    expect(t.header.at(-1)).toBe('評分人數');
    expect(JSON.stringify(d.blocks)).toContain('評分人數很少');
    expect([...t.widths, ...(right?.widths ?? [])].reduce((a, x) => a + x, 0)).toBeLessThanOrEqual(d.page!.w - d.page!.mx * 2 + 0.01);
    const { xlsxSource } = await import('../core/xlsx');
    const { classSummaryXlsx } = await import('../export/xlsx');
    expect((await xlsxSource(classSummaryXlsx(c)).sheets())[0]!.rows[2]).toEqual(t.header);
  });
  it('座號不是數字時排序仍穩定（數字在前、文字依字典序）', () => {
    const s = session(['填寫者,被評者座號,被評者,內容', 'A,B2,甲,5', 'B,10,乙,6', 'C,2,丙,7', 'D,A1,丁,8'].join('\n'), { 填寫者: 'respondentName', 被評者座號: 'targetSeat', 被評者: 'targetName', 內容: 'score' }, 'feedback');
    const c = classSummaryInput(s, runFeedback(s, defaultStatsOpts()));
    expect(c.students.map((x) => x.seat)).toEqual(['2', '10', 'A1', 'B2']);
  });

  it('混班時個人回饋單依班級排序，檔名帶班級，兩班同座號同名不需要「(2)」（#305）', () => {
    const csv = ['填寫者,被評者班級,被評者座號,被評者,內容', 'A,乙班,5,王小明,8', 'B,甲班,5,王小明,7', 'C,甲班,6,陳大同,6'].join('\n');
    const s = session(csv, { 填寫者: 'respondentName', 被評者班級: 'targetClass', 被評者座號: 'targetSeat', 被評者: 'targetName', 內容: 'score' }, 'feedback');
    const sum = runFeedback(s, defaultStatsOpts());
    const list = personalInputs(s, sum, emptyReview('s1'), 'teacher', []);
    expect(list.map((p) => p.fileName)).toEqual(['甲班-05 王小明', '甲班-06 陳大同', '乙班-05 王小明']);
    const one = session(FB, FB_ROLES, 'feedback');
    expect(personalInputs(one, runFeedback(one, defaultStatsOpts()), emptyReview('s1'), 'teacher', []).every((p) => !p.fileName.includes('-'))).toBe(true);
  });
});

describe('家長版回饋單不含各題（#293）', () => {
  it('家長版不帶自評對照；內建範本與進階版都沒有「各向度評分」標題、評分表與「各向度」字樣', () => {
    const s = session(FB, FB_ROLES, 'feedback');
    const sum = runFeedback(s, defaultStatsOpts());
    const raters = sum.targets.map((t) => t.person);
    const parent = personalInputs(s, sum, emptyReview('s1'), 'parent', raters).find((p) => p.input.student.name === '林雅婷')!;
    expect(parent.input.items).toEqual([]);
    expect(parent.input.selfCompare).toEqual([]);
    const [personal, , adv] = builtinTemplates();
    for (const t of [personal!, adv!]) {
      // 模擬舊行為：就算有自評對照資料，家長版的評分表也只剩空殼時不輸出
      const d = personalDocFromTemplate(t, { ...parent.input, selfCompare: [{ item: '內容', others: 6, self: 9 }] }, { version: 'parent' });
      const all = JSON.stringify(d.blocks);
      expect(all).not.toContain('各向度');
      expect(d.blocks.some((b) => b.type === 'table' && (b.header[0] === '向度' || b.header[0] === '項目'))).toBe(false);
      expect(all).toContain('平均');
    }
    // 學生版維持原樣
    const student = personalInputs(s, sum, emptyReview('s1'), 'student', raters).find((p) => p.input.student.name === '林雅婷')!;
    const d = personalDocFromTemplate(personal!, student.input, { version: 'student' });
    expect(JSON.stringify(d.blocks)).toContain('每個項目的表現');
  });
});

describe('意見調查的反向題（Issue #365）', () => {
  it('勾成反向題的量表題平均換算，Excel 與 Word／PDF 報告都標「已反向計分」', () => {
    const s = session(OPINION, OPINION_ROLES, 'opinion');
    const col = s.cols.find((c) => c.header === '滿意度')!;
    const qs = opinionQuestions(s, { ...defaultStatsOpts(), reversed: [col.index] });
    const q = qs.find((x) => x.kind === 'score')!;
    expect(q.kind === 'score' && q.reversed).toBe(true);
    expect(q.kind === 'score' && q.stat.mean).toBeCloseTo(6 - 4.2, 5);
    const sum = opinionSheets(qs, emptyReview('s1'), s.scale.min).find((x) => x.name === '統計摘要')!;
    expect(JSON.stringify(sum.rows)).toContain('已反向計分');
    expect(JSON.stringify(opinionReport(s, qs, emptyReview('s1')).blocks)).toContain('已反向計分');
    const plain = opinionQuestions(s, defaultStatsOpts());
    expect(JSON.stringify(opinionReport(s, plain, emptyReview('s1')).blocks)).not.toContain('已反向計分');
  });
});

describe('意見調查報告版面（5.45 A）', () => {
  const CSV = ['喜歡的方式,活動,滿意度,想說的', '實作,"手作, 閱讀",5,多做實驗', '實作,手作,4,多做實驗 ', '講述,閱讀,2,作業少一點', '討論,"手作, 籃球",4,', '實作,手作,1,進度太快'].join('\n');
  const ROLES = { 喜歡的方式: 'choice', 活動: 'choice', 滿意度: 'score', 想說的: 'comment' };
  const make = () => {
    const s = session(CSV, ROLES, 'opinion', { name: '期末意見調查' });
    const qs = opinionQuestions(s, defaultStatsOpts());
    return { s, qs, doc: opinionReport(s, qs, emptyReview('s1'), { school: '○○中學', date: new Date(2026, 11, 24) }) };
  };

  it('頁首、副標、頁尾與摘要數字卡', () => {
    const { doc } = make();
    expect(doc.deco).toMatchObject({ headerText: '期末意見調查', headerRight: '班級報告 · 教師版' });
    expect(doc.footerText).toBe('○○中學 · 問卷回饋小幫手');
    expect(JSON.stringify(doc.blocks)).toContain('5 份回覆 · 4 題 · 產生日期 2026/12/24');
    const kpis = doc.blocks.find((b) => b.type === 'kpis');
    expect(kpis?.type === 'kpis' && kpis.cards.map((c) => [c.value, c.note])).toEqual([
      ['3.2', '中位數 4 · 5 人作答'],
      ['60%', '3 人'],
      ['實作', '3 人 · 60%'],
      ['4 則', '1 人沒填'],
    ]);
  });

  it('重點發現是固定句型，最多 3 條', () => {
    const f = make().doc.blocks.find((b) => b.type === 'bullets');
    expect(f?.type === 'bullets' && f.items).toEqual(['喜歡的方式最多人選「實作」（60%）。', '活動以「手作」最多（80%）。', '滿意度平均 3.2，60% 給最高兩級，40% 給最低兩級。']);
  });

  it('量表不到 4 級：只有平均；並列最多時選項全列', () => {
    const s = session(['方式,分數', '甲,1', '乙,2', '甲,3', '乙,3'].join('\n'), { 方式: 'choice', 分數: 'score' }, 'opinion', { scale: { min: 1, max: 3 } });
    const doc = opinionReport(s, opinionQuestions(s, defaultStatsOpts()), emptyReview('s1'));
    const f = doc.blocks.find((b) => b.type === 'bullets');
    expect(f?.type === 'bullets' && f.items).toEqual(['方式最多人選「甲」、「乙」（50%）。', '分數平均 2.3。']);
    const kpis = doc.blocks.find((b) => b.type === 'kpis');
    expect(kpis?.type === 'kpis' && kpis.cards.map((c) => c.value)).toEqual(['2.3', '甲、乙']);
  });

  it('相同留言合併計次並依次數排序，隱藏的不列', () => {
    const { s, qs } = make();
    const review = emptyReview('s1');
    const comment = qs.find((q) => q.kind === 'comment')!;
    review.status[openKey(comment.col.index, 4)] = 'hide';
    const q = opinionReport(s, qs, review).blocks.find((b) => b.type === 'quotes');
    expect(q?.type === 'quotes' && q.quotes).toEqual([{ text: '多做實驗', count: 2 }, { text: '作業少一點', count: 1 }]);
  });
});

describe('票選公告版（5.45 B）', () => {
  const vote = (csv: string, extra: (o: ReturnType<typeof defaultStatsOpts>) => void = () => {}) => {
    const s = session(csv, { 填寫者: 'respondentName', 班長: 'choice' }, 'vote', { name: '幹部選舉' });
    const o = { ...defaultStatsOpts(), seed: 'draw-test' };
    extra(o);
    return voteReport(s, runVote(s, o), { school: '○○中學', date: new Date(2026, 11, 24) });
  };
  const find = <T extends string>(doc: ReturnType<typeof voteReport>, type: T) => doc.blocks.find((b) => b.type === type) as never;

  it('大字卡、百分比以計入票數為分母、當選列在最前面，第 2 頁有完整票數', () => {
    const doc = vote(['填寫者,班長', 'A,甲', 'B,乙', 'C,乙', 'D,丙'].join('\n'));
    expect(JSON.stringify(doc.blocks)).toContain('共 4 張票 · 產生日期 2026/12/24');
    expect((find(doc, 'winners') as { cards: unknown[] }).cards).toEqual([{ label: '班長 最多票', name: '乙', note: '2 票 · 50%' }]);
    expect((find(doc, 'bars') as { rows: { label: string; tag?: string }[] }).rows.map((r) => [r.label, r.tag])).toEqual([['乙', '最多票'], ['丙', undefined], ['甲', undefined]]);
    expect((find(doc, 'callout') as { text: string }).text).toBe('票數檢查：依目前設定的規則，沒有需要確認的票。無同票，未抽籤。');
    expect((find(doc, 'signatures') as { labels: string[] }).labels).toEqual(['導師簽名', '公布日期']);
    const json = JSON.stringify(doc.blocks);
    expect(json).toContain('計票明細（老師存查）');
    expect(json).toContain('計入 4 票 · 未投 0');
    expect(json).toContain('回覆 4 張，排除 0 張，手動調整 0 張。');
  });

  it('同票抽籤寫出抽籤編號與順序', () => {
    const doc = vote(['填寫者,班長', 'A,甲', 'B,乙'].join('\n'));
    expect((find(doc, 'callout') as { text: string }).text).toMatch(/班長同票抽籤，抽籤編號「draw-test」，順序：[甲乙]、[甲乙]。/);
  });

  it('同票改由老師指定但還沒指定：卡片寫待指定', () => {
    const doc = vote(['填寫者,班長', 'A,甲', 'B,乙'].join('\n'), (o) => (o.voteRules.tie = 'manual'));
    expect((find(doc, 'winners') as { cards: { name: string }[] }).cards.map((c) => c.name)).toEqual(['待指定']);
  });
});

describe('反向題在摘要與重點發現要看得出是反向計分後的數字（PR #433 審查）', () => {
  it('重點發現與兩張摘要卡都標「已反向計分」', () => {
    const s = session(['上課很無聊', '1', '1', '2', '1'].join('\n'), { 上課很無聊: 'score' }, 'opinion', { scale: { min: 1, max: 5 } });
    const o = { ...defaultStatsOpts(), reversed: [0] };
    const doc = opinionReport(s, opinionQuestions(s, o), emptyReview('s1'));
    const f = doc.blocks.find((b) => b.type === 'bullets');
    expect(f?.type === 'bullets' && f.items[0]).toContain('上課很無聊（已反向計分）平均');
    const kpis = doc.blocks.find((b) => b.type === 'kpis');
    expect(kpis?.type === 'kpis' && kpis.cards.map((c) => c.label)).toEqual(['上課很無聊（1～5，已反向計分）', '給 4–5 分（已反向計分）']);
  });
});
