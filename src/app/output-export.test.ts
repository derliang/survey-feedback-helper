// 輸出接線（src/app/output.ts、render.ts）與輸出檔內容的測試：2026-12-21 檢視的輸出類 issue。全部是虛構資料。
import { describe, expect, it } from 'vitest';
import { tableFromCsv } from '../core';
import { defaultStatsOpts, opinionQuestions, runFeedback, runVote } from './analysis';
import { analyzeColumns, detectScale } from './columns';
import { classSummaryInput, displayTopic, opinionReport, opinionSheets, voteReport, voteSheets } from './output';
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
  it('評分題後面有分數分布表，列數等於量表點數', () => {
    const s = session(OPINION, OPINION_ROLES, 'opinion');
    const qs = opinionQuestions(s, defaultStatsOpts());
    const t = tableAfter(opinionReport(s, qs, emptyReview('s1')), '滿意度');
    expect(t?.type).toBe('table');
    if (t?.type !== 'table') return;
    expect(t.header).toEqual(['分數', '人數', '比例']);
    expect(t.rows).toHaveLength(s.scale.max - s.scale.min + 1);
    expect(t.rows.at(-1)).toEqual([String(s.scale.max), '2', '40%']);
  });
  it('有自訂量表標籤時，報告與 Excel 都帶標籤；沒自訂時維持只有分數', () => {
    const base = session(OPINION, OPINION_ROLES, 'opinion');
    const labels = Array.from({ length: base.scale.max - base.scale.min + 1 }, (_, i) => ({ value: base.scale.min + i, label: `第${i + 1}級` }));
    const s = { ...base, scaleLabels: labels };
    const qs = opinionQuestions(s, defaultStatsOpts());
    const t = tableAfter(opinionReport(s, qs, emptyReview('s1')), '滿意度');
    if (t?.type !== 'table') throw new Error('應有分布表');
    expect(t.rows.at(-1)![0]).toBe(`${s.scale.max} 第${labels.length}級`);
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
    expect(rep.title).toBe('分組專題報告 統計報告');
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
