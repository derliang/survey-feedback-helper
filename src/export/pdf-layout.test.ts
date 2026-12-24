// PDF 排版：表格儲存格換行（#290）、超過一頁的提示卡（#291）、標題不孤立在頁尾（#300）、多欄攤平保留間距（#309）。
// 以 pdfjs 取出實際畫出的文字位置檢查。全部是虛構資料。
import { describe, expect, it } from 'vitest';
import { builtinTemplates } from '../editor/builtin';
import { classDocFromTemplate, personalDocFromTemplate } from '../app/render';
import { loadFonts } from '../fonts/loader';
import { A4_PORTRAIT, type Block, type DocModel } from './model';
import { renderPdf } from './pdf';
import { fakeClassSummary, fakeFeedback, nodeFontSource, tablesOf } from './test-support';

interface Item {
  s: string;
  x: number;
  y: number;
  w: number;
  page: number;
}
async function items(bytes: Uint8Array): Promise<{ pages: number; all: Item[] }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const all: Item[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    for (const it of tc.items as { str?: string; transform?: number[]; width?: number }[]) {
      if (it.str?.trim()) all.push({ s: it.str, x: it.transform![4]!, y: it.transform![5]!, w: it.width ?? 0, page: p });
    }
  }
  return { pages: pdf.numPages, all };
}
const isFooter = (it: Item) => /第 \d+ 頁，共 \d+ 頁/.test(it.s);
/** 由上而下、由左而右接起來。 */
const joinText = (list: Item[]) =>
  [...list]
    .sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x)
    .map((i) => i.s)
    .join('');

describe('PDF 表格儲存格換行（#290）', () => {
  it('長題目、長姓名在欄內換行：所有文字都落在欄界內，完整內容找得到', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const inp = fakeClassSummary(12);
    const longItem = '報告內容的完整度與組織架構（1 分最低、10 分最高）';
    const longName = '上官雨晴‧阿布都拉‧穆罕默德';
    inp.items = [longItem, '口語表達清晰度與台風', '投影片設計', '時間掌控', '團隊合作與分工'];
    inp.students[3]!.name = longName;
    const doc = classDocFromTemplate(builtinTemplates()[1]!, inp, { version: 'teacher' });
    const tables = tablesOf(doc.blocks);
    const edges: [number, number][] = [];
    let x = doc.page!.mx;
    for (const t of tables) {
      for (const w of t.widths) edges.push([x, (x += w)]);
      x += 20; // 欄距
    }
    const { all } = await items((await renderPdf(doc, fonts)).bytes);
    // 第 2 頁的成績表：頁首那一行以下、圖例以上
    const head = all.find((it) => it.page === 2 && it.s === '座號')!;
    const table = all.filter((it) => it.page === 2 && !isFooter(it) && it.y <= head.y + 40 && !it.s.includes('＝') && !it.s.includes('班級總表'));
    for (const it of table) {
      const col = edges.find(([l, r]) => it.x >= l - 0.5 && it.x < r);
      expect(col, it.s).toBeDefined();
      expect(it.x + it.w, it.s).toBeLessThanOrEqual(col![1] + 0.5);
    }
    const inCol = (i: number) => table.filter((it) => it.x >= edges[i]![0] - 0.5 && it.x < edges[i]![1]);
    expect(joinText(inCol(2))).toContain(longItem.replace(/\s/g, '').slice(0, 12));
    expect(joinText(inCol(2)).replace(/\s/g, '')).toContain(longItem.replace(/\s/g, ''));
    expect(joinText(inCol(1)).replace(/・/g, '‧')).toContain(longName); // pdfjs 把「‧」抽成「・」
  }, 60_000);

  it('表格跨頁時用實際列高換頁，不畫出頁底', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const inp = fakeClassSummary(30);
    inp.students = inp.students.map((s, i) => ({ ...s, name: i % 3 === 0 ? '上官雨晴‧阿布都拉‧穆罕默德' : s.name }));
    const doc = classDocFromTemplate(builtinTemplates()[1]!, inp, { version: 'teacher' });
    const r = await renderPdf(doc, fonts);
    const { all } = await items(r.bytes);
    for (const it of all.filter((i) => !isFooter(i))) expect(it.y, it.s).toBeGreaterThanOrEqual(doc.page!.mb - 1);
    expect(new Set(all.filter((i) => i.s === '座號').map((i) => i.page)).size).toBe(r.pageCount - 1); // 第 2 頁起每頁都有表頭
  }, 60_000);
});

