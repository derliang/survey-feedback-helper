import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// #356：網頁外殼——載入失敗時有下一步、noscript、description、暗色 theme-color、manifest id
const html = readFileSync('index.html', 'utf8');

describe('網頁外殼（#356）', () => {
  it('有 noscript、description 與亮暗兩種 theme-color', () => {
    expect(html).toMatch(/<noscript>[\s\S]*JavaScript[\s\S]*<\/noscript>/);
    expect(html).toMatch(/<meta name="description" content="[^"]{20,}"/);
    expect(html).toMatch(/<meta name="theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: light\)"/i);
    expect(html).toMatch(/<meta name="theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: dark\)"/i);
  });

  it('manifest 有固定的 id，以後改 start_url 也不會變成另一個 App', () => {
    const m = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as { id?: string };
    expect(m.id).toBe('./');
  });

  it('載入保險是外部檔案（CSP 不允許內嵌腳本），且在主程式之前載入', () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    const boot = html.indexOf('boot-check.js');
    expect(boot).toBeGreaterThan(0);
    expect(boot).toBeLessThan(html.indexOf('type="module"'));
  });

  function runBoot(appRendered: boolean) {
    const els: Record<string, { hidden: boolean; addEventListener: (t: string, f: () => void) => void; click?: () => void }> = {};
    const el = (key: string) => {
      const listeners: (() => void)[] = [];
      return (els[key] ??= { hidden: key !== 'wait', addEventListener: (_t, f) => listeners.push(f), click: () => listeners.forEach((f) => f()) });
    };
    const box = appRendered ? null : { querySelector: (sel: string) => el(/fail/.test(sel) ? 'fail' : /reload/.test(sel) ? 'reload' : /wait/.test(sel) ? 'wait' : 'other') };
    const errorListeners: ((e: { target: unknown }) => void)[] = [];
    const reload = vi.fn();
    const ctx = {
      document: { querySelector: (sel: string) => (sel === '.boot-static' ? box : null) },
      window: { addEventListener: (t: string, f: (e: { target: unknown }) => void) => t === 'error' && errorListeners.push(f) },
      location: { reload },
      setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    };
    vm.runInNewContext(readFileSync('public/boot-check.js', 'utf8'), ctx);
    return { els, errorListeners, reload };
  }

  it('主程式 15 秒內沒畫出畫面：顯示下一步說明與「重新整理」', () => {
    vi.useFakeTimers();
    const { els, reload } = runBoot(false);
    vi.advanceTimersByTime(14_000);
    expect(els.fail?.hidden ?? true).toBe(true);
    vi.advanceTimersByTime(1_500);
    expect(els.fail!.hidden).toBe(false);
    expect(els.reload!.hidden).toBe(false);
    expect(els.wait!.hidden).toBe(true);
    els.reload!.click!();
    expect(reload).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('主程式檔案載入失敗（404、被擋）時立刻顯示，不必等 15 秒', () => {
    vi.useFakeTimers();
    const { els, errorListeners } = runBoot(false);
    errorListeners.forEach((f) => f({ target: { tagName: 'SCRIPT' } }));
    expect(els.fail!.hidden).toBe(false);
    vi.useRealTimers();
  });

  it('主程式已經畫好就什麼都不做', () => {
    vi.useFakeTimers();
    const { els } = runBoot(true);
    vi.advanceTimersByTime(20_000);
    expect(els.fail).toBeUndefined();
    vi.useRealTimers();
  });
});
