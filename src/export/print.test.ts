// 瀏覽器列印備用：頁尾（#299）與列印視窗的清理時機（#310）。printDoc 用假的 document／window 測，不需要瀏覽器。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { docToHtml, previewHtml, printDoc } from './print';
import type { DocModel } from './model';

const doc: DocModel = { blocks: [{ type: 'text', text: '內容', size: 11 }], footerText: '○○中學 八年三班 王<小明>', lineH: 18 };

describe('列印版頁尾（#299）', () => {
  it('頁尾文字（學校、班級、姓名）與頁碼放 @page 頁邊方塊，不用固定定位（會多印一張白紙）', () => {
    const html = docToHtml(doc);
    expect(html).toContain('@bottom-left{content:"○○中學 八年三班 王\\3c 小明\\3e "');
    expect(html).not.toContain('<div class="ft">');
    expect(html).not.toMatch(/\.ft\{position:fixed/);
    expect(html).toContain('counter(page)');
  });

  it('不支援頁邊方塊的瀏覽器：頁尾文字接在內容最後', () => {
    const html = docToHtml(doc, false);
    expect(html).toContain('<div class="ft">○○中學 八年三班 王&lt;小明&gt;</div>');
    expect(html).not.toContain('@bottom-left');
  });
});

describe('輸出頁成品預覽（5.42 D）', () => {
  it('和列印同一份內容，螢幕上依紙張寬度與邊界排版、頁尾接在最後', () => {
    const html = previewHtml(doc);
    expect(html).toContain('內容');
    expect(html).toContain('<div class="ft">');
    expect(html).toMatch(/body\{width:595(\.\d+)?pt;min-height:841(\.\d+)?pt;/);
  });
});

describe('列印視窗清理（#310）', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const fakeDom = () => {
    const listeners: Record<string, (() => void)[]> = {};
    const win = { onafterprint: null as null | (() => void), focus: vi.fn(), print: vi.fn() };
    const frame = {
      style: { cssText: '' },
      setAttribute: vi.fn(),
      remove: vi.fn(),
      contentWindow: win,
      onload: null as null | (() => void),
      srcdoc: '',
    };
    vi.stubGlobal('document', { createElement: () => frame, body: { appendChild: () => queueMicrotask(() => frame.onload?.()) } });
    vi.stubGlobal('window', {
      addEventListener: (t: string, fn: () => void) => (listeners[t] ??= []).push(fn),
      removeEventListener: (t: string, fn: () => void) => (listeners[t] = (listeners[t] ?? []).filter((f) => f !== fn)),
    });
    return { frame, win, fire: (t: string) => [...(listeners[t] ?? [])].forEach((f) => f()) };
  };

  it('列印對話框開著超過 60 秒也不移除 iframe；afterprint 後才清理，且只 resolve 一次', async () => {
    vi.useFakeTimers();
    const { frame, win } = fakeDom();
    const resolved = vi.fn();
    const p = printDoc(doc).then(resolved);
    await vi.advanceTimersByTimeAsync(0);
    expect(win.print).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(frame.remove).not.toHaveBeenCalled();
    win.onafterprint?.();
    win.onafterprint?.();
    await vi.advanceTimersByTimeAsync(2_000);
    await p;
    expect(frame.remove).toHaveBeenCalledTimes(1);
    expect(resolved).toHaveBeenCalledTimes(1);
  });

  it('不觸發 afterprint 的瀏覽器：主視窗重新取得焦點後清理；都沒有時 10 分鐘保險清理', async () => {
    vi.useFakeTimers();
    const a = fakeDom();
    const p = printDoc(doc);
    await vi.advanceTimersByTimeAsync(0);
    a.fire('focus');
    await vi.advanceTimersByTimeAsync(2_000);
    await p;
    expect(a.frame.remove).toHaveBeenCalledTimes(1);

    const b = fakeDom();
    const q = printDoc(doc);
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(b.frame.remove).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000 + 2_000);
    await q;
    expect(b.frame.remove).toHaveBeenCalledTimes(1);
  });
});
