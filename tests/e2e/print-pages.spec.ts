// 列印版不得多印只有頁尾的白紙（D7）。用瀏覽器實際排版後數頁數；虛構資料。
import { expect, test } from '@playwright/test';
import { docToHtml } from '../../src/export/print';

test('一頁的內容只印一頁，頁尾文字在同一頁', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '列印備用是桌機功能，page.pdf 只有 Chromium 有');
  await page.setContent(docToHtml({ blocks: [{ type: 'text', text: '內容', size: 11 }], footerText: 'Demo footer', lineH: 18 }));
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true })) }).promise;
  expect(pdf.numPages).toBe(1);
  const items = (await (await pdf.getPage(1)).getTextContent()).items as { str: string }[];
  expect(items.map((i) => i.str).join('')).toContain('Demo footer');
});
