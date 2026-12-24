import { describe, expect, it } from 'vitest';
import { LIKERT5_AGREE, validateLabels } from './scale';



describe('量表標籤', () => {
  it('validateLabels：重複分數、空白標籤、重複標籤', () => {
    expect(validateLabels(LIKERT5_AGREE)).toEqual([]);
    expect(validateLabels([])).toEqual([]);
    expect(validateLabels([{ value: 1, label: 'a' }, { value: 1, label: 'b' }])).toEqual([{ code: 'dupScore', value: 1 }]);
    expect(validateLabels([{ value: 1, label: ' ' }])).toEqual([{ code: 'blankLabel', value: 1 }]);
    expect(validateLabels([{ value: 1, label: '好' }, { value: 2, label: '好 ' }])).toEqual([{ code: 'dupLabel', label: '好 ' }]);
  });
});

import { SCALE_PRESETS, sanitizeScaleLabels, scoreText } from './scale';
describe('量表標籤顯示（稿 11d）', () => {
  it('沒自訂：1～5 用同意程度預設，其他量表只顯示分數', () => {
    expect(scoreText({ min: 1, max: 5 }, 5, null)).toBe('5 非常同意');
    expect(scoreText({ min: 1, max: 7 }, 5, null)).toBe('5');
  });
  it('有自訂就用自訂，沒填的分數只顯示數字', () => {
    expect(scoreText({ min: 1, max: 5 }, 1, SCALE_PRESETS.freq)).toBe('1 從不');
    expect(scoreText({ min: 1, max: 7 }, 7, [{ value: 7, label: '極好' }])).toBe('7 極好');
    expect(scoreText({ min: 1, max: 7 }, 3, [{ value: 7, label: '極好' }])).toBe('3');
    expect(scoreText({ min: 1, max: 5 }, 2, [{ value: 2, label: '  ' }])).toBe('2');
  });
  it('三組預設各五個分數且標籤不重複', () => {
    for (const p of Object.values(SCALE_PRESETS)) expect(p.map((x) => x.value)).toEqual([1, 2, 3, 4, 5]);
  });
  it('sanitizeScaleLabels 丟掉壞資料', () => {
    expect(sanitizeScaleLabels([{ value: 1, label: 'a' }, { value: 'x' }, 3])).toEqual([{ value: 1, label: 'a' }]);
    expect(sanitizeScaleLabels('x')).toBeNull();
    expect(sanitizeScaleLabels([])).toBeNull();
  });
});
