import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTouchDevice, saveFile } from './share';
import { downloadBytes, downloadText } from './download';

function stubEnv(opts: {
  touch: boolean;
  share?: (d: ShareData) => Promise<void>;
  canShare?: boolean;
  maxTouchPoints?: number;
  fsa?: boolean;
}) {
  vi.stubGlobal('window', {
    matchMedia: (q: string) => ({ matches: q.includes('coarse') ? opts.touch : false }),
    ...(opts.fsa ? { showDirectoryPicker: () => undefined } : {}),
  });
  vi.stubGlobal('navigator', {
    maxTouchPoints: opts.maxTouchPoints ?? (opts.touch ? 5 : 0),
    share: opts.share,
    canShare: opts.share ? () => opts.canShare ?? true : undefined,
  });
  vi.stubGlobal(
    'File',
    class {
      constructor(
        public parts: unknown[],
        public name: string,
        public opts: unknown,
      ) {}
    },
  );
}

describe('saveFile（手機走分享、其餘下載）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('觸控裝置且支援分享檔案：開分享選單，不下載', async () => {
    const share = vi.fn(async () => {});
    stubEnv({ touch: true, share });
    const download = vi.fn();
    expect(await saveFile('a.sfh', '{}', 'application/json', download)).toBe('shared');
    expect(share).toHaveBeenCalledOnce();
    expect(download).not.toHaveBeenCalled();
  });

  it('使用者關掉分享選單：視為取消，不重複下載', async () => {
    stubEnv({ touch: true, share: async () => Promise.reject(new DOMException('x', 'AbortError')) });
    const download = vi.fn();
    expect(await saveFile('a.sfh', '{}', 'application/json', download)).toBe('cancelled');
    expect(download).not.toHaveBeenCalled();
  });

  it('不支援分享檔案或分享失敗：退回下載', async () => {
    stubEnv({ touch: true, share: async () => {}, canShare: false });
    const d1 = vi.fn();
    expect(await saveFile('a.sfh', '{}', 'application/json', d1)).toBe('downloaded');
    expect(d1).toHaveBeenCalledOnce();
    stubEnv({ touch: true, share: async () => Promise.reject(new DOMException('x', 'NotAllowedError')) });
    const d2 = vi.fn();
    expect(await saveFile('a.sfh', '{}', 'application/json', d2)).toBe('downloaded');
    expect(d2).toHaveBeenCalledOnce();
  });

  it('桌機（非觸控）一律下載，行為不變', async () => {
    const share = vi.fn(async () => {});
    stubEnv({ touch: false, share });
    const download = vi.fn();
    expect(await saveFile('a.sfh', '{}', 'application/json', download)).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
  });

  it('觸控筆電、Chromebook（主要指標是滑鼠或觸控板，有資料夾存取）：一律下載，不開分享選單（#344）', async () => {
    const share = vi.fn(async () => {});
    stubEnv({ touch: false, share, maxTouchPoints: 10, fsa: true });
    expect(isTouchDevice()).toBe(false);
    const download = vi.fn();
    expect(await saveFile('a.sfh', '{}', 'application/json', download)).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
  });

  it('有資料夾存取的瀏覽器即使主要指標是觸控也走下載（#344）', async () => {
    const share = vi.fn(async () => {});
    stubEnv({ touch: true, share, fsa: true });
    const download = vi.fn();
    expect(await saveFile('a.sfh', '{}', 'application/json', download)).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
  });
});


describe('下載（#344）', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('物件網址保留 30 秒以上才釋放', () => {
    vi.useFakeTimers();
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:x');
    const a = { click: vi.fn(), remove: vi.fn(), href: '', download: '' };
    vi.stubGlobal('document', { createElement: () => a, body: { append: () => undefined } });
    downloadText('a.sfh', '{}');
    downloadBytes('b.pdf', new Uint8Array([1]), 'application/pdf');
    expect(a.click).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(30_000);
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(15_000);
    expect(revoke).toHaveBeenCalledTimes(2);
  });
});
