// 編輯器的畫面狀態：自己一個小 store，不碰 app 的 store（只讀資料夾狀態、用它的提示訊息）。
// 編輯器資料（我的範本、學生覆寫、圖片）寫進資料夾的 EDITOR_FILE；沒有資料夾時只留在記憶體並提示下載。
import { useEffect, useReducer } from 'preact/hooks';
import { getState as appState, noteFolderWriteError, onFolderChange, set as appSet, setSettingsKeywords } from '../../app/store';
import type { FolderStore } from '../../storage';
import { createDebouncedFile } from '../../storage/debounced-file';
import { addUnsavedCheck } from '../../app/update';
import { downloadText } from '../../storage';
import { builtinTemplates } from '../../editor/builtin';
import { type History, canRedo, canUndo, commit, createHistory, redo, undo } from '../../editor/history';
import { ensureEditable, exportTemplate, importTemplate, resetToBuiltin, TemplateImportError, uniqueName } from '../../editor/library';
import { blankBlock, dropBlock, duplicateBlock, findBlock, insertBlock, moveBlock, removeBlock, setColumnCount, setPage, updateBlock } from '../../editor/ops';
import { type BlockOverride, type OverrideMap, setBlockOverride, setVarOverride } from '../../editor/overrides';
import { pickTemplates, type TemplatePick } from '../../app/render';
import { imageMime } from '../../export/image';
import { migrateStudentKeys } from '../../app/student-key';
import { EDITOR_FILE, type EditorData, emptyEditorData, mergeEditorData, parseEditorData, serializeEditorData } from '../../editor/project';
import type { EBlock, EBlockKind, EditorTemplate, PageSpec } from '../../editor/types';
import { type Layer, type ReportSettings, emptyLayers, resolveSettings } from '../../editor/settings';
import { extra } from '../strings-extra';

export type Screen = 'library' | 'edit';
export type Panel = 'props' | 'add' | 'page' | 'student' | 'menu' | null;

export interface ES {
  loaded: boolean;
  screen: Screen;
  data: EditorData;
  /** 正在編輯的範本（含復原歷史）；內建範本在第一次修改時才複製成「我的範本」。 */
  hist: History<EditorTemplate> | null;
  sel: string | null;
  /** 手機：預設捲動模式，打開「編輯」才能選取與修改。 */
  editMode: boolean;
  view: 'preview' | 'list';
  /** 預覽縮放；null = 符合寬度。 */
  zoom: number | null;
  panel: Panel;
  /** 「個別學生版本」：選到某位學生後，文字等修改只存在這位學生身上。 */
  student: string | null;
  /** 資料沒有存進資料夾（沒資料夾或寫入失敗）。 */
  unsaved: boolean;
  /** 範本庫選單開在哪份範本。 */
  menuFor: string | null;
  confirm: null | { kind: 'delete' | 'reset'; id: string };
  /** 目前正在輸出時要用的範本。 */
  useId: string | null;
  /** 「這次輸出」層：只對這一次有效，不存檔。 */
  run: Partial<ReportSettings>;
}

const init: ES = {
  loaded: false,
  screen: 'library',
  data: emptyEditorData(),
  hist: null,
  sel: null,
  editMode: false,
  view: 'preview',
  zoom: null,
  panel: null,
  student: null,
  unsaved: false,
  menuFor: null,
  confirm: null,
  useId: null,
  run: {},
};

let st: ES = init;
const subs = new Set<() => void>();
export const es = (): ES => st;
function put(p: Partial<ES>): void {
  st = { ...st, ...p };
  subs.forEach((f) => f());
}
export function useEditor(): ES {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    subs.add(tick as () => void);
    return () => void subs.delete(tick as () => void);
  }, []);
  return st;
}
const toast = (m: string): void => appSet({ toast: m });

/** 範本庫的全部範本：我的在前，內建在後。 */
export const allTemplates = (d: EditorData = st.data): EditorTemplate[] => [...d.templates, ...builtinTemplates()];
export const current = (): EditorTemplate | null => st.hist?.present ?? null;

// ---- 讀寫 ----

/** 編輯器資料是從哪個資料夾讀回來的（null = 沒有讀過任何資料夾）。寫檔時資料夾不同就先讀回合併，絕不直接覆蓋（#269）。 */
let loadedFrom: FolderStore | null = null;
const editorFile = createDebouncedFile();

