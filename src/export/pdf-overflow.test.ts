// PDF 文字不得超出右邊界；標題不出現「回饋回饋單」。全部是虛構資料。
import { describe, expect, it } from 'vitest';
import { builtinTemplates } from '../editor/builtin';
import { classDocFromTemplate, personalDocFromTemplate } from '../app/render';
import { loadFonts } from '../fonts/loader';
import { contentWidth, pageOf, tidyFilled } from './model';
import { renderPdf } from './pdf';
import { fakeClassSummary, nodeFontSource, stressFeedback } from './test-support';

const LONG = ['fi fl ffi office affluent final '.repeat(8), 'fi'.repeat(150), 'x'.repeat(200), 'W'.repeat(160), `https://example.com/${'a1b2c3d4e5'.repeat(30)}`];

describe('PDF 長英數字串不超出右邊界', () => {
  it('內建範本：每個字的右緣都在版心內，數字與連字原樣抽得出來', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const inp = stressFeedback();
    inp.praise = [...inp.praise, ...LONG];
    for (const tpl of builtinTemplates()) {
      const isClass = tpl.name.includes('總表');
      const doc = isClass ? classDocFromTemplate(tpl, fakeClassSummary(12), { version: 'teacher' }) : personalDocFromTemplate(tpl, inp, { version: 'student' });
      const page = pageOf(doc);
      const right = page.mx + contentWidth(page);
      const pdf = await pdfjs.getDocument({ data: new Uint8Array((await renderPdf(doc, fonts)).bytes), useSystemFonts: false }).promise;
      let all = '';
      for (let p = 1; p <= pdf.numPages; p++) {
        const tc = await (await pdf.getPage(p)).getTextContent();
        for (const it of tc.items as { str?: string; transform?: number[]; width?: number }[]) {
          if (!it.str?.trim()) continue;
          all += it.str;
          expect(it.transform![4]! + (it.width ?? 0), `${tpl.name}：${it.str}`).toBeLessThanOrEqual(right + 0.5);
        }
      }
      if (!isClass) for (const s of ['office', 'a1b2c3d4e5']) expect(all).toContain(s);
    }
  }, 60_000);
});

describe('標題不重複「回饋」', () => {
  it('事項名稱以「回饋」結尾', () => {
    expect(tidyFilled('王小明 的期末回饋回饋單')).toBe('王小明 的期末回饋單');
    expect(tidyFilled('王小明 的回饋單回饋單')).toBe('王小明 的回饋單');
    expect(tidyFilled('王小明 的小組報告回饋單')).toBe('王小明 的小組報告回饋單');
  });
});
