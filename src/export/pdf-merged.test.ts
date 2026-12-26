// 全班合併成一個 PDF（DESIGN.md 5.52）：勾與不勾的總頁數、每人起始頁為奇數。全部是虛構資料。
import { describe, expect, it } from 'vitest';
import { builtinTemplates } from '../editor/builtin';
import { personalDocFromTemplate } from '../app/render';
import { loadFonts } from '../fonts/loader';
import { BatchPartialError, renderBatchMerged } from './batch';
import type { DocModel } from './model';
import { renderPdfMany } from './pdf';
import { nodeFontSource, stressFeedback } from './test-support';

const template = builtinTemplates().find((t) => !t.name.includes('總表'))!;

/** 指定頁數的一份虛構回饋單：第 1 頁是範本排出的內容，之後每頁一個換頁加一行字。 */
function sheet(name: string, pages: number): DocModel {
  const base = personalDocFromTemplate(template, { ...stressFeedback(), student: { seat: '1', name }, praise: ['很清楚'], advice: [], teacherComment: undefined, items: [] }, { version: 'student' });
  const extra = Array.from({ length: pages - 1 }, (_, i) => [{ type: 'pagebreak' as const }, { type: 'text' as const, text: `${name}第${i + 2}張`, size: 11 }]).flat();
  return { ...base, blocks: [...base.blocks, ...extra] };
}

async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const out: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    out.push((tc.items as { str?: string }[]).map((i) => i.str ?? '').join(''));
  }
  return out;
}

/** 每個人第 1 頁在整份裡的頁碼（從 1 起）：頁尾寫「第 1 頁，共 n 頁」的那些頁。 */
const starts = (texts: string[]) => texts.flatMap((t, i) => (/第 1 頁，共 \d+ 頁/.test(t) ? [i + 1] : []));

describe('全班合併 PDF', () => {
  const docs = () => [sheet('甲小明', 1), sheet('乙小華', 2), sheet('丙小美', 3), sheet('丁小安', 1)];

  it('雙面列印：奇數頁的人後面補一張空白頁（最後一人不補），每人都從正面開始', async () => {
    const r = await renderPdfMany(docs(), await loadFonts(nodeFontSource), { duplex: true });
    expect(r.pagesPerDoc).toEqual([1, 2, 3, 1]);
    expect([r.pageCount, r.blankPages]).toEqual([9, 2]);
    const texts = await pageTexts(r.bytes);
    expect(texts).toHaveLength(9);
    expect(starts(texts)).toEqual([1, 3, 5, 9]);
    expect([texts[1], texts[7]]).toEqual(['', '']); // 完全空白
    // 依傳入順序，頁碼照各自那一份
    expect(texts[0]).toContain('甲小明');
    expect(texts[3]).toContain('第 2 頁，共 2 頁');
    expect(texts[8]).toContain('丁小安');
  }, 60_000);

  it('不勾：不補空白頁', async () => {
    const r = await renderPdfMany(docs(), await loadFonts(nodeFontSource), { duplex: false });
    expect([r.pageCount, r.blankPages]).toEqual([7, 0]);
    expect(starts(await pageTexts(r.bytes))).toEqual([1, 2, 4, 7]);
  }, 60_000);

  it('字型整份只嵌一次：8 人的檔案不到 1 人的兩倍', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const one = await renderPdfMany([sheet('甲小明', 1)], fonts);
    const eight = await renderPdfMany(Array.from({ length: 8 }, () => sheet('甲小明', 1)), fonts);
    expect(eight.bytes.length).toBeLessThan(one.bytes.length * 2);
  }, 60_000);

  it('中途失敗：帶出前面已完成的部分（含空白頁不留在最後）', async () => {
    const bad = sheet('壞掉', 1);
    bad.blocks = [...bad.blocks, { type: 'image', png: new Uint8Array([1, 2, 3]), w: 10, h: 10 }];
    const items = [sheet('甲小明', 1), bad].map((doc, i) => ({ name: `${i + 1}`, doc }));
    const err = await renderBatchMerged(items, await loadFonts(nodeFontSource), { duplex: true, title: 't' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BatchPartialError);
    const e = err as BatchPartialError;
    expect([e.done, e.total, e.ext]).toEqual([1, 2, 'pdf']);
    expect(await pageTexts(e.partialZip!)).toHaveLength(1);
  }, 60_000);
});
