import { describe, expect, it } from 'vitest';
import { builtinTemplates } from '../editor/builtin';
import type { EditorTemplate } from '../editor/types';
import type { ClassSummaryInput, PersonalFeedbackInput } from '../export';
import type { BarsBlock, CalloutBlock, DocModel, KpisBlock } from '../export/model';
import { classDocFromTemplate, dataUrlToImage, isSummaryTemplate, personalChoices, personalDocFromTemplate, pickTemplates } from './render';
import { tablesOf } from '../export/test-support';

const input = (over: Partial<PersonalFeedbackInput> = {}): PersonalFeedbackInput => ({
  className: '三年二班',
  topic: '小組報告',
  student: { seat: '6', name: '林小宇' },
  scaleMax: 5,
  items: [
    { label: '內容', mine: 4.5, classMean: 4 },
    { label: '表達', mine: 3.5, classMean: 4 },
  ],
  average: { mine: 4, classMean: 4 },
  praise: ['講得很清楚'],
  advice: [],
  teacherComment: '繼續加油',
  ...over,
});
const texts = (d: { blocks: { type: string; text?: string; items?: string[] }[] }) => d.blocks.flatMap((b) => [b.text ?? '', ...(b.items ?? [])]);
const [personal, summary] = builtinTemplates() as [EditorTemplate, EditorTemplate];

describe('驗收 #144 標題與圖高', () => {
  it('事項名稱帶「(回覆)」且已含「回饋單」時，標題不重複', () => {
    const d = personalDocFromTemplate(personal, input({ topic: '同儕回饋單 10_29 (回覆)' }), { version: 'teacher' });
    // 大標不含事項（5.42 B），事項放頁首列；已含「回饋」就不再重複
    expect(texts(d)[1]).toBe('林小宇 同學的回饋單');
    expect(d.deco?.headerText).toBe('三年二班 · 同儕回饋單 10_29');
    expect(texts(d).join('|')).not.toContain('回覆');
    expect(d.title).toBe('林小宇 的同儕回饋單 10_29');
  });
  it('圖片高度依 chartH 計算，不寫死 190', () => {
    const png = new Uint8Array([1, 2, 3]);
    const barChart: EditorTemplate = { ...personal, blocks: personal.blocks.map((b) => (b.id === 'p-chart' ? { ...b, chartType: 'bar' } : b)) as EditorTemplate['blocks'] };
    const d = personalDocFromTemplate(barChart, input({ chartPng: png, chartH: 222 }), { version: 'teacher' });
    const img = d.blocks.find((b) => b.type === 'image') as { w: number; h: number };
    expect(img.h / img.w).toBeCloseTo(222 / 440, 5);
  });
  it('班級總表標題在沒有班級時前面不留空白', () => {
    const inp: ClassSummaryInput = { className: '', topic: '小組報告', items: ['內容'], students: [], classMeans: [4], classOverall: 4 };
    const d = classDocFromTemplate(summary, inp, { version: 'teacher' });
    expect(texts(d).slice(0, 2)).toEqual(['班級總表・教師存查', '小組報告']);
  });
});

