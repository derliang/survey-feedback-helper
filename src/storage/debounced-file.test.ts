import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDebouncedFile, flushAllDebounced, pendingDebouncedWrites } from './debounced-file';

describe('延遲寫檔（#279、#287）', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('連續排程只寫最後一次', async () => {
    const f = createDebouncedFile(500);
    const out: string[] = [];
    for (const v of ['a', 'b', 'c']) f.schedule(async () => void out.push(v));
    expect(f.pending()).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(out).toEqual(['c']);
    expect(f.pending()).toBe(false);
  });
  it('排程期間算未存，flush 立即寫', async () => {
    const f = createDebouncedFile(500);
    const out: string[] = [];
    f.schedule(async () => void out.push('x'));
    expect(pendingDebouncedWrites()).toBeGreaterThan(0);
    await f.flush();
    expect(out).toEqual(['x']);
    expect(f.pending()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(out).toEqual(['x']);
  });
  it('cancel 不寫；flushAll 送出全部', async () => {
    const a = createDebouncedFile();
    const b = createDebouncedFile();
    const out: string[] = [];
    a.schedule(async () => void out.push('a'));
    a.cancel();
    b.schedule(async () => void out.push('b'));
    await flushAllDebounced();
    expect(out).toEqual(['b']);
  });
  it('前一份還在寫時，下一份等它寫完才寫', async () => {
    const f = createDebouncedFile(10);
    const out: string[] = [];
    let release!: () => void;
    f.schedule(() => new Promise<void>((r) => (release = () => (out.push('1'), r()))));
    await vi.advanceTimersByTimeAsync(10);
    f.schedule(async () => void out.push('2'));
    const done = f.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(out).toEqual([]);
    release();
    await done;
    expect(out).toEqual(['1', '2']);
  });
});
