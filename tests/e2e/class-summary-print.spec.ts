// 班級總表的瀏覽器列印版：35 人＝2 頁，和 PDF、Word 一致（D2）。虛構資料。
import { expect, test } from '@playwright/test';
import { docToHtml } from '../../src/export/print';
import { classSummaryDoc } from '../../src/export/templates';
import { fakeClassSummary } from '../../src/export/test-support';

test('35 人的班級總表列印兩頁', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '列印備用是桌機功能，page.pdf 只有 Chromium 有');
  await page.setContent(docToHtml(classSummaryDoc(fakeClassSummary(35))));
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true })) }).promise;
  expect(pdf.numPages).toBe(2);
});