describe('輸出接線：範本 → DocModel', () => {
  it('內建個人回饋單填入真實資料', () => {
    const d = personalDocFromTemplate(personal, input(), { version: 'teacher', school: '○○國中' });
    const all = texts(d).join('|');
    expect(all).toContain('林小宇 同學的回饋單');
    expect(d.deco).toMatchObject({ headerText: '三年二班 · 小組報告回饋', headerRight: '教師版 · 6 號 林小宇', background: '#fffdf9' });
    // 數字卡：同學給的平均與班級平均、最高與最低的項目
    const kpis = d.blocks.find((x) => x.type === 'kpis') as KpisBlock;
    expect(kpis.cards.map((c) => [c.value, c.note])).toEqual([
      ['4.0', '和班級平均 4.0 分一樣'],
      ['4.5', '內容'],
      ['3.5', '表達'],
    ]);
    expect(all).toContain('講得很清楚');
    expect(all).toContain('繼續加油');
    expect(all).not.toContain('{');
    // 5.42 B：同一組分數只畫一次（對照條，不再另放表格）
    expect(d.blocks.some((x) => x.type === 'table' || x.type === 'image')).toBe(false);
    const bars = d.blocks.find((x) => x.type === 'bars') as BarsBlock;
    expect(bars.rows.map((r) => [r.label, r.text, r.note, r.ratio, r.mark])).toEqual([
      ['內容', '4.5', '+0.5', 0.9, 0.8],
      ['表達', '3.5', '-0.5', 0.7, 0.8],
    ]);
    expect(bars.legend).toContain('班級平均');
    expect(d.footerText).toBe('○○國中 三年二班 林小宇');
    expect(d.title).toBe('林小宇 的小組報告回饋單');
  });

  it('沒有留言時略過留言區；沒有學校時頁尾不留空白', () => {
    const d = personalDocFromTemplate(personal, input({ praise: [], teacherComment: undefined }), { version: 'student' });
    expect(texts(d).join('|')).not.toContain('同學的話');
    expect(d.footerText).toBe('三年二班 林小宇');
  });

  it('圖表有圖才放；學生覆寫能隱藏區塊與換變數', () => {
    const png = new Uint8Array([1, 2, 3]);
    const barChart: EditorTemplate = { ...personal, blocks: personal.blocks.map((b) => (b.id === 'p-chart' ? { ...b, chartType: 'bar' } : b)) as EditorTemplate['blocks'] };
    expect(personalDocFromTemplate(barChart, input({ chartPng: png }), { version: 'teacher' }).blocks.some((b) => b.type === 'image')).toBe(true);
    expect(personalDocFromTemplate(barChart, input(), { version: 'teacher' }).blocks.some((b) => b.type === 'image')).toBe(false);
    const d = personalDocFromTemplate(personal, input(), { version: 'teacher', override: { blocks: { 'p-teacher': { hidden: true } }, vars: { 姓名: '小宇' } } });
    expect(texts(d).join('|')).not.toContain('繼續加油');
    expect(texts(d).join('|')).toContain('小宇 同學的回饋單');
  });

  it('使用者自訂範本（改標題、換頁面）被採用', () => {
    const mine: EditorTemplate = { ...personal, id: 'mine', builtin: false, name: '我的', page: { ...personal.page, orientation: 'landscape' }, blocks: [{ id: 'x', kind: 'heading', text: '嗨 {姓名}', size: 20 }] };
    const d = personalDocFromTemplate(mine, input(), { version: 'teacher' });
    expect(texts(d)).toEqual(['嗨 林小宇']);
    expect(d.page!.w).toBeGreaterThan(d.page!.h);
  });

  it('班級總表', () => {
    const inp: ClassSummaryInput = { className: '三年二班', topic: '小組報告', items: ['內容'], students: [{ seat: '6', name: '林小宇', values: [4.5], mean: 4.5 }], classMeans: [4], classOverall: 4 };
    const d = classDocFromTemplate(summary, inp, { version: 'teacher' });
    expect(tablesOf(d.blocks)[0]!.rows).toHaveLength(2);
    expect(texts(d).join('|')).toContain('三年二班 小組報告');
  });

  it('選範本：選到個人回饋單類或班級總表類，另一類用內建；找不到用內建', () => {
    const mine: EditorTemplate = { ...personal, id: 'mine', builtin: false };
    const all = [mine, ...builtinTemplates()];
    expect(pickTemplates(all, 'mine').personal.id).toBe('mine');
    expect(pickTemplates(all, 'mine').summary.id).toBe('builtin-class-summary');
    expect(pickTemplates(all, 'builtin-class-summary').personal.id).toBe('builtin-personal');
    expect(pickTemplates(all, 'gone').personal.id).toBe('builtin-personal');
    expect(pickTemplates([], null).personal.id).toBe('builtin-personal');
    expect(isSummaryTemplate(summary)).toBe(true);
    expect(personalChoices(all).map((t) => t.id)).toEqual(['mine', 'builtin-personal', 'builtin-personal-adv', 'builtin-personal-simple']);
  });

  it('資料 URL 只接受 PNG', () => {
    expect(dataUrlToImage('data:image/png;base64,iVBORw==')).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    expect(dataUrlToImage('data:image/jpeg;base64,AQID')).toBeUndefined();
    expect(dataUrlToImage(undefined)).toBeUndefined();
  });
});

