// 輸出接線：把「輸出用」範本（src/editor）套上真實統計資料，編譯成 src/export 讀的 DocModel。純函式。
import { fixed1 } from '../core/text';
import { builtinTemplates, SLOTS } from '../editor/builtin';
import { compile, pageSetup, type SlotBlock } from '../editor/compile';
import type { StudentOverride } from '../editor/overrides';
import { walk } from '../editor/ops';
import { asChartKind, chartKey, type EditorTemplate, type ReportVersion } from '../editor/types';
import * as advanced from '../export/advanced';
import { imageMime } from '../export/image';
import { cleanTopic, contentWidth, tidyFilled, type Block, type DocModel, BAR_MARK, type BarsBlock, type KpisBlock } from '../export/model';
import { classSummaryTable, scoreTable } from '../export/templates';
import type { ClassSummaryInput, PersonalFeedbackInput } from '../export';

const fmt1 = (n: number | null | undefined): string => (n === null || n === undefined || !Number.isFinite(n) ? '—' : fixed1(n));

/** 範本是不是「班級總表」類（含班級總表資料槽）。 */
export function isSummaryTemplate(t: EditorTemplate): boolean {
  let found = false;
  walk(t.blocks, (b) => {
    if (b.kind === 'data' && b.slot === SLOTS.classTable) found = true;
  });
  return found;
}

export interface TemplatePick {
  /** 個人回饋單用的範本。 */
  personal: EditorTemplate;
  /** 班級總表用的範本。 */
  summary: EditorTemplate;
}

/**
 * 選輸出範本：使用者在範本庫（或輸出頁）選的那份（`useId`）；選到的是班級總表類就拿來做總表，否則做個人回饋單。
 * 沒選或找不到就用內建的。
 */
export function pickTemplates(all: EditorTemplate[], useId: string | null | undefined): TemplatePick {
  const builtin = builtinTemplates();
  const chosen = useId ? all.find((t) => t.id === useId && t.forKind === 'feedback') : undefined;
  const personalList = all.filter((t) => t.forKind === 'feedback' && !isSummaryTemplate(t));
  const summaryList = all.filter((t) => t.forKind === 'feedback' && isSummaryTemplate(t));
  const personal = chosen && !isSummaryTemplate(chosen) ? chosen : (personalList.find((t) => t.id === 'builtin-personal') ?? builtin[0]!);
  const summary = chosen && isSummaryTemplate(chosen) ? chosen : (summaryList.find((t) => t.id === 'builtin-class-summary') ?? builtin[1]!);
  return { personal, summary };
}

/** 輸出頁可選的個人回饋單範本。 */
export const personalChoices = (all: EditorTemplate[]): EditorTemplate[] => all.filter((t) => t.forKind === 'feedback' && !isSummaryTemplate(t));

/** 圖片參照（資料 URL）→ PNG 或 JPEG 位元組；內容不是這兩種的略過。 */
export function dataUrlToImage(url: string | undefined): Uint8Array | undefined {
  const m = url ? /^data:image\/(?:png|jpe?g);base64,(.*)$/.exec(url) : null;
  if (!m) return undefined;
  try {
    const bytes = Uint8Array.from(atob(m[1]!), (c) => c.charCodeAt(0));
    return imageMime(bytes) ? bytes : undefined;
  } catch {
    return undefined;
  }
}

interface CommonCtx {
  version: ReportVersion;
  school?: string;
  images?: Record<string, string>;
  override?: StudentOverride;
}

const clean = (s: string): string => s.replace(/\s+/g, ' ').trim();

const finish = (doc: DocModel): DocModel => ({ ...doc, footerText: clean(doc.footerText) });