/** 讀資料夾裡的編輯器檔；沒有檔回傳 null，讀不到或壞檔丟例外。 */
async function readFolder(store: FolderStore): Promise<EditorData | null> {
  const text = await store.read(EDITOR_FILE);
  // 空檔（第一次寫入到一半就關頁面會留下 0 位元組的檔）沒有任何內容可以保護，當成沒有檔（#448）
  if (text === null || text.trim() === '') return null;
  const r = parseEditorData(text);
  if (r.skipped) toast(extra().editorState.skipped(r.skipped));
  return r.data;
}

let loading: Promise<void> | null = null;
/** 讀資料夾裡的範本檔；同時呼叫多次只讀一次（#323）。 */
export function load(): Promise<void> {
  loading ??= loadOnce().finally(() => {
    loading = null;
  });
  return loading;
}

async function loadOnce(): Promise<void> {
  const f = appState().folder;
  if (st.loaded && (f.state !== 'ready' || f.store === loadedFrom)) return;
  if (st.loaded) return reloadForFolder();
  let data = emptyEditorData();
  let unsaved = f.state !== 'ready';
  if (f.state === 'ready') {
    try {
      const file = await readFolder(f.store);
      // 讀取期間已經還原了整包備份：以還原的內容為準，不用讀到的舊資料蓋掉（#323）
      if (st.loaded) return;
      data = file ?? data;
      loadedFrom = f.store;
      unsaved = false;
    } catch {
      if (st.loaded) return;
      toast(extra().editorState.unreadable);
      unsaved = true;
    }
  }
  if (st.loaded) return; // 讀檔期間已由別的呼叫載入
  put({ loaded: true, data, unsaved, useId: data.settings.global.templateId || null });
  shareKeywords();
}

/** 把設定頁的「關鍵字提醒」交給審稿（新建的審稿會併進去，#273）。 */
function shareKeywords(): void {
  setSettingsKeywords((kind) => (st.loaded ? resolveSettings(layers(), kind).keywords : []));
}

/**
 * 資料夾換了（重新授權、選了資料夾）：讀回新資料夾的檔，與記憶體中的資料合併（記憶體的修改為準），
 * 記憶體有新東西就寫回去（#269）。還沒載入過的編輯器不用處理，下次 load 會讀新資料夾。
 */
export async function reloadForFolder(): Promise<void> {
  if (!st.loaded) return;
  const f = appState().folder;
  if (f.state !== 'ready' || f.store === loadedFrom) return;
  const store = f.store;
  let file: EditorData | null;
  try {
    file = await readFolder(store);
  } catch {
    toast(extra().editorState.unreadable);
    return put({ unsaved: true });
  }
  if (appState().folder.state !== 'ready' || (appState().folder as { store: FolderStore }).store !== store) return;
  loadedFrom = store;
  const merged = file ? mergeEditorData(st.data, file) : st.data;
  put({ data: merged, useId: st.useId ?? (merged.settings.global.templateId || null) });
  if (st.unsaved || editorFile.queued()) save(merged);
}
onFolderChange(() => void reloadForFolder());
// 換版前的判斷（#276）：沒有資料夾、編輯器裡有還沒下載的資料
addUnsavedCheck(() => st.loaded && st.unsaved && serializeEditorData(st.data) !== serializeEditorData(emptyEditorData()));

async function write(data: EditorData): Promise<void> {
  const f = appState().folder;
  if (f.state !== 'ready') return put({ unsaved: true });
  const store = f.store;
  try {
    let out = data;
    if (store !== loadedFrom) {
      // 這份資料不是從這個資料夾讀來的：先讀回資料夾裡的檔合併，絕不直接覆蓋（#269）
      const file = await readFolder(store);
      if (file) {
        out = mergeEditorData(data, file);
        put({ data: mergeEditorData(st.data, file) });
      }
      loadedFrom = store;
    }
    await store.write(EDITOR_FILE, serializeEditorData(out));
    if (!editorFile.queued()) put({ unsaved: false });
  } catch (e) {
    put({ unsaved: true });
    toast((await noteFolderWriteError(e)) ?? extra().editorState.saveFail);
  }
}
function save(data: EditorData): void {
  put({ data });
  editorFile.schedule(() => write(data));
}
export function downloadBackup(): void {
  downloadText(EDITOR_FILE, serializeEditorData(st.data));
  put({ unsaved: false });
}

// ---- 範本庫 ----

function setMine(list: EditorTemplate[]): void {
  save({ ...st.data, templates: list });
}
function upsertMine(t: EditorTemplate): void {
  const list = st.data.templates;
  setMine(list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [t, ...list]);
}

