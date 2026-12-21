import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { APP_CSP, PRIVACY_CSP, cspDirectives, injectCsp } from './csp';

describe('內容安全政策（#347）', () => {
  const d = cspDirectives(APP_CSP);

  it('只允許自己的程式與 Google 登入、Picker 用到的網域執行腳本；不允許 eval 與內嵌腳本', () => {
    expect(d['script-src']).toEqual(expect.arrayContaining(["'self'", "'wasm-unsafe-eval'", 'https://accounts.google.com', 'https://apis.google.com']));
    expect(APP_CSP).not.toMatch(/'unsafe-eval'/);
    expect(d['script-src']).not.toContain("'unsafe-inline'");
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['base-uri']).toEqual(["'self'"]);
  });

  it('Google 試算表、雲端硬碟 API 與 Picker 視窗都放行', () => {
    expect(d['connect-src']).toEqual(expect.arrayContaining(['https://sheets.googleapis.com', 'https://www.googleapis.com', 'https://accounts.google.com']));
    expect(d['frame-src']).toEqual(expect.arrayContaining(['https://accounts.google.com', 'https://docs.google.com', 'https://drive.google.com']));
  });

  it('建置時把 CSP 放在 <head> 最前面（在任何 script、style 之前）', () => {
    const html = injectCsp('<!doctype html><html><head>\n<meta charset="UTF-8" />\n<style>x{}</style></head><body><script src="a.js"></script></body></html>', APP_CSP);
    const meta = html.indexOf('http-equiv="Content-Security-Policy"');
    expect(meta).toBeGreaterThan(html.indexOf('charset'));
    expect(meta).toBeLessThan(html.indexOf('<style>'));
    expect(html).toContain(APP_CSP.replace(/"/g, '&quot;'));
    expect(() => injectCsp('<html><head></head></html>', APP_CSP)).toThrow();
  });

  it('隱私權頁面也有 CSP，且不允許任何腳本', () => {
    const html = readFileSync('public/privacy.html', 'utf8');
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${PRIVACY_CSP}" />`);
    expect(cspDirectives(PRIVACY_CSP)['script-src']).toEqual(["'none'"]);
  });

  it('dangerouslySetInnerHTML 只出現在 SafeSvg 元件裡', async () => {
    const { execFileSync } = await import('node:child_process');
    const hits = execFileSync('git', ['grep', '--untracked', '-l', 'dangerouslySetInnerHTML', '--', 'src/**/*.tsx'], { encoding: 'utf8' }).trim().split('\n');
    expect(hits).toEqual(['src/ui/parts/SafeSvg.tsx']);
  });
});

describe('SafeSvg 的最後一道檢查（#347）', () => {
  it('一般圖表 SVG（題目已跳脫）照常顯示', async () => {
    const { isSafeSvg } = await import('../ui/parts/safe-svg');
    expect(isSafeSvg('<svg viewBox="0 0 10 10"><text style="fill:#333">&lt;img src=x onerror=alert(1)&gt;</text></svg>')).toBe(true);
  });

  it('含腳本、事件屬性或 javascript: 連結的 SVG 不顯示', async () => {
    const { isSafeSvg } = await import('../ui/parts/safe-svg');
    expect(isSafeSvg('<svg><script>alert(1)</script></svg>')).toBe(false);
    expect(isSafeSvg('<svg><img src=x onerror=alert(1)></svg>')).toBe(false);
    expect(isSafeSvg('<svg><rect ONload = "x"/></svg>')).toBe(false);
    expect(isSafeSvg('<svg><a href="javascript:alert(1)">x</a></svg>')).toBe(false);
    expect(isSafeSvg('<svg><foreignObject><div/></foreignObject></svg>')).toBe(false);
    expect(isSafeSvg('<div>x</div>')).toBe(false);
  });
});
