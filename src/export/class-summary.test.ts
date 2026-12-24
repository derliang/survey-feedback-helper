// 班級總表固定版面（D2）：第 1 頁摘要、之後逐人分數；PDF 與 Word 用同一組分頁點。全部是虛構資料。
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { loadFonts } from '../fonts/loader';
import { renderDocx } from './docx';
import { renderPdf } from './pdf';
import { classSummaryDoc } from './templates';
import { fakeClassSummary, nodeFontSource, tablesOf } from './test-support';

const docxPages = async (bytes: Uint8Array) => (strFromU8(unzipSync(bytes)['word/document.xml']!).match(/<w:pageBreakBefore\/>/g) ?? []).length + 1;

describe('班級總表固定版面', () => {
  it('35 人＝2 頁；人數多就續頁；Word 的強制分頁數和 PDF 頁數一致', async () => {
    const fonts = await loadFonts(nodeFontSource);
    for (const [n, pages] of [[1, 2], [35, 2], [38, 2], [45, 3], [90, 4]] as const) {
      const doc = classSummaryDoc(fakeClassSummary(n));
      expect((await renderPdf(doc, fonts)).pageCount, `PDF ${n} 人`).toBe(pages);
      expect(await docxPages(await renderDocx(doc)), `Word ${n} 人`).toBe(pages);
    }
  }, 120_000);

  it('依座號分左右兩欄，班級平均只在最後一欄末列；標出全班最高與低於平均 1 分以上', () => {
    const inp = fakeClassSummary(4);
    inp.items = ['內容'];
    inp.students = [9, 8, 6, 9].map((v, i) => ({ seat: i + 1, name: `學生${i + 1}`, values: [v], mean: v }));
    inp.classMeans = [8];
    const [left, right] = tablesOf(classSummaryDoc(inp).blocks);
    expect(left!.rows.map((r) => r[0])).toEqual(['1', '2']);
    expect(right!.rows.map((r) => r[1])).toEqual(['學生3', '學生4', '班級平均']);
    const marks = [...left!.marks!, ...right!.marks!].map((r) => r[2]);
    expect(marks).toEqual(['best', null, 'low', 'best']);
  });

  it('低分門檻是滿分的 10%、最少 1 分；圖例寫出實際分數', () => {
    for (const [scaleMax, values, mean, marked, legend] of [
      [100, [95, 82, 75, 88], 85, ['best', null, 'low', null], '低 10 分以上'],
      [5, [5, 4.2, 3, 4], 4, ['best', null, 'low', null], '低 1 分以上'],
      [15, [15, 11, 10.5, 12], 12, ['best', null, 'low', null], '低 1.5 分以上'],
    ] as const) {
      const inp = { ...fakeClassSummary(4), scaleMax };
      inp.items = ['內容'];
      inp.students = values.map((v, i) => ({ seat: i + 1, name: `學生${i + 1}`, values: [v], mean: v }));
      inp.classMeans = [mean];
      const doc = classSummaryDoc(inp);
      const marks = tablesOf(doc.blocks).flatMap((t) => t.marks ?? []).slice(0, 4).map((r) => r[2]);
      expect(marks, `滿分 ${scaleMax}`).toEqual(marked);
      expect(JSON.stringify(doc.blocks), `滿分 ${scaleMax}`).toContain(legend);
    }
  });

  it('摘要：分布界線是滿分的 85%、80%、75%', () => {
    const inp = { ...fakeClassSummary(3), scaleMax: 5 };
    const text = JSON.stringify(classSummaryDoc(inp).blocks);
    for (const label of ['4.3 以上', '4.0–4.2', '3.8–3.9', '3.7 以下']) expect(text).toContain(label);
  });
});
