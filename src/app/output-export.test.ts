// 輸出接線（src/app/output.ts、render.ts）與輸出檔內容的測試：2026-12-21 檢視的輸出類 issue。全部是虛構資料。
import { describe, expect, it } from 'vitest';
import { tableFromCsv } from '../core';
import { defaultStatsOpts, opinionQuestions, runVote } from './analysis';
import { analyzeColumns, detectScale } from './columns';
import { opinionSheets, voteSheets } from './output';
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