describe('差距欄不出現負零（#152）', () => {
  it('差距極小的負值顯示 +0.0，不是 -0.0', () => {
    const inp = input({ items: [{ label: '表達清晰', mine: 5, classMean: 5.04 }], average: { mine: 5, classMean: 5.04 } });
    const d = personalDocFromTemplate(personal, inp, { version: 'teacher' });
    const rows = (d.blocks.find((b) => b.type === 'bars') as BarsBlock).rows;
    expect(rows[0]?.note).toBe('+0.0');
    expect(JSON.stringify(rows)).not.toContain('-0.0');
  });
});

describe('進階範本接線', () => {
  const adv = builtinTemplates().find((t) => t.id === 'builtin-personal-adv')!;
  const types = (d: { blocks: { type: string }[] }) => d.blocks.map((b) => b.type);
  it('老師版有摘要數字列（含名次）與自評對照表', () => {
    const inp = input({ stats: { rank: 3, count: 8, median: 4.1, sd: 0.31 }, selfCompare: [{ item: '內容', others: 4.5, self: 4 }] });
    const d = personalDocFromTemplate(adv, inp, { version: 'teacher' });
    expect(types(d)).toEqual(expect.arrayContaining(['hero', 'stats', 'table', 'callout']));
    const stats = d.blocks.find((b) => b.type === 'stats');
    expect(stats && 'cards' in stats && stats.cards.map((c) => c.label)).toEqual(['我的平均', '班級平均', '全班名次', '回收份數']);
    const cmp = d.blocks.filter((b) => b.type === 'table').find((b) => 'header' in b && b.header[0] === '項目');
    expect(cmp && 'rows' in cmp && cmp.rows[0]).toEqual(['內容', '4.5', '4.0', '-0.5']);
  });
  it('學生版隱藏名次；沒有自評資料就略過對照表', () => {
    const d = personalDocFromTemplate(adv, input({ stats: { rank: 3, count: 8 } }), { version: 'student' });
    const stats = d.blocks.find((b) => b.type === 'stats');
    expect(stats && 'cards' in stats && stats.cards.map((c) => c.label)).not.toContain('全班名次');
    expect(d.blocks.some((b) => b.type === 'table' && 'header' in b && b.header[0] === '項目')).toBe(false);
  });
});

describe('教師版的自評留言（Issue #261）', () => {
  const adv = builtinTemplates()[2] as EditorTemplate;
  it('教師版個人回饋單（一般與進階範本）列出自評留言；學生版、家長版不列', () => {
    for (const t of [personal, adv]) {
      const teacher = JSON.stringify(personalDocFromTemplate(t, input({ selfComment: '我覺得自己準備不足' }), { version: 'teacher' }).blocks);
      expect(teacher).toContain('我覺得自己準備不足');
      expect(teacher).toContain('自評留言');
      for (const version of ['student', 'parent'] as const) {
        const other = JSON.stringify(personalDocFromTemplate(t, input({ selfComment: '我覺得自己準備不足' }), { version }).blocks);
        expect(other).not.toContain('我覺得自己準備不足');
        expect(other).not.toContain('自評留言');
      }
    }
  });
  it('沒有自評留言時不出現標題', () => {
    expect(texts(personalDocFromTemplate(personal, input(), { version: 'teacher' })).join('|')).not.toContain('自評留言');
  });
});

describe('5.42 B 留言卡、老師的話、下一步框', () => {
  const callouts = (d: DocModel) => d.blocks.filter((b): b is CalloutBlock => b.type === 'callout');
  it('每則留言一張卡；老師的話與下一步各一框，下一步只點名最低項目', () => {
    const got = callouts(personalDocFromTemplate(personal, input({ praise: ['講得很清楚', '投影片好看'] }), { version: 'student' }));
    expect(got.map((c) => [c.tone, c.title ?? '', c.text])).toEqual([
      ['quote', '', '「講得很清楚」\u3000— 一位同學'],
      ['quote', '', '「投影片好看」\u3000— 一位同學'],
      ['teacher', '老師的話', '繼續加油'],
      ['next', '下一步可以試試：表達', '這是你這次分數最低的項目。'],
    ]);
  });
  it('各項同分、或家長版沒有各題時不出下一步框', () => {
    const same = input({ items: [{ label: '內容', mine: 4, classMean: 4 }, { label: '表達', mine: 4, classMean: 4 }] });
    for (const inp of [same, input({ items: [] })]) {
      expect(callouts(personalDocFromTemplate(personal, inp, { version: 'student' })).some((c) => c.tone === 'next')).toBe(false);
    }
  });
});
