import { fixed1 } from './text';
import { describe, expect, it } from 'vitest';
import { pushTo } from './util';

describe('pushTo（Issue #263）', () => {
  it('同一鍵累加到同一個陣列，不複製', () => {
    const m = new Map<string, number[]>();
    pushTo(m, 'a', 1);
    const first = m.get('a');
    pushTo(m, 'a', 2);
    pushTo(m, 'b', 3);
    expect(m.get('a')).toBe(first);
    expect(Object.fromEntries(m)).toEqual({ a: [1, 2], b: [3] });
  });
});

describe('平均分數只有一套進位（Issue #379）', () => {
  it('19 個 5 分加 1 個 6 分顯示 5.1', () => {
    expect(fixed1((19 * 5 + 6) / 20)).toBe('5.1');
  });
});
