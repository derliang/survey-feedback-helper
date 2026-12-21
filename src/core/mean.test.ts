import { describe, expect, it } from 'vitest';
import { mean } from './mean';

describe('mean', () => {
  it('算出平均', () => {
    expect(mean([4, 5, 3])).toBe(4);
  });
  it('空陣列回傳 null', () => {
    expect(mean([])).toBeNull();
  });
});
