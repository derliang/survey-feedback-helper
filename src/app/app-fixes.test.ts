// 2026-12-21 全面檢視（app 線）的修正測試：個別學生版本鍵、審稿指紋、設定接線等。全部是虛構資料。
import { describe, expect, it } from 'vitest';
import { defaultStatsOpts, runFeedback } from './analysis';
import { personalInputs } from './output';
import { emptyReview } from './review';
import { studentKey } from './student-key';
import { testSession } from './test-support';

const session = testSession;

const FB = ['填寫者,被評座號,被評者,內容,意見', '王大明,5,林雅婷,4,很好', '陳家豪,6,王小美,3,不錯'].join('\n');
const FB_ROLES = { 填寫者: 'respondentName', 被評座號: 'targetSeat', 被評者: 'targetName', 內容: 'score', 意見: 'comment' };

describe('輸出的個別學生版本鍵與編輯器一致（#268）', () => {
  it('表單沒有被評者班級欄、名單座號寫 05 時，輸出鍵等於編輯器鍵', () => {
    const rosterRows = [
      { class: '101', seat: '05', name: '林雅婷' },
      { class: '101', seat: '6', name: '王小美' },
    ];
    const s = session(FB, FB_ROLES, 'feedback', { rosterRows });
    const summary = runFeedback(s, defaultStatsOpts());
    const list = personalInputs(s, summary, emptyReview('s1'), 'teacher', []);
    expect(list.map((p) => p.overrideKey).sort()).toEqual(rosterRows.map(studentKey).sort());
  });
});
