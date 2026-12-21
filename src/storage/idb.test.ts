import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeIdb, idbGet, idbSet } from './idb';

/** 最小的假 IndexedDB：記錄 open 次數，資料放 Map。 */
function fakeIndexedDb() {
  const data = new Map<string, unknown>();
  const stats = { opens: 0, closes: 0 };
  const db = {
    onclose: null as null | (() => void),
    onversionchange: null as null | (() => void),
    close: () => void stats.closes++,
    createObjectStore: () => undefined,
    transaction() {
      const tx = {
        oncomplete: null as null | (() => void),
        onerror: null,
        objectStore: () => ({
          get(key: string) {
            const req = { result: data.get(key), onsuccess: null as null | (() => void), onerror: null };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
          put(value: unknown, key: string) {
            data.set(key, value);
            queueMicrotask(() => tx.oncomplete?.());
          },
        }),
      };
      return tx;
    },
  };
  const indexedDB = {
    open() {
      stats.opens++;
      const req = { result: db, onsuccess: null as null | (() => void), onerror: null, onupgradeneeded: null };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    },
  };
  return { indexedDB, stats, db };
}

describe('IndexedDB 連線（#343）', () => {
  afterEach(async () => {
    await closeIdb();
    vi.unstubAllGlobals();
  });

  it('多次讀寫只開一次連線', async () => {
    const f = fakeIndexedDb();
    vi.stubGlobal('indexedDB', f.indexedDB);
    await idbSet('folder', 1);
    expect(await idbGet('folder')).toBe(1);
    await idbSet('folder', 2);
    expect(await idbGet('folder')).toBe(2);
    expect(f.stats.opens).toBe(1);
  });

  it('其他分頁要求升版時關閉連線，下次重開', async () => {
    const f = fakeIndexedDb();
    vi.stubGlobal('indexedDB', f.indexedDB);
    await idbGet('x');
    f.db.onversionchange?.();
    expect(f.stats.closes).toBe(1);
    await idbGet('x');
    expect(f.stats.opens).toBe(2);
  });
});
