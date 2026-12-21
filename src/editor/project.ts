// 編輯器相關資料存進使用者選定的資料夾：我的範本、設定兩層、各問卷的學生覆寫。
// 與 storage 的 FolderData（問卷與名單）分檔存放，兩邊版本號各自演進；匯出備份時一起打包（見 bundle）。
import { importTemplate } from './library';
import type { OverrideMap } from './overrides';
import { emptyLayers, persistable, type SettingsLayers } from './settings';
import { isHexColor, type EditorTemplate } from './types';
import { parseJsonText } from '../storage/json';

export const EDITOR_FILE = '問卷小幫手範本與版面.sfh';
export const EDITOR_VERSION = 2;

export interface EditorData {
  version: typeof EDITOR_VERSION;
  templates: EditorTemplate[];
  settings: Pick<SettingsLayers, 'global' | 'byKind'>;
  /** 問卷 id → 學生覆寫。 */
  overrides: Record<string, OverrideMap>;
  /** 圖片參照 → data URL（Logo 等小圖，存在設定檔裡；不含學生資料）。 */
  images: Record<string, string>;
}

export const emptyEditorData = (): EditorData => ({ version: EDITOR_VERSION, templates: [], settings: persistable(emptyLayers()), overrides: {}, images: {} });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 逐版轉換：每個函式把 N 版的原始資料升到 N+1 版。 */
const MIGRATIONS: Record<number, (d: Record<string, unknown>) => Record<string, unknown>> = {
  // v1（設計初稿）：settings 是單層扁平物件、範本放在 `layouts`。
  1: (d) => ({ ...d, version: 2, templates: d.layouts ?? [], settings: { global: isObj(d.settings) ? d.settings : {}, byKind: {} }, overrides: d.overrides ?? {} }),
};

export class EditorDataError extends Error {}

/** 個別學生版本的改寫也可能帶顏色：與範本同一套驗證，不合格的顏色拿掉（#266）。其餘結構不合的略過。 */
function cleanOverrides(raw: Record<string, unknown>): EditorData['overrides'] {
  const out: EditorData['overrides'] = {};
  for (const [survey, m] of Object.entries(raw)) {
    if (!isObj(m)) continue;
    const map: OverrideMap = {};
    for (const [student, so] of Object.entries(m)) {
      if (!isObj(so)) continue;
      const blocks: OverrideMap[string]['blocks'] = {};
      for (const [id, ov] of Object.entries(isObj(so.blocks) ? so.blocks : {})) {
        if (!isObj(ov)) continue;
        const clean: { hidden?: boolean; patch?: Record<string, unknown> } = {};
        if (ov.hidden === true) clean.hidden = true;
        if (isObj(ov.patch)) {
          const patch = { ...ov.patch };
          for (const k of ['color', 'bg', 'fill']) if (patch[k] !== undefined && !isHexColor(patch[k])) delete patch[k];
          if (patch.colors !== undefined && !(Array.isArray(patch.colors) && patch.colors.every(isHexColor))) delete patch.colors;
          if (Object.keys(patch).length) clean.patch = patch;
        }
        if (Object.keys(clean).length) blocks[id] = clean;
      }
      const vars: Record<string, string> = {};
      if (isObj(so.vars)) for (const [k, v] of Object.entries(so.vars)) if (typeof v === 'string') vars[k] = v;
      if (Object.keys(blocks).length || Object.keys(vars).length) map[student] = { blocks, ...(Object.keys(vars).length ? { vars } : {}) };
    }
    out[survey] = map;
  }
  return out;
}