export function openEditor(id: string): void {
  const t = allTemplates().find((x) => x.id === id);
  if (!t) return;
  put({ hist: createHistory(t), screen: 'edit', sel: null, panel: null, student: null, editMode: false, view: 'preview', zoom: null, menuFor: null });
}
export function backToLibrary(): void {
  put({ screen: 'library', hist: null, sel: null, panel: null, student: null });
}
export function chooseTemplate(id: string): void {
  const data = { ...st.data, settings: { ...st.data.settings, global: { ...st.data.settings.global, templateId: id } } };
  put({ useId: id, menuFor: null });
  save(data);
  toast(extra().editorState.willUse);
}
/** 輸出頁選範本：和範本庫的「用這份輸出」同一個設定（`settings.global.templateId`），不跳提示。 */
export function setOutputTemplate(id: string): void {
  put({ useId: id });
  save({ ...st.data, settings: { ...st.data.settings, global: { ...st.data.settings.global, templateId: id } } });
}
export function duplicate(id: string): void {
  const t = allTemplates().find((x) => x.id === id);
  if (!t) return;
  const copy = ensureEditable({ ...t, builtin: true }, st.data.templates);
  const named = { ...copy, name: uniqueName(`${t.name.replace(extra().editorState.mine, '')}${extra().editorState.copySuffix}`, st.data.templates), basedOn: t.builtin ? t.id : t.basedOn };
  upsertMine(named);
  put({ menuFor: null });
  toast(extra().editorState.copied(named.name));
}
export function newTemplate(): void {
  const base = builtinTemplates()[0]!;
  const t = { ...ensureEditable(base, st.data.templates), name: extra().editorState.newName, blocks: [] as EBlock[] };
  upsertMine(t);
  openEditor(t.id);
}
export function removeTemplate(id: string): void {
  setMine(st.data.templates.filter((x) => x.id !== id));
  put({ confirm: null, menuFor: null, useId: st.useId === id ? null : st.useId });
}
export function resetTemplate(id: string): void {
  const mine = st.data.templates.find((x) => x.id === id);
  const orig = mine?.basedOn ? resetToBuiltin(mine.basedOn) : null;
  if (!mine || !orig) return;
  upsertMine({ ...orig, id: mine.id, name: mine.name, builtin: false, basedOn: orig.id });
  put({ confirm: null, menuFor: null });
  toast(extra().editorState.restored);
}
export function exportOne(id: string): void {
  const t = allTemplates().find((x) => x.id === id);
  if (!t) return;
  downloadText(`${t.name}.json`, exportTemplate(t));
  put({ menuFor: null });
}
export async function importFile(file: File): Promise<void> {
  try {
    const t = importTemplate(await file.text(), st.data.templates);
    upsertMine(t);
    toast(extra().editorState.imported(t.name));
  } catch (e) {
    toast(e instanceof TemplateImportError ? e.message : extra().editorState.importFail);
  }
}

// ---- 編輯 ----

/** 套用一次修改。內建範本先複製成「我的範本」；同一個 key 連續輸入合成一步復原。 */
function apply(fn: (t: EditorTemplate) => EditorTemplate, key?: string): void {
  const h = st.hist;
  if (!h) return;
  let base = h.present;
  let hist = h;
  if (base.builtin) {
    base = ensureEditable(base, st.data.templates);
    hist = { ...h, present: base };
    toast(extra().editorState.builtinCopied(base.name));
  }
  const next = fn(base);
  const nh = next === base && hist === h ? h : commit(hist, next, key);
  put({ hist: nh });
  if (!nh.present.builtin) upsertMine(nh.present);
}

export const addBlock = (kind: EBlockKind, preset?: Partial<EBlock>): void => {
  const after = st.sel ?? undefined;
  let newId = '';
  const selBlock = st.sel && st.hist ? findBlock(st.hist.present, st.sel) : null;
  apply((t) => {
    const b = { ...blankBlock(kind), ...(preset ?? {}) } as EBlock;
    newId = b.id;
    // 選到的是多欄：新區塊放進第一欄
    if (selBlock?.kind === 'columns') return insertBlock(t, b, undefined, { columnsId: selBlock.id, col: 0 });
    return insertBlock(t, b, after);
  });
  put({ sel: newId, panel: 'props' });
};
export const patchBlock = (id: string, patch: Record<string, unknown>, key?: string): void => apply((t) => updateBlock(t, id, patch), key);
export const deleteBlock = (id: string): void => {
  apply((t) => removeBlock(t, id));
  put({ sel: null, panel: null });
};
export const moveSel = (id: string, d: -1 | 1): void => apply((t) => moveBlock(t, id, d));
export const dropSel = (id: string, target: string, before: boolean): void => apply((t) => dropBlock(t, id, target, before));
export const dupBlock = (id: string): void => apply((t) => duplicateBlock(t, id));
export const patchPage = (p: Partial<PageSpec>): void => apply((t) => setPage(t, p));
export const renameTemplate = (name: string): void => apply((t) => ({ ...t, name }), 'rename');
export const columnCount = (id: string, n: number): void => apply((t) => setColumnCount(t, id, n));
export const doUndo = (): void => {
  if (st.hist && canUndo(st.hist)) {
    const nh = undo(st.hist);
    put({ hist: nh });
    if (!nh.present.builtin) upsertMine(nh.present);
  }
};
export const doRedo = (): void => {
  if (st.hist && canRedo(st.hist)) {
    const nh = redo(st.hist);
    put({ hist: nh });
    if (!nh.present.builtin) upsertMine(nh.present);
  }
};
export const select = (id: string | null): void => put({ sel: id });
export const setPanel = (panel: Panel): void => put({ panel });
export const setView = (view: ES['view']): void => put({ view });
export const setEditMode = (editMode: boolean): void => put({ editMode, sel: editMode ? st.sel : null, panel: null });
export const setZoom = (zoom: number | null): void => put({ zoom });
export const setMenuFor = (menuFor: string | null): void => put({ menuFor });
export const setConfirm = (confirm: ES['confirm']): void => put({ confirm, menuFor: confirm ? null : st.menuFor });

