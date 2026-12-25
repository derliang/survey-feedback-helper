// 內建範本：個人回饋單、班級總表。資料區塊用槽（slot）名稱，由應用層對到實際的統計結果。
import { A4_LANDSCAPE, A4_PORTRAIT } from '../export/model';
import { SELF_COMMENT_TITLE } from '../export/templates';
import type { EBlock, EditorTemplate } from './types';

const NAVY = '#1f4e79';

/** 資料槽名稱（應用層要提供這些）。 */
export const SLOTS = {
  scoreTable: 'scoreTable',
  chart: 'chart',
  praise: 'praise',
  /** 一則留言一張卡（內建個人回饋單，5.42 B）。 */
  quotes: 'quotes',
  advice: 'advice',
  teacherComment: 'teacherComment',
  classTable: 'classTable',
  /** 三個數字卡（內建個人回饋單，5.42 B）。 */
  kpis: 'kpis',
} as const;

/** 有各題資料時才顯示（家長版沒有各題，#293）。 */
const HAS_ITEMS = { kind: 'var', name: '有各題', op: 'nonEmpty' } as const;
const NO_ITEMS = { kind: 'var', name: '有各題', op: 'empty' } as const;
/** 有自評留言時才顯示（只在教師版有值，Issue #261）。 */
const SELF_NOTE = { kind: 'var', name: '自評留言', op: 'nonEmpty' } as const;

const h = (id: string, text: string, size: number, extra: Partial<EBlock> = {}): EBlock => ({ id, kind: 'heading', text, size, color: NAVY, ...extra }) as EBlock;

