import { afterEach, describe, expect, it, vi } from 'vitest';
import { askWindowCount, checkForUpdate, isPrecachedMessage, scheduleUpdateChecks, UPDATE_CHECK_EVERY_MS, VISIBLE_RECHECK_MS } from './register-sw';

describe('問等待中的新版：開著幾個視窗（#339）', () => {
  it('新版 SW 回報視窗數', async () => {
    const worker = {
      postMessage: (msg: unknown, ports: MessagePort[]) => {
        expect(msg).toEqual({ type: 'COUNT_WINDOWS' });
        ports[0]!.postMessage({ windows: 3 });
      },
    };
    expect(await askWindowCount(worker)).toBe(3);
  });

  it('沒有回應時當成有多個視窗（保守起見不自動換版）', async () => {
    const worker = { postMessage: () => undefined };
    expect(await askWindowCount(worker, 10)).toBeGreaterThan(1);
  });

  it('postMessage 丟錯時也當成多個視窗', async () => {
    const worker = {
      postMessage: () => {
        throw new Error('x');
      },
    };
    expect(await askWindowCount(worker, 10)).toBeGreaterThan(1);
  });
});

describe('已可離線使用：等 SW 回報全部快取好（#340）', () => {
  it('只認 PRECACHED 訊息', () => {
    expect(isPrecachedMessage({ type: 'PRECACHED', build: 'abc' })).toBe(true);
    expect(isPrecachedMessage({ type: 'OTHER' })).toBe(false);
    expect(isPrecachedMessage(null)).toBe(false);
    expect(isPrecachedMessage('PRECACHED')).toBe(false);
  });
});

describe('主動檢查新版（#355）', () => {
  afterEach(() => vi.useRealTimers());

  function fakeDoc() {
    const listeners = new Set<() => void>();
    return {
      visibilityState: 'visible' as DocumentVisibilityState,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      fire() {
        for (const fn of listeners) fn();
      },
      listeners,
    };
  }

  it('每小時檢查一次', () => {
    vi.useFakeTimers();
    const update = vi.fn(() => Promise.resolve());
    const doc = fakeDoc();
    const stop = scheduleUpdateChecks(update, doc);
    expect(update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(UPDATE_CHECK_EVERY_MS);
    expect(update).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(UPDATE_CHECK_EVERY_MS);
    expect(update).toHaveBeenCalledTimes(2);
    stop();
    vi.advanceTimersByTime(UPDATE_CHECK_EVERY_MS);
    expect(update).toHaveBeenCalledTimes(2);
    expect(doc.listeners.size).toBe(0);
  });

  it('切回畫面時，距離上次檢查超過 10 分鐘才檢查', () => {
    vi.useFakeTimers();
    const update = vi.fn(() => Promise.resolve());
    const doc = fakeDoc();
    scheduleUpdateChecks(update, doc);
    vi.advanceTimersByTime(VISIBLE_RECHECK_MS - 1000);
    doc.fire();
    expect(update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    doc.visibilityState = 'hidden';
    doc.fire();
    expect(update).not.toHaveBeenCalled();
    doc.visibilityState = 'visible';
    doc.fire();
    expect(update).toHaveBeenCalledTimes(1);
    doc.fire();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('檢查失敗（離線）不丟錯', () => {
    vi.useFakeTimers();
    const update = vi.fn(() => Promise.reject(new Error('offline')));
    scheduleUpdateChecks(update, fakeDoc());
    expect(() => vi.advanceTimersByTime(UPDATE_CHECK_EVERY_MS)).not.toThrow();
  });

  it('「檢查更新」：線上版本不同就回報有新版，並要求瀏覽器檢查 sw.js', async () => {
    const update = vi.fn(() => Promise.resolve());
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.cache).toBe('no-store');
      return new Response(JSON.stringify({ version: '9.9.9', commit: 'x' }));
    });
    expect(await checkForUpdate('0.2.21', fetchFn, update)).toEqual({ state: 'newer', online: '9.9.9' });
    expect(String(fetchFn.mock.calls[0]![0])).toMatch(/version\.json$/);
    expect(update).toHaveBeenCalledOnce();
  });

  it('「檢查更新」：同版回報已是最新；連不上回報失敗', async () => {
    const same = async () => new Response(JSON.stringify({ version: '0.2.21' }));
    expect(await checkForUpdate('0.2.21', same)).toEqual({ state: 'latest', online: '0.2.21' });
    const down = async () => new Response('x', { status: 404 });
    expect((await checkForUpdate('0.2.21', down)).state).toBe('failed');
    const offline = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect((await checkForUpdate('0.2.21', offline)).state).toBe('failed');
  });
});

describe('第一次安裝不跳「有新版本」（#447）', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.resetModules();
  });

  /** 假的註冊：回傳 reg、讓新版 SW 走到 installed 的 install()。 */
  async function setup(oldWorker: object | null) {
    vi.useFakeTimers();
    vi.resetModules();
    const found = new Set<() => void>();
    const changed = new Set<() => void>();
    const worker = {
      state: 'installing',
      addEventListener: (_: string, fn: () => void) => changed.add(fn),
      postMessage: (_: unknown, ports: MessagePort[]) => ports[0]?.postMessage({ windows: 1 }),
    };
    const reg = {
      installing: worker as object | null,
      waiting: null as object | null,
      active: oldWorker,
      update: () => Promise.resolve(),
      addEventListener: (_: string, fn: () => void) => found.add(fn),
    };
    const sw = { controller: oldWorker, register: async () => reg, addEventListener: () => undefined, startMessages: () => undefined };
    vi.stubGlobal('navigator', { serviceWorker: sw });
    const onWaiting = vi.fn();
    const { registerAssetCache } = await import('./register-sw');
    await registerAssetCache(onWaiting);
    const install = () => {
      for (const fn of found) fn();
      // WebKit：事件送到時 controller 可能已經有值
      sw.controller ??= worker;
      worker.state = 'installed';
      reg.installing = null;
      reg.waiting = worker;
      for (const fn of changed) fn();
    };
    return { install, onWaiting };
  }

  it('沒有舊版（reg.active 是空的）：controller 已有值也不提示', async () => {
    const { install, onWaiting } = await setup(null);
    install();
    vi.useRealTimers();
    await new Promise((r) => setTimeout(r, 20));
    expect(onWaiting).not.toHaveBeenCalled();
  });

  it('有舊版在運作：新版裝好照樣提示', async () => {
    const { install, onWaiting } = await setup({});
    install();
    vi.useRealTimers();
    await vi.waitFor(() => expect(onWaiting).toHaveBeenCalledTimes(1));
  });
});
