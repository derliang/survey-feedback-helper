// @vitest-environment node
// Google API 金鑰限制是帶路徑的網址；瀏覽器預設跨網站只送網域，選檔視窗會被拒（#407）。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('來源網址政策', () => {
  it('index.html 讓 https 請求帶完整頁面網址', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('<meta name="referrer" content="no-referrer-when-downgrade" />');
  });
});