/** 對照條：分數條、班級平均刻線、和班級平均的差（用顯示的一位小數相減，和畫面上的數字對得起來）。 */
export function compareBars(inp: PersonalFeedbackInput, width: number, color = '#2554d8'): BarsBlock {
  const ratio = (v: number | null) => (v === null || inp.scaleMax <= 0 ? 0 : v / inp.scaleMax);
  const rows = inp.items.map((it) => {
    const d = it.mine === null || it.classMean === null ? null : (Math.round(it.mine * 10) - Math.round(it.classMean * 10)) / 10;
    return {
      label: it.label,
      text: fmt1(it.mine),
      ratio: ratio(it.mine),
      ...(it.classMean === null ? {} : { mark: ratio(it.classMean) }),
      note: d === null ? '' : `${d >= 0 ? '+' : ''}${d.toFixed(1)}`,
      noteColor: d === null || d === 0 ? '#66554a' : d > 0 ? '#2f6f55' : BAR_MARK,
    };
  });
  return { type: 'bars', rows, labelW: Math.min(120, width * 0.3), valueW: 30, noteW: 34, color, legend: '藍條：你的分數　橘線：班級平均　右欄：和班級平均相差', after: 12 };
}

/** 最高與最低的項目；各題不到兩項或顯示分數全部相同時回 null（不分高下）。 */
function extremes(inp: PersonalFeedbackInput) {
  const scored = inp.items.filter((i): i is typeof i & { mine: number } => i.mine !== null);
  if (scored.length < 2) return null;
  const low = scored.reduce((a, b) => (b.mine < a.mine ? b : a));
  const high = scored.reduce((a, b) => (b.mine > a.mine ? b : a));
  return fmt1(high.mine) === fmt1(low.mine) ? null : { high, low };
}

/** 三個數字卡（5.42 B）：和班級平均的差用顯示的一位小數相減（#297）。沒有各題（家長版）時只有主卡。 */
export function kpiCards(inp: PersonalFeedbackInput): KpisBlock {
  const { mine, classMean } = inp.average;
  let note = '';
  if (mine !== null && classMean !== null) {
    const d = (Math.round(Number(fmt1(mine)) * 10) - Math.round(Number(fmt1(classMean)) * 10)) / 10;
    note = d === 0 ? `和班級平均 ${fmt1(classMean)} 分一樣` : `比班級平均 ${fmt1(classMean)} 分${d > 0 ? '高' : '低'} ${Math.abs(d).toFixed(1)} 分`;
  }
  const ex = extremes(inp);
  return {
    type: 'kpis',
    cards: [
      { label: `同學給你的平均（滿分 ${inp.scaleMax}）`, value: fmt1(mine), note, main: true },
      ...(ex
        ? [
            { label: '最高的項目', value: fmt1(ex.high.mine), note: ex.high.label },
            { label: '可以再進步', value: fmt1(ex.low.mine), note: ex.low.label },
          ]
        : []),
    ],
  };
}

const VERSION_NAMES: Record<ReportVersion, string> = { teacher: '教師版', student: '學生版', parent: '家長版' };

/** 頁首列左側「班級 · 事項回饋」與右側「版本 · 座號 姓名」用的變數；事項名稱已含「回饋」就不再重複。 */
export function headerVars(version: ReportVersion, className: string, topic: string, seat: string | number, name: string) {
  const subject = !topic || topic.includes('回饋') ? topic : `${topic}回饋`;
  return {
    版本: VERSION_NAMES[version],
    班級事項: [className, subject].filter(Boolean).join(' · '),
    座號姓名: String(seat) ? `${seat} 號 ${name}` : name,
  };
}

