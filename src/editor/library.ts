// 範本庫與匯出入：內建範本不可改（第一次修改複製成「我的範本」）、恢復預設、單一範本的匯出入與分享。
import { builtinTemplates } from './builtin';
import { newId, walk } from './ops';
import type { EBlock, EBlockKind, EditorTemplate, StatKey } from './types';
import { PAGE_SIZES, STAT_KEYS, isBlockKind, isHexColor } from './types';
import { parseJsonText } from '../storage/json';

export const TEMPLATE_FORMAT = 'sfh-template';

/** 取出可編輯的範本：內建的先複製成「我的範本」（名稱加「（我的）」，已存在則加序號）。 */
export function ensureEditable(t: EditorTemplate, mine: EditorTemplate[]): EditorTemplate {
  if (!t.builtin) return t;
  const copy: EditorTemplate = JSON.parse(JSON.stringify(t));
  copy.id = `mine-${newId()}`;
  copy.builtin = false;
  copy.basedOn = t.id;
  copy.name = uniqueName(`${t.name}（我的）`, mine);
  return copy;
}

export function uniqueName(name: string, existing: EditorTemplate[]): string {
  const used = new Set(existing.map((e) => e.name));
  if (!used.has(name)) return name;
  for (let i = 2; ; i++) if (!used.has(`${name} ${i}`)) return `${name} ${i}`;
}

/** 恢復預設：回傳該範本對應的內建原版（我的範本以其來源內建 id 判斷不了，所以由呼叫端傳內建 id）。 */
export function resetToBuiltin(builtinId: string): EditorTemplate | null {
  return builtinTemplates().find((b) => b.id === builtinId) ?? null;
}

/** 匯出單一範本為 JSON 文字（可分享）。不含學生資料；圖片只存參照名稱。 */
export function exportTemplate(t: EditorTemplate): string {
  return JSON.stringify({ format: TEMPLATE_FORMAT, version: 1, template: { ...t, builtin: false } }, null, 2);
}

export class TemplateImportError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);

type Raw = Record<string, unknown>;
/**
 * 每種區塊的必要欄位補預設（#266、#289）：以 `Record<EBlockKind, …>` 寫，新增種類沒補清理函式就編譯失敗。
 * 壞檔或舊版檔案缺欄位時補上，避免編輯器或輸出當掉。
 */
const FIX: Record<EBlockKind, (b: Raw, seen: Set<string>, keepIds: boolean) => void> = {
  heading: (b) => {
    if (typeof b.size !== 'number') b.size = 11;
    b.text = str(b.text);
  },
  text: (b) => {
    if (typeof b.size !== 'number') b.size = 11;
    b.text = str(b.text);
  },
  bullets: (b) => {
    if (typeof b.size !== 'number') b.size = 11;
    b.items = Array.isArray(b.items) ? b.items.filter((x): x is string => typeof x === 'string') : [];
    if (b.slot !== undefined && typeof b.slot !== 'string') delete b.slot;
  },
  data: (b) => {
    b.slot = str(b.slot);
    if (!['table', 'chart', 'comments', 'teacherComment'].includes(b.dataKind as string)) b.dataKind = 'table';
  },
  image: (b) => {
    b.src = str(b.src);
    if (typeof b.w !== 'number') b.w = 120;
    if (typeof b.h !== 'number') b.h = 60;
  },
  divider: () => {},
  pageBreak: () => {},
  columns: (b, seen, keepIds) => {
    const cols = Array.isArray(b.cols) ? b.cols : [];
    b.cols = cols.map((c) => (Array.isArray(c) ? c.map((x) => cleanBlock(x, seen, keepIds)).filter((x): x is EBlock => x !== null) : []));
    if ((b.cols as unknown[]).length < 2) b.cols = [[], []];
  },
  hero: (b) => {
    b.title = str(b.title);
    b.subtitle = str(b.subtitle);
  },
  stats: (b) => {
    const items = Array.isArray(b.items) ? b.items.filter((k): k is StatKey => typeof k === 'string' && Object.hasOwn(STAT_KEYS, k)) : [];
    b.items = [...new Set(items)];
    const per = typeof b.perRow === 'number' && Number.isFinite(b.perRow) ? Math.round(b.perRow) : 3;
    b.perRow = Math.min(Math.max(per, 1), 6); // 與輸出端（compile）同一個範圍
  },
  callout: (b) => {
    if (!['praise', 'hint', 'quote', 'teacher', 'next'].includes(b.tone as string)) b.tone = 'praise';
    b.title = str(b.title);
    b.text = str(b.text);
    if (b.slot !== undefined && typeof b.slot !== 'string') delete b.slot;
  },
  compare: () => {},
};