export function builtinTemplates(): EditorTemplate[] {
  const personal: EditorTemplate = {
    id: 'builtin-personal',
    name: '個人回饋單（精緻版）',
    builtin: true,
    forKind: 'feedback',
    lineH: 18,
    // 暖色紙、約 15 mm 邊界、頁首列（5.42 B、模擬頁「改版-個人回饋單」）
    page: { size: 'A4', orientation: 'portrait', mx: 42, mt: 72, mb: 56.7, background: '#fffdf9', headerText: '{班級事項}', headerRight: '{版本} · {座號姓名}', footerText: '{學校} {班級} {姓名}' },
    blocks: [
      h('p-kicker', '個人回饋單', 9.5, { after: 0, label: '眉標', color: '#a84f00' }),
      h('p-title', '{姓名} 同學的回饋單', 22, { after: 0, label: '標題', color: '#33291f' }),
      { id: 'p-sub', kind: 'text', text: '{班級} {座號} 號{回饋人數}', size: 10, color: '#66554a', after: 8, label: '副標' },
      { id: 'p-kpis', kind: 'data', slot: SLOTS.kpis, dataKind: 'table', after: 8, label: '數字卡' },
      // 開場白改由數字卡呈現；保留空區塊，老師可替個別學生寫一段（舊的個別版本也不會消失）
      { id: 'p-intro', kind: 'text', text: '', size: 11, color: '#222222', after: 10, label: '開場白', when: HAS_ITEMS },
      { id: 'p-intro-brief', kind: 'text', text: '', size: 11, color: '#222222', after: 10, label: '精簡開場（不含各題）', when: NO_ITEMS },
      h('p-h1', '每個項目的表現', 14, { color: '#33291f', before: 6, after: 6, when: HAS_ITEMS }),
      { id: 'p-chart', kind: 'data', slot: SLOTS.chart, dataKind: 'chart', chartType: 'compare', compareLine: true, after: 12, label: '對照圖' },
      h('p-h2', '同學的話', 14, { color: '#33291f', before: 6, after: 6, when: { kind: 'var', name: '有優點', op: 'nonEmpty' } }),
      { id: 'p-praise', kind: 'bullets', slot: SLOTS.quotes, items: [], size: 11, after: 10, label: '優點留言', when: { kind: 'var', name: '有優點', op: 'nonEmpty' } },
      h('p-h3', '同學的建議', 14, { color: '#33291f', before: 6, after: 6, when: { kind: 'var', name: '有建議', op: 'nonEmpty' } }),
      { id: 'p-advice', kind: 'bullets', slot: SLOTS.advice, items: [], size: 11, after: 10, label: '建議留言', when: { kind: 'var', name: '有建議', op: 'nonEmpty' } },
      // 自評留言（只給老師看）：{自評留言} 只在教師版有值（Issue #261）
      h('p-h5', SELF_COMMENT_TITLE, 14, { color: '#33291f', before: 6, after: 6, when: SELF_NOTE }),
      { id: 'p-self', kind: 'text', text: '{自評留言}', size: 11, color: '#222222', after: 10, label: '自評留言', when: SELF_NOTE },
      { id: 'p-teacher', kind: 'callout', tone: 'teacher', title: '老師的話', text: '{老師評語}', after: 8, label: '老師評語', when: { kind: 'var', name: '老師評語', op: 'nonEmpty' } },
      { id: 'p-next', kind: 'callout', tone: 'next', title: '下一步可以試試：{最低項目}', text: '這是你這次分數最低的項目。', after: 0, label: '下一步', when: { kind: 'var', name: '最低項目', op: 'nonEmpty' } },
    ],
  };
  const summary: EditorTemplate = {
    id: 'builtin-class-summary',
    name: '班級總表',
    builtin: true,
    forKind: 'feedback',
    lineH: 16,
    page: { size: 'A4', orientation: 'landscape', mx: A4_LANDSCAPE.mx, mt: A4_LANDSCAPE.mt, mb: A4_LANDSCAPE.mb, footerText: '{學校} {班級} 班級總表・含學生資料，請依學校規範保管' },
    blocks: [
      { id: 's-kicker', kind: 'text', text: '班級總表・教師存查', size: 10, color: '#a84f00', after: 0, label: '眉標' },
      h('s-title', '{班級} {事項}', 20, { after: 10, label: '標題', color: '#33291f' }), { id: 's-table', kind: 'data', slot: SLOTS.classTable, dataKind: 'table', after: 0, label: '班級總表' }],
  };
  const advanced: EditorTemplate = {
    id: 'builtin-personal-adv',
    name: '個人回饋單（進階版）',
    builtin: true,
    forKind: 'feedback',
    lineH: 18,
    page: { size: 'A4', orientation: 'portrait', mx: A4_PORTRAIT.mx, mt: A4_PORTRAIT.mt, mb: A4_PORTRAIT.mb, footerText: '{學校} {班級} {姓名}' },
    blocks: [
      { id: 'a-hero', kind: 'hero', title: '{姓名} 的{事項}回饋單', subtitle: '{班級} {座號} 號', after: 10, label: '標題區' },
      { id: 'a-stats', kind: 'stats', items: ['mine', 'classMean', 'rank', 'count'], perRow: 4, after: 10, label: '摘要數字列' },
      h('a-h1', '各向度評分', 14, { before: 6, after: 6, when: HAS_ITEMS }),
      { id: 'a-table', kind: 'data', slot: SLOTS.scoreTable, dataKind: 'table', after: 12, label: '評分表（含平均列）' },
      { id: 'a-chart', kind: 'data', slot: SLOTS.chart, dataKind: 'chart', chartType: 'compare', compareLine: true, after: 12, label: '對照圖' },
      { id: 'a-compare', kind: 'compare', after: 12, label: '自評對照表' },
      { id: 'a-praise', kind: 'callout', tone: 'praise', title: '同學的留言', text: '', slot: SLOTS.praise, after: 8, label: '稱讚提示', when: { kind: 'var', name: '有優點', op: 'nonEmpty' } },
      { id: 'a-self', kind: 'callout', tone: 'hint', title: SELF_COMMENT_TITLE, text: '{自評留言}', after: 8, label: '自評留言', when: SELF_NOTE },
      { id: 'a-teacher', kind: 'callout', tone: 'hint', title: '老師的話', text: '{老師評語}', after: 0, label: '老師的話', when: { kind: 'var', name: '老師評語', op: 'nonEmpty' } },
    ],
  };
  // 簡潔版（5.42 D）：評分表＋留言條列，不畫對照條、不放下一步框
  const simple: EditorTemplate = {
    ...personal,
    id: 'builtin-personal-simple',
    name: '個人回饋單（簡潔版）',
    // 簡潔版沒有稿：共用紙張、頁首與標題，不放數字卡與下一步框，保留開場白與表格
    blocks: personal.blocks
      .filter((b) => b.id !== 'p-next' && b.id !== 'p-kpis')
      .map((b): EBlock => {
        if (b.id === 'p-intro') return { ...b, text: '同學們這次給了你平均 {平均分} 分（滿分 {滿分} 分），班級平均為 {班級平均} 分。以下是各向度的表現與同學們的留言。' } as EBlock;
        if (b.id === 'p-intro-brief') return { ...b, text: '同學們這次給了你平均 {平均分} 分（滿分 {滿分} 分），班級平均為 {班級平均} 分。' } as EBlock;
        if (b.id === 'p-chart') return { id: 'p-table', kind: 'data', slot: SLOTS.scoreTable, dataKind: 'table', after: 12, label: '評分表（含平均列）' };
        return b.id === 'p-praise' ? ({ ...b, slot: SLOTS.praise } as EBlock) : b;
      }),
  };
  // 簡潔版放最後：呼叫端與測試用前三個的順序
  return [personal, summary, advanced, simple];
}