/** 個人回饋單：範本 ＋ 這位學生的統計資料。 */
export function personalDocFromTemplate(t: EditorTemplate, inp: PersonalFeedbackInput, ctx: CommonCtx): DocModel {
  const width = contentWidth(pageSetup(t.page));
  const vars: Record<string, string | number | undefined> = {
    姓名: inp.student.name,
    座號: inp.student.seat,
    班級: inp.className,
    事項: cleanTopic(inp.topic),
    學校: ctx.school ?? inp.school ?? '',
    平均分: fmt1(inp.average.mine),
    班級平均: fmt1(inp.average.classMean),
    滿分: inp.scaleMax,
    老師評語: inp.teacherComment ?? '',
    // 自評留言只給老師看：學生版、家長版一律空白（Issue #261）
    自評留言: ctx.version === 'teacher' ? (inp.selfComment ?? '') : '',
    // 回饋單對外不顯示名次：學生版、家長版的 {全班名次} 一律空白（摘要數字列的名次卡在 compile 裡同樣只給教師版）
    全班名次: ctx.version === 'teacher' ? (inp.stats?.rank ?? '') : '',
    回收份數: inp.stats?.count ?? '',
    中位數: inp.stats?.median != null ? fmt1(inp.stats.median) : '',
    標準差: inp.stats?.sd != null ? inp.stats.sd.toFixed(2) : '',
    有優點: inp.praise.length ? '1' : '',
    有各題: inp.items.length ? '1' : '',
    有建議: inp.advice.length ? '1' : '',
    最低項目: extremes(inp)?.low.label ?? '',
    回饋人數: inp.stats?.count ? ` · 共 ${inp.stats.count} 位同學給你回饋` : '',
    ...headerVars(ctx.version, inp.className, cleanTopic(inp.topic), inp.student.seat, inp.student.name),
  };
  const slot = (name: string, b: SlotBlock): Block[] => {
    const size = 'size' in b && typeof b.size === 'number' ? b.size : 11;
    switch (name) {
      case SLOTS.scoreTable:
        // 沒有各題（家長版）時不輸出只剩平均列的空殼表格（#293）
        // 暖色紙的回饋單用素面表（沒有深藍表頭）
        return inp.items.length ? [{ ...scoreTable(inp, width), ...(t.page.background ? { plain: true } : {}) }] : [];
      case SLOTS.kpis:
        return [kpiCards(inp)];
      case SLOTS.chart: {
        // 對照條直接畫成原生區塊（5.42 B）：名稱換行不截斷、帶班級平均刻線與差值；其他圖表類型仍放圖片
        if (asChartKind((b as { chartType?: string }).chartType) === 'compare' && inp.items.length) return [compareBars(inp, width, (b as { colors?: string[] }).colors?.[0])];
        const pick = inp.charts?.[chartKey(b as { chartType?: string; compareLine?: boolean; colors?: string[] })];
        const png = pick?.png ?? inp.chartPng;
        if (!png) return [];
        const w = Math.min(440, width);
        return [{ type: 'image', png, w, h: ((pick?.h ?? inp.chartH ?? 190) * w) / 440 }];
      }
      case SLOTS.praise:
        return inp.praise.length ? [{ type: 'bullets', items: inp.praise, size }] : [];
      case SLOTS.quotes:
        return inp.praise.map((t): Block => ({ type: 'callout', tone: 'quote', text: `「${t}」\u3000— 一位同學`, after: 6 }));
      case SLOTS.advice:
        return inp.advice.length ? [{ type: 'bullets', items: inp.advice, size }] : [];
      case 'compare':
        return ctx.version !== 'parent' && inp.selfCompare?.length ? [advanced.compareTable(inp.selfCompare, { width })] : [];
      case SLOTS.teacherComment:
        return inp.teacherComment ? [{ type: 'text', text: inp.teacherComment, size }] : [];
      default:
        return [];
    }
  };
  const title = tidyFilled(`${inp.student.name} 的${cleanTopic(inp.topic)}回饋單`);
  return finish(
    compile(t, {
      version: ctx.version,
      vars,
      slot: (n, b) => slot(n, b),
      image: (src) => dataUrlToImage(ctx.images?.[src]),
      ...(ctx.override ? { override: ctx.override } : {}),
      title,
    }),
  );
}

/** 班級總表。 */
export function classDocFromTemplate(t: EditorTemplate, inp: ClassSummaryInput, ctx: CommonCtx): DocModel {
  const width = contentWidth(pageSetup(t.page));
  const vars = { 班級: inp.className, 事項: cleanTopic(inp.topic), 學校: ctx.school ?? inp.school ?? '' };
  return finish(
    compile(t, {
      version: ctx.version,
      vars,
      slot: (name) => (name === SLOTS.classTable ? classSummaryTable(inp, width) : []),
      image: (src) => dataUrlToImage(ctx.images?.[src]),
      title: tidyFilled(`${inp.className} ${cleanTopic(inp.topic)} 班級總表`),
    }),
  );
}
