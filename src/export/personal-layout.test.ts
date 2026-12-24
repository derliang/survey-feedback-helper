// 個人回饋單版面（DESIGN 5.42 B）：名稱換行不截斷、文字不超出版心、一頁放得下、頁首列與數字卡齊全。全部是虛構資料。
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { builtinTemplates } from '../editor/builtin';
import { personalDocFromTemplate } from '../app/render';
import { personalInputs } from '../app/output';
import { emptyReview } from '../app/review';
import type { Session } from '../app/store';
import type { FeedbackSummary, PersonRef } from '../core';
import { loadFonts } from '../fonts/loader';
import { buildChart, type ChartInput } from '../ui/chart-types';
import { chartText } from '../ui/chart-text';
import { renderDocx } from './docx';
import { contentWidth, pageOf } from './model';
import { renderPdf } from './pdf';
import { docToHtml } from './print';
import { fakeFeedback, nodeFontSource } from './test-support';

const LONG = '簡報內容的完整度與組織架構是否清楚扣緊主題';
const byId = (id: string) => builtinTemplates().find((t) => t.id === id)!;
const input = () => {
  const inp = fakeFeedback(1);
  inp.items[0]!.label = LONG;
  inp.stats = { count: 4 };
  inp.advice = []; // 應用程式一律只給「同學的話」
  return inp;
};

async function pdfItems(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const items: { s: string; x: number; y: number; w: number }[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    for (const it of tc.items as { str?: string; transform?: number[]; width?: number }[]) if (it.str?.trim()) items.push({ s: it.str, x: it.transform![4]!, y: it.transform![5]!, w: it.width ?? 0 });
  }
  return { pages: pdf.numPages, items };
}

describe('個人回饋單版面', () => {
  for (const id of ['builtin-personal', 'builtin-personal-simple']) {
    for (const version of ['teacher', 'student', 'parent'] as const) {
      it(`${id}／${version}：一頁、文字在版心內、頁首列在內文上方`, async () => {
        const inp = input();
        if (version === 'parent') Object.assign(inp, { items: [], praise: [], advice: [] });
        const doc = personalDocFromTemplate(byId(id), inp, { version });
        const r = await renderPdf(doc, await loadFonts(nodeFontSource));
        const { pages, items } = await pdfItems(r.bytes);
        expect(pages).toBe(1);
        const page = pageOf(doc);
        for (const it of items) {
          expect(it.x, it.s).toBeGreaterThanOrEqual(page.mx - 0.5);
          expect(it.x + it.w, it.s).toBeLessThanOrEqual(page.mx + contentWidth(page) + 0.5);
        }
        const text = items.map((i) => i.s).join('');
        expect(text).toContain('個人回饋單');
        expect(text).toContain('同學的回饋單');
        expect(text).toContain('共 4 位同學給你回饋');
        // 頁首列的基線高於內文頂端
        const right = items.find((i) => i.s.includes('版 · 1 號'))!;
        expect(right.y).toBeGreaterThan(page.h - page.mt);
        // 數字卡只在精緻版
        expect(text.includes('同學給你的平均')).toBe(id === 'builtin-personal');
      }, 60_000);
    }
  }

  it('長項目名稱完整出現在 PDF、Word、列印三種輸出', async () => {
    const doc = personalDocFromTemplate(byId('builtin-personal'), input(), { version: 'student' });
    const squash = (s: string) => s.replace(/\s/g, '');
    // PDF 換行後分成好幾段文字：同一欄由上而下接起來
    const { items } = await pdfItems((await renderPdf(doc, await loadFonts(nodeFontSource))).bytes);
    const column = items.filter((i) => Math.abs(i.x - pageOf(doc).mx) < 1).sort((a, b) => b.y - a.y);
    expect(squash(column.map((i) => i.s).join(''))).toContain(LONG);
    const xml = strFromU8(unzipSync(await renderDocx(doc))['word/document.xml']!);
    expect(xml).toContain(LONG);
    const html = docToHtml(doc);
    expect(html).toContain(LONG);
    // 頁首列放頁邊方塊（Chrome／Edge）；不支援的瀏覽器接在內容最前面
    expect(html).toContain('@top-right{content:"學生版');
    expect(docToHtml(doc, false)).toContain('class="hd run"');
    expect(html).not.toContain('…');
  }, 60_000);
});

describe('圖表項目名稱換行不截斷', () => {
  const data: ChartInput = {
    scaleMin: 1,
    scaleMax: 5,
    items: [
      { label: LONG, mine: 4.2, cls: 3.8, dist: [0, 1, 2, 5, 4], classDist: [2, 6, 14, 22, 16] },
      { label: 'Communication and presentation skills', mine: 3.9, cls: 4.1, dist: [0, 1, 3, 5, 3], classDist: [1, 5, 12, 24, 18] },
    ],
  };
  for (const kind of ['bar', 'stacked', 'compare'] as const) {
    for (const line of [false, true]) {
      it(`${kind}${line ? '＋參考線' : ''}：名稱完整、圖高跟著加高、不畫出圖外`, () => {
        const r = buildChart(kind, line, data, chartText(), { w: 440 });
        const names = [...r.svg.matchAll(/<text [^>]*text-anchor="end"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join('');
        expect(names.replace(/\s/g, '')).toContain(LONG);
        expect(names.replace(/\s/g, '')).toContain('Communicationandpresentationskills');
        expect(names).not.toContain('…');
        const short = buildChart(kind, line, { ...data, items: data.items.map((i) => ({ ...i, label: '表達' })) }, chartText(), { w: 440 });
        expect(r.h).toBeGreaterThan(short.h);
        for (const m of r.svg.matchAll(/ y="([\d.]+)"/g)) expect(Number(m[1])).toBeLessThanOrEqual(r.h);
      });
    }
  }
});

describe('改問卷名稱後頁首與檔名跟著變，不帶「(回覆)」（#214）', () => {
  const session = (name: string) => ({ name, scale: { min: 1, max: 5 }, rosterRows: [] }) as unknown as Session;
  const who = { seat: '1', name: '甲小明', class: '三年二班' } as unknown as PersonRef;
  const summary = { classMean: { value: 4 }, classItemMeans: [], targets: [{ key: 'a', person: who, total: 4, raters: 3, rank: 1, averageRow: [], comments: [], selfScores: [], selfComment: '' }], items: [] } as unknown as FeedbackSummary;
  for (const name of ['讀書報告 (回覆)', '國文課心得']) {
    it(name, () => {
      const [p] = personalInputs(session(name), summary, emptyReview('s'), 'student', [], { fileNameRule: '{座號} {姓名} {事項}' });
      const doc = personalDocFromTemplate(byId('builtin-personal'), p!.input, { version: 'student' });
      const want = name.replace(' (回覆)', '');
      expect(doc.deco?.headerText).toContain(want);
      expect(p!.fileName).toBe(`01 甲小明 ${want}`);
      expect(`${doc.deco?.headerText}${p!.fileName}`).not.toContain('回覆');
    });
  }
});
