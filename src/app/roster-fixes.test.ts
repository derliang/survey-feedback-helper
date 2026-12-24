// 名單、名額與改寫的資料正確性（#385～#388）。
import { describe, expect, it } from 'vitest';
import { appendRosterRows, parsePastedRoster } from './roster-input';

describe('貼上「加入名單」是加進去，不是整份取代（#385）', () => {
  it('原有的列（含手改）保留，完全相同的列不重複加', () => {
    const before = [{ class: '', seat: '1', name: 'QA甲改' }, { class: '', seat: '2', name: 'QA乙' }];
    const after = appendRosterRows(before, parsePastedRoster('2 QA乙\n3 QA丙', false));
    expect(after.map((r) => r.name)).toEqual(['QA甲改', 'QA乙', 'QA丙']);
  });
});