// ---- 圖片 ----

export async function addImage(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) {
    toast(extra().editorState.pickImage);
    return null;
  }
  if (file.size > 300 * 1024) {
    toast(extra().editorState.imageTooBig);
    return null;
  }
  const url = await new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
  // 內容不是 PNG／JPEG 的（含改副檔名的壞檔）上傳時就擋下，不要到試印才失敗（#428）
  if (!imageMime(new Uint8Array(await file.slice(0, 8).arrayBuffer()))) {
    toast(extra().editorState.pickImage);
    return null;
  }
  const key = `img-${Date.now().toString(36)}`;
  save({ ...st.data, images: { ...st.data.images, [key]: url } });
  return key;
}

// ---- 個別學生版本 ----

export const overrideKey = (): string => appState().session?.surveyId ?? '_sample';
/** 這份問卷的個別學生版本；舊版以名單原文組的鍵（座號沒正規化）在這裡換成新鍵（#268），下次存檔時一併寫回。 */
export const currentOverrides = (): OverrideMap => migrateStudentKeys(st.data.overrides[overrideKey()] ?? {}, appState().session?.rosterRows ?? []);
function saveOverrides(m: OverrideMap): void {
  const overrides = { ...st.data.overrides };
  if (Object.keys(m).length) overrides[overrideKey()] = m;
  else delete overrides[overrideKey()];
  save({ ...st.data, overrides });
}
export const pickStudent = (student: string | null): void => put({ student, panel: null });
export function overrideBlock(blockId: string, ov: BlockOverride): void {
  if (!st.student) return;
  saveOverrides(setBlockOverride(currentOverrides(), st.student, blockId, ov));
}
export function overrideVar(name: string, value: string | undefined): void {
  if (!st.student) return;
  saveOverrides(setVarOverride(currentOverrides(), st.student, name, value));
}

/** 輸出時實際用的範本（輸出用範本；沒選就用內建）。 */
export const pickedTemplates = (): TemplatePick => pickTemplates(allTemplates(), st.useId);

// ---- 三層設定 ----

/** 目前的三層（含不存檔的「這次輸出」）。 */
export const layers = () => ({ ...emptyLayers(), global: st.data.settings.global, byKind: st.data.settings.byKind, run: st.run });

/** 設定某層的某個欄位；value 為 undefined 就是「還原到上一層的值」。 */
export function setLayerValue<K extends keyof ReportSettings>(layer: Layer, kind: string, key: K, value: ReportSettings[K] | undefined): void {
  const strip = (o: Partial<ReportSettings>): Partial<ReportSettings> => {
    const n = { ...o };
    if (value === undefined) delete n[key];
    else n[key] = value;
    return n;
  };
  if (layer === 'run') put({ run: strip(st.run) });
  else if (layer === 'global') save({ ...st.data, settings: { ...st.data.settings, global: strip(st.data.settings.global) } });
  else save({ ...st.data, settings: { ...st.data.settings, byKind: { ...st.data.settings.byKind, [kind]: strip(st.data.settings.byKind[kind] ?? {}) } } });
  if (key === 'keywords') shareKeywords();
}

// ---- 備份與還原 ----

/** 還原：換掉或合併編輯器資料（範本、設定、覆寫、圖片）。 */
export function applyEditorData(data: EditorData): void {
  save(data);
  put({ loaded: true, useId: data.settings.global.templateId || st.useId });
}