/** 顏色欄位只收 #rrggbb；不合格就拿掉（用預設色），避免奇怪的值流進 HTML 列印或讓 Word 輸出拋錯（#266）。 */
function cleanColors(b: Raw): void {
  for (const k of ['color', 'bg', 'fill'] as const) if (b[k] !== undefined && !isHexColor(b[k])) delete b[k];
  if (b.colors !== undefined) {
    const list = Array.isArray(b.colors) ? b.colors.filter(isHexColor) : [];
    if (list.length) b.colors = list;
    else delete b.colors;
  }
}

/**
 * 清理一個區塊。keepIds：讀回自己資料夾裡的範本時保留原 id（個別學生版本靠區塊 id 對應，#267），
 * 只有 id 不是字串或在同一份範本內重複時才重發；匯入別人分享的範本則一律重發，避免和現有範本撞號。
 */
function cleanBlock(v: unknown, seen: Set<string>, keepIds = false): EBlock | null {
  if (!isObj(v) || !isBlockKind(v.kind)) return null;
  const b: Raw = { ...v };
  const id = keepIds && typeof b.id === 'string' && b.id !== '' && !seen.has(b.id) ? b.id : newId();
  b.id = id;
  seen.add(id);
  FIX[v.kind](b, seen, keepIds);
  cleanColors(b);
  return b as unknown as EBlock;
}

/** 讀範本檔；格式不對丟 TemplateImportError。回傳的範本一律不是內建，id 重發、名稱不重複；區塊 id 預設重發（keepIds 時保留）。 */
export function importTemplate(text: string, existing: EditorTemplate[], opts: { keepIds?: boolean } = {}): EditorTemplate {
  let raw: unknown;
  try {
    raw = parseJsonText(text);
  } catch {
    throw new TemplateImportError('這不是範本檔');
  }
  if (!isObj(raw) || raw.format !== TEMPLATE_FORMAT || typeof raw.version !== 'number' || !isObj(raw.template)) throw new TemplateImportError('這不是範本檔');
  if (raw.version > 1) throw new TemplateImportError('這個範本來自較新的版本，請先更新網頁');
  const t = raw.template;
  const page = isObj(t.page) ? t.page : {};
  const size = (['A4', 'A5', 'Letter'] as const).find((s) => s === page.size) ?? 'A4';
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, 0), 200) : d);
  const seen = new Set<string>();
  const blocks = (Array.isArray(t.blocks) ? t.blocks : []).map((x) => cleanBlock(x, seen, opts.keepIds === true)).filter((x): x is EBlock => x !== null);
  const result: EditorTemplate = {
    id: `mine-${newId()}`,
    name: uniqueName(typeof t.name === 'string' && t.name.trim() ? t.name.trim().slice(0, 40) : '匯入的範本', existing),
    builtin: false,
    forKind: t.forKind === 'opinion' || t.forKind === 'vote' ? t.forKind : 'feedback',
    lineH: num(t.lineH, 18) || 18,
    page: {
      size,
      orientation: page.orientation === 'landscape' ? 'landscape' : 'portrait',
      mx: num(page.mx, 56.7),
      mt: num(page.mt, 56.7),
      mb: num(page.mb, 70),
      footerText: typeof page.footerText === 'string' ? page.footerText : '',
      ...(typeof page.headerText === 'string' ? { headerText: page.headerText } : {}),
      ...(typeof page.headerRight === 'string' ? { headerRight: page.headerRight } : {}),
      ...(typeof page.background === 'string' && isHexColor(page.background) ? { background: page.background } : {}),
      ...(typeof page.logoSrc === 'string' ? { logoSrc: page.logoSrc } : {}),
      ...(isObj(page.frame) && isHexColor(page.frame.color)
        ? { frame: { color: page.frame.color, width: num(page.frame.width, 1), rounded: page.frame.rounded === true } }
        : {}),
    },
    blocks,
  };
  // 邊界不可大到沒有內文空間
  const dim = PAGE_SIZES[size];
  const w = result.page.orientation === 'landscape' ? dim.h : dim.w;
  if (result.page.mx * 2 > w / 2) result.page.mx = 56.7; // 左右邊界合計超過頁寬一半就還原
  return result;
}

/** 範本引用的圖片參照（匯出分享時提醒「圖片不隨檔案」）。 */
export function referencedImages(t: EditorTemplate): string[] {
  const out = new Set<string>();
  if (t.page.logoSrc) out.add(t.page.logoSrc);
  walk(t.blocks, (b) => b.kind === 'image' && b.src && out.add(b.src));
  return [...out];
}
