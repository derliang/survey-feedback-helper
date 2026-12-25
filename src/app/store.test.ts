import { describe, expect, it } from 'vitest';
import { today } from './store';

describe('today（Issue #390）', () => {
  it('用本地日期，不用 UTC', () => {
    expect(today(new Date(2026, 11, 24, 7, 5))).toBe('2026-12-24');
  });
});
