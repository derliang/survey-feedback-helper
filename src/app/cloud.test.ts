// 雲端備份傳輸層：排隊中的呼叫要拿到「最新內容實際上傳」的結果（#275）。
import { describe, expect, it, vi } from 'vitest';

const sent: string[] = [];
let failNext = 0;
const gates: (() => void)[] = [];
vi.mock('../google', () => ({
  createGoogleServices: () => ({
    drive: {
      saveText: (_t: string, _f: string, text: string) =>
        new Promise<void>((res, rej) => {
          gates.push(() => {
            sent.push(text);
            if (failNext > 0) {
              failNext--;
              rej(new Error('network'));
            } else res();
          });
        }),
    },
  }),
}));
vi.mock('../google/quota', () => ({ classifySaveError: () => 'network' }));

import { hasPendingBackup, saveToDrive, setCloudToken } from './cloud';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('雲端備份排隊（#275）', () => {
  it('第一份失敗時，排隊的第二份也回報失敗，並在下次補送最新內容', async () => {
    setCloudToken('tok');
    failNext = 1;
    const r1 = saveToDrive('A');
    await flush();
    const r2 = saveToDrive('B');
    gates.shift()!();
    expect(await r1).toMatchObject({ status: 'failed' });
    expect(await r2).toMatchObject({ status: 'failed' });
    expect(sent).toEqual(['A']);
    expect(hasPendingBackup()).toBe(true);
    // 下一輪成功：送出最新的 C
    const r3 = saveToDrive('C');
    await flush();
    gates.shift()!();
    expect(await r3).toMatchObject({ status: 'saved' });
    expect(sent).toEqual(['A', 'C']);
    expect(hasPendingBackup()).toBe(false);
  });
  it('上傳中又存一次：同一輪補送最新一份，兩個呼叫都在最新一份上傳後才回 saved', async () => {
    sent.length = 0;
    const r1 = saveToDrive('X');
    await flush();
    const r2 = saveToDrive('Y');
    let r2done = false;
    void r2.then(() => (r2done = true));
    gates.shift()!();
    await flush();
    expect(r2done).toBe(false);
    gates.shift()!();
    expect(await r1).toMatchObject({ status: 'saved' });
    expect(await r2).toMatchObject({ status: 'saved' });
    expect(sent).toEqual(['X', 'Y']);
  });
});