/** 讀檔；較舊版本自動轉換，較新版本拒絕（避免舊網頁蓋掉新資料）。壞掉的範本略過並回報數量。 */
export function parseEditorData(text: string): { data: EditorData; skipped: number; migratedFrom?: number } {
  let raw: unknown;
  try {
    raw = parseJsonText(text);
  } catch {
    throw new EditorDataError('這不是設定檔');
  }
  if (!isObj(raw) || typeof raw.version !== 'number') throw new EditorDataError('這不是設定檔');
  if (raw.version > EDITOR_VERSION) throw new EditorDataError('這份設定來自較新的版本，請先更新網頁');
  const from = raw.version;
  let cur: Record<string, unknown> = raw;
  while ((cur.version as number) < EDITOR_VERSION) {
    const step = MIGRATIONS[cur.version as number];
    if (!step) throw new EditorDataError('不支援這個舊版本的設定檔');
    cur = step(cur);
  }
  const templates: EditorTemplate[] = [];
  let skipped = 0;
  for (const t of Array.isArray(cur.templates) ? cur.templates : []) {
    try {
      // 直接走匯入的清理流程，但保留原 id（覆寫與設定靠 id 對應）
      const keepId = isObj(t) && typeof t.id === 'string' ? t.id : null;
      const imp = importTemplate(JSON.stringify({ format: 'sfh-template', version: 1, template: t }), templates, { keepIds: true });
      templates.push(keepId ? { ...imp, ...(isObj(t) && typeof t.basedOn === 'string' ? { basedOn: t.basedOn } : {}), id: keepId, name: isObj(t) && typeof t.name === 'string' ? t.name : imp.name } : imp);
    } catch {
      skipped++;
    }
  }
  const s = isObj(cur.settings) ? cur.settings : {};
  const settings = {
    global: isObj(s.global) ? (s.global as SettingsLayers['global']) : {},
    byKind: isObj(s.byKind) ? (s.byKind as SettingsLayers['byKind']) : {},
  };
  const overrides = isObj(cur.overrides) ? cleanOverrides(cur.overrides) : {};
  const images: Record<string, string> = {};
  if (isObj(cur.images)) for (const [k, v] of Object.entries(cur.images)) if (typeof v === 'string' && v.startsWith('data:image/')) images[k] = v;
  return { data: { version: EDITOR_VERSION, templates, settings, overrides, images }, skipped, ...(from < EDITOR_VERSION ? { migratedFrom: from } : {}) };
}

export const serializeEditorData = (d: EditorData): string => JSON.stringify(d, null, 2);

/** 備份包：問卷與名單（storage 的設定檔文字）加上編輯器資料，一個 JSON，匯入時拆開。 */
export function bundleBackup(folderDataText: string, editor: EditorData): string {
  return JSON.stringify({ format: 'sfh-backup', version: 1, folder: folderDataText, editor: serializeEditorData(editor) });
}
export function unbundleBackup(text: string): { folder: string; editor: string } {
  const raw: unknown = JSON.parse(text);
  if (!isObj(raw) || raw.format !== 'sfh-backup' || typeof raw.folder !== 'string' || typeof raw.editor !== 'string') throw new EditorDataError('這不是備份檔');
  return { folder: raw.folder, editor: raw.editor };
}

/** 合併進目前的資料：已有的不動，只補沒有的（範本看 id、設定看欄位、覆寫與圖片看鍵）。 */
export function mergeEditorData(base: EditorData, incoming: EditorData): EditorData {
  const ids = new Set(base.templates.map((t) => t.id));
  const templates = [...base.templates, ...incoming.templates.filter((t) => !ids.has(t.id))];
  const byKind: SettingsLayers['byKind'] = { ...incoming.settings.byKind };
  for (const [k, v] of Object.entries(base.settings.byKind)) byKind[k] = { ...(incoming.settings.byKind[k] ?? {}), ...v };
  const overrides: EditorData['overrides'] = { ...incoming.overrides };
  for (const [k, v] of Object.entries(base.overrides)) overrides[k] = { ...(incoming.overrides[k] ?? {}), ...v };
  return {
    version: EDITOR_VERSION,
    templates,
    settings: { global: { ...incoming.settings.global, ...base.settings.global }, byKind },
    overrides,
    images: { ...incoming.images, ...base.images },
  };
}

export interface BackupSummary {
  surveys: number;
  rosters: number;
  templates: number;
  overrides: number;
  /** 備份內的個別學生版本（區塊與變數覆寫）總數。 */
  settingLayers: number;
  images: number;
}

/** 還原前給老師看的內容摘要。 */
export function summarizeBackup(folder: { surveys: unknown[]; rosters: unknown[] }, editor: EditorData): BackupSummary {
  return {
    surveys: folder.surveys.length,
    rosters: folder.rosters.length,
    templates: editor.templates.length,
    overrides: Object.values(editor.overrides).reduce((n, o) => n + Object.keys(o).length, 0),
    settingLayers: Object.keys(editor.settings.global).length + Object.values(editor.settings.byKind).reduce((n, o) => n + Object.keys(o).length, 0),
    images: Object.keys(editor.images).length,
  };
}
