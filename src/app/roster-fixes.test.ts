// 名單、名額與改寫的資料正確性（#385～#388）。
import { describe, expect, it } from 'vitest';
import { cannotRun, countInput, courseIssues, emptyCourseState } from './course-app';
import { testSession } from './test-support';
import { appendRosterRows, parsePastedRoster } from './roster-input';

describe('貼上「加入名單」是加進去，不是整份取代（#385）', () => {
  it('原有的列（含手改）保留，完全相同的列不重複加', () => {
    const before = [{ class: '', seat: '1', name: 'QA甲改' }, { class: '', seat: '2', name: 'QA乙' }];
    const after = appendRosterRows(before, parsePastedRoster('2 QA乙\n3 QA丙', false));
    expect(after.map((r) => r.name)).toEqual(['QA甲改', 'QA乙', 'QA丙']);
  });
});

describe('名額欄不偷改輸入（#386）', () => {
  it('負號與小數原樣保留，全形數字轉半形', () => {
    expect([countInput('-3'), countInput('1.5'), countInput('１２')]).toEqual(['-3', '1.5', '12']);
  });
  it('名額或最少人數不是整數就不能開始分配', () => {
    const s = testSession(['姓名,志願一', '甲,籃球', '乙,烘焙'].join('\n'), { 姓名: 'respondentName', 志願一: 'preference' }, 'course');
    for (const patch of [{ capacity: { 籃球: '-3', 烘焙: '2' } }, { capacity: { 籃球: '2', 烘焙: '2' }, minSize: { 籃球: '1.5' } }]) {
      const why = cannotRun(courseIssues(s, { ...emptyCourseState(), ...patch }));
      expect(why).toContain('整數');
    }
  });
});
