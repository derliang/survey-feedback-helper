import { describe, expect, it } from 'vitest';
import { migrateStudentKeys, overrideKeyFor, studentKey } from './student-key';

describe('個別學生版本的鍵（#268）', () => {
  it('編輯器（名單列）與輸出（被評者）組出同一個鍵', () => {
    const roster = [
      { class: '101', seat: '05', name: '王小明' },
      { class: '101', seat: '6', name: '林雅婷' },
    ];
    const editorKeys = roster.map(studentKey);
    // 單班報告回饋：表單沒有被評者班級欄，座號寫 5
    const outputKeys = [
      { class: null, seat: 5, name: '王小明' },
      { class: null, seat: '6', name: '林雅婷' },
    ].map((p) => overrideKeyFor(p, roster));
    expect(outputKeys).toEqual(editorKeys);
    expect(editorKeys).toEqual(['101-5', '101-6']);
  });
  it('名單對不到時用問卷資料本身；沒有班級時改用姓名', () => {
    expect(overrideKeyFor({ class: '102', seat: '3', name: '陳怡君' }, [])).toBe('102-3');
    expect(studentKey({ class: '', seat: '3', name: '陳 怡君' })).toBe('|陳怡君');
  });
  it('同名時以座號分人', () => {
    const roster = [
      { class: '101', seat: '3', name: '王小明' },
      { class: '101', seat: '9', name: '王小明' },
    ];
    expect(overrideKeyFor({ class: null, seat: '09', name: '王小明' }, roster)).toBe('101-9');
  });
  it('舊鍵搬到新鍵，新鍵已有資料就不動', () => {
    const rows = [
      { class: '101', seat: '05', name: '王小明' },
      { class: '101', seat: '07', name: '林雅婷' },
    ];
    const m = migrateStudentKeys({ '101-05': 'old', '101-07': 'old7', '101-7': 'new7' }, rows);
    expect(m).toEqual({ '101-5': 'old', '101-07': 'old7', '101-7': 'new7' });
    const same = { '101-5': 'x' };
    expect(migrateStudentKeys(same, rows)).toBe(same);
  });
});