describe('PDF 提示卡超過一頁時分段畫（#291）', () => {
  it('進階版 45 則留言：每則都找得到、不畫出頁底，第 1 頁不留大片空白', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const inp = fakeFeedback(1);
    inp.praise = Array.from({ length: 45 }, (_, i) => `第${i + 1}則：報告架構清楚，從動機到結論一氣呵成，聽起來很舒服，投影片也很用心。`);
    const doc = personalDocFromTemplate(builtinTemplates()[2]!, inp, { version: 'student' });
    const callout = doc.blocks.find((b) => b.type === 'callout' && b.tone === 'praise');
    expect(callout?.type === 'callout' && callout.text.split('\n')).toHaveLength(45); // 每則一行（不再用「；」接成一段）
    const r = await renderPdf(doc, fonts);
    const { all, pages } = await items(r.bytes);
    expect(pages).toBeGreaterThanOrEqual(2);
    const text = joinText(all);
    for (let i = 1; i <= 45; i++) expect(text).toContain(`第${i}則`);
    for (const it of all.filter((i) => !isFooter(i))) expect(it.y, it.s).toBeGreaterThanOrEqual(A4_PORTRAIT.mb - 1);
    const firstPageLowest = Math.min(...all.filter((i) => i.page === 1 && !isFooter(i)).map((i) => i.y));
    expect(firstPageLowest).toBeLessThan(A4_PORTRAIT.mb + 60);
  }, 60_000);
});

describe('PDF 標題不孤零零留在頁尾（#300）', () => {
  it('標題後接提示卡、標題區、摘要列或多欄時，標題與下一個區塊在同一頁', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const nexts: Block[] = [
      { type: 'callout', tone: 'hint', title: '卡片標題', text: '卡片內容第一行\n第二行\n第三行' },
      { type: 'hero', title: '標題區大字', subtitle: '副標' },
      { type: 'stats', cards: [{ label: '平均', value: '8.0' }] },
      { type: 'columns', cols: [[{ type: 'text', text: '左欄內容', size: 11 }], [{ type: 'text', text: '右欄內容', size: 11 }]] },
    ];
    const firstText = ['卡片標題', '標題區大字', '8.0', '左欄內容'];
    for (const [ni, next] of nexts.entries()) {
      for (let k = 30; k <= 38; k++) {
        const doc: DocModel = {
          blocks: [{ type: 'text', text: Array.from({ length: k }, (_, i) => `第 ${i + 1} 行`).join('\n'), size: 11 }, { type: 'heading', text: '孤立測試標題', size: 14, before: 6, after: 6 }, next],
          footerText: 'x',
          lineH: 18,
        };
        const { all } = await items((await renderPdf(doc, fonts)).bytes);
        const h = all.find((i) => i.s === '孤立測試標題')!;
        const n = all.find((i) => i.s === firstText[ni])!;
        expect(h.page, `${next.type} k=${k}`).toBe(n.page);
      }
    }
  }, 120_000);
});

describe('PDF 多欄攤平時保留前後間距（#309）', () => {
  it('比一頁高的多欄被攤平後，前後間距與一般區塊相同', async () => {
    const fonts = await loadFonts(nodeFontSource);
    const tall = (s: string): Block => ({ type: 'text', text: Array.from({ length: 45 }, (_, i) => `${s}${i + 1}`).join('\n'), size: 11 });
    const cols: Block[][] = [[tall('左')], [tall('右')]];
    const withCols: DocModel = { blocks: [{ type: 'text', text: '開頭', size: 11 }, { type: 'columns', cols, before: 24, after: 40 }, { type: 'text', text: '下一段', size: 11 }], footerText: 'x', lineH: 18 };
    const flat: DocModel = { blocks: [{ type: 'text', text: '開頭', size: 11 }, { ...tall('左'), before: 24 }, tall('右'), { type: 'text', text: '下一段', size: 11, before: 40 }], footerText: 'x', lineH: 18 };
    const a = (await items((await renderPdf(withCols, fonts)).bytes)).all;
    const b = (await items((await renderPdf(flat, fonts)).bytes)).all;
    for (const s of ['左1', '下一段']) {
      const p = a.find((i) => i.s === s)!;
      const q = b.find((i) => i.s === s)!;
      expect([p.page, p.y.toFixed(1)], s).toEqual([q.page, q.y.toFixed(1)]);
    }
  }, 60_000);
});
