// 編譯：範本 ＋ 某位學生的資料 → 輸出器讀的 DocModel。條件、變數、單一學生覆寫都在這裡套用。
import * as advanced from '../export/advanced';
import { A4_LANDSCAPE, A4_PORTRAIT, fillVars, tidyFilled, type Block, type DocModel, type PageDeco, type PageSetup } from '../export/model';
import { evalCondition } from './condition';
import { applyOverrides, type StudentOverride } from './overrides';
import { PAGE_SIZES, STAT_KEYS, type BulletsEB, type CalloutEB, type CompareEB, type DataEB, type EBlock, type EditorTemplate, type PageSpec, type ReportVersion } from './types';

export type SlotBlock = DataEB | BulletsEB | CalloutEB | CompareEB;

export interface CompileContext {
  version: ReportVersion;
  vars: Record<string, string | number | undefined>;
  /** 統計資料槽：應用層依 slot 名稱與區塊設定（圖表類型、顏色）回傳要放的區塊；回傳空陣列 = 沒有資料（區塊略過）。 */
  slot: (slot: string, block: SlotBlock) => Block[];
  /** 圖片參照 → PNG 位元組；找不到就略過該圖片。 */
  image?: (src: string) => Uint8Array | undefined;
  /** 這位學生的覆寫。 */
  override?: StudentOverride;
  title?: string;
}

export function pageSetup(p: PageSpec): PageSetup {
  const base = PAGE_SIZES[p.size];
  const landscape = p.orientation === 'landscape';
  const w = landscape ? base.h : base.w;
  const h = landscape ? base.w : base.h;
  const ref = landscape ? A4_LANDSCAPE : A4_PORTRAIT;
  return { w, h, mx: p.mx, mt: p.mt, mb: p.mb, footerFromBottom: ref.footerFromBottom };
}

export function compile(template: EditorTemplate, ctx: CompileContext): DocModel {
  const t = applyOverrides(template, ctx.override);
  const vars = { ...ctx.vars, ...(ctx.override?.vars ?? {}) };
  const cond = { version: ctx.version, vars };
  const fill = (s: string) => tidyFilled(fillVars(s, vars));
  const spacing = (b: EBlock) => ({ ...(b.before !== undefined ? { before: b.before } : {}), ...(b.after !== undefined ? { after: b.after } : {}) });

  const emit = (list: EBlock[]): Block[] => {
    const out: Block[] = [];
    for (const b of list) {
      if (!evalCondition(b.when, cond)) continue;
      switch (b.kind) {
        case 'heading':
          out.push({ type: 'heading', text: fill(b.text), size: b.size, ...(b.color ? { color: b.color } : {}), ...spacing(b) });
          break;
        case 'text': {
          // 內建回饋單的開場白預設空白（5.42 B 由數字卡取代）；區塊保留，老師的個別版本才有地方寫。空白就不佔行
          const s = fill(b.text);
          if (!s && (b.id === 'p-intro' || b.id === 'p-intro-brief')) break;
          out.push({ type: 'text', text: s, size: b.size, ...(b.color ? { color: b.color } : {}), ...(b.bg ? { bg: b.bg } : {}), ...spacing(b) });
          break;
        }
        case 'bullets': {
          // 槽帶入的是學生留言等資料，原樣輸出；只有範本自己的文字才換變數（#283：「{笑}」不被刪、「{姓名}」不被換回本人姓名）
          const got = b.slot ? ctx.slot(b.slot, b) : [];
          // 槽可以改用別的區塊呈現留言（留言卡，5.42 B）：原樣放進來，間距掛在最後一塊
          if (got.some((x) => x.type !== 'bullets')) {
            got.forEach((x, i) => out.push(i === got.length - 1 ? { ...x, ...spacing(b) } : x));
            break;
          }
          const items = b.slot ? got.flatMap((x) => (x.type === 'bullets' ? x.items : [])) : b.items.map(fill);
          if (items.length) out.push({ type: 'bullets', items, size: b.size, ...spacing(b) });
          break;
        }
        case 'data': {
          const blocks = ctx.slot(b.slot, b);
          blocks.forEach((x, i) => out.push(i === blocks.length - 1 && b.after !== undefined ? { ...x, after: b.after } : x));
          break;
        }
        case 'image': {
          const png = ctx.image?.(b.src);
          if (png) out.push({ type: 'image', png, w: b.w, h: b.h, ...spacing(b) });
          break;
        }
        case 'divider':
          out.push({ type: 'rule', ...spacing(b) });
          break;
        case 'pageBreak':
          out.push({ type: 'pagebreak' });
          break;
        case 'columns': {
          const cols = b.cols.map(emit);
          if (cols.some((c) => c.length)) out.push({ type: 'columns', cols, ...spacing(b) });
          break;
        }
        case 'hero':
          out.push(advanced.hero(fill(b.title), fill(b.subtitle) || undefined, { ...(b.fill ? { fill: b.fill } : {}), ...spacing(b) }));
          break;
        case 'stats': {
          const cards = b.items
            .filter((k) => !(k === 'rank' && ctx.version !== 'teacher'))
            .map((k) => ({ label: STAT_KEYS[k].label, value: String(vars[STAT_KEYS[k].varName] ?? '') }))
            .filter((c) => c.value !== '');
          const per = Math.max(1, Math.min(b.perRow, 6));
          for (let i = 0; i < cards.length; i += per) {
            const last = i + per >= cards.length;
            out.push(advanced.stats(cards.slice(i, i + per), { ...(b.fill ? { fill: b.fill } : {}), ...(last ? spacing(b) : { after: 6 }) }));
          }
          break;
        }
        case 'callout': {
          // 留言每則一行（#291）：不再用「；」接成一段，閱讀性較好，PDF 也能逐行分頁
          const text = b.slot ? ctx.slot(b.slot, b).flatMap((x) => (x.type === 'bullets' ? x.items : [])).join('\n') : fill(b.text);
          if (text) out.push({ type: 'callout', tone: b.tone, title: fill(b.title), text, ...spacing(b) });
          break;
        }
        case 'compare':
          out.push(...ctx.slot('compare', b).map((x) => ({ ...x, ...spacing(b) })));
          break;
      }
    }
    return out;
  };
  const out = emit(t.blocks);

  const doc: DocModel = { blocks: out, footerText: fill(t.page.footerText), lineH: t.lineH, page: pageSetup(t.page) };
  const title = ctx.title ?? (t.page.headerText ? fill(t.page.headerText) : undefined);
  if (title) doc.title = title;
  const logo = t.page.logoSrc ? ctx.image?.(t.page.logoSrc) : undefined;
  const deco: PageDeco = {
    ...(t.page.background ? { background: t.page.background } : {}),
    ...(t.page.frame ? { frame: t.page.frame } : {}),
    ...(t.page.headerText ? { headerText: fill(t.page.headerText) } : {}),
    ...(t.page.headerRight ? { headerRight: fill(t.page.headerRight) } : {}),
    ...(logo ? { logo: { png: logo, w: 90, h: 45 } } : {}),
  };
  if (Object.keys(deco).length) doc.deco = deco;
  return doc;
}
