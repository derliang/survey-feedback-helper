import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { ASYNC_TOAST_GAP_MS, watchUnhandledRejections } from './crash';
import { backRoute } from '../ui/lazy-view';

describe('錯誤邊界與非同步例外（#350）', () => {
  it('回上一步：有資料時回準備頁，否則回首頁', () => {
    expect(backRoute('stats', true)).toBe('prepare');
    expect(backRoute('output', true)).toBe('prepare');
    expect(backRoute('prepare', true)).toBe('home');
    expect(backRoute('stats', false)).toBe('home');
    expect(backRoute('settings', true)).toBe('prepare');
  });

  it('沒有被接住的 Promise 失敗：提示一次，短時間內不重複', () => {
    const target = new EventTarget();
    const notify = vi.fn();
    let t = 0;
    const stop = watchUnhandledRejections(target, notify, () => t);
    target.dispatchEvent(new Event('unhandledrejection'));
    target.dispatchEvent(new Event('unhandledrejection'));
    expect(notify).toHaveBeenCalledOnce();
    t += ASYNC_TOAST_GAP_MS;
    target.dispatchEvent(new Event('unhandledrejection'));
    expect(notify).toHaveBeenCalledTimes(2);
    stop();
    t += ASYNC_TOAST_GAP_MS;
    target.dispatchEvent(new Event('unhandledrejection'));
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it('App 的路由區塊包在錯誤邊界裡，main.tsx 有監聽非同步例外', () => {
    const app = readFileSync('src/ui/App.tsx', 'utf8');
    const start = app.indexOf('<ScreenBoundary');
    const end = app.indexOf('</ScreenBoundary>');
    expect(start).toBeGreaterThan(0);
    for (const v of ['<Home />', '<StatsView />', '<OutputView />', '<Prepare />', '<Settings />']) {
      const i = app.indexOf(v);
      expect(i > start && i < end, v).toBe(true);
    }
    expect(readFileSync('src/main.tsx', 'utf8')).toMatch(/watchUnhandledRejections\(window/);
  });
});
