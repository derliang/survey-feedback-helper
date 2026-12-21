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
