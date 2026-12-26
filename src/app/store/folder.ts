// 電腦資料夾與設定檔：開機、讀寫、合併、鎖定、匯入匯出。
import type { FileLike } from '../load';
import { type FolderData, type FolderStatus, type FolderStore, type Prefs, SETTINGS_FILE, applyFolderChanges, applyTheme, downloadText, emptyFolderData, forgetFolder, loadPrefs, mergeFolderData, parseFolderData, pickFolder, reauthorizeFolder, restoreFolder, saveFile, savePrefs, serializeFolderData } from '../../storage';
import { type GuardedCodec, guardedRead } from '../../storage/guarded-file';
import { applyLang } from '../../ui/locale';
import { backupToDrive, resetCloudCheck } from './cloud-backup';
import { extra } from '../../ui/strings-extra';
import { getState, isOldBrowser, noticeRecovery, recoveryFileName, set } from './core';

/** 啟動：還原偏好與資料夾，並讀回資料夾裡的設定。 */
export async function boot(): Promise<void> {
  const prefs = loadPrefs();
  applyTheme(prefs.theme);
  await applyLang(prefs.lang).catch(() => false);
  const folder = await restoreFolder().catch((): FolderStatus => ({
    state: "none",
  }));
  set({ prefs, folder, oldBrowser: isOldBrowser(), ready: true });
  if (folder.state === "ready") await loadFromFolder();
}

/* ───────── 設定檔（#376） ───────── */

const settingsCodec: GuardedCodec<FolderData> = { serialize: serializeFolderData, parse: parseFolderData, merge: mergeFolderData };

/** 原檔讀不到時改存的復原檔名。 */
let settingsRecovery: string | null = null;

/** 這一頁上次從哪個資料夾讀到或寫出什麼（#380）；用來分辨是自己改的，還是別人改的。 */
let synced: { store: FolderStore; data: FolderData } | null = null;

/** 設定檔的讀寫排成一列，避免讀到一半又被另一次寫入蓋掉。 */
let settingsQueue: Promise<unknown> = Promise.resolve();

function queued<T>(job: () => Promise<T>): Promise<T> {
  const p = settingsQueue.then(job);
  settingsQueue = p.catch(() => undefined);
  return p;
}

function lockSettings(): void {
  settingsRecovery ??= recoveryFileName(SETTINGS_FILE);
  synced = null;
  set({ settingsLocked: true, toast: extra().store.settingsUnreadable });
}

function unlockSettings(): void {
  settingsRecovery = null;
  set({ settingsLocked: false });
}

/** 開機時讀回資料夾裡的設定（只給 boot 用；重新授權走 adoptFolder 以免蓋掉記憶體中的修改，#272）。 */
async function loadFromFolder(): Promise<void> {
  const f = getState().folder;
  if (f.state !== "ready") return;
  await queued(async () => {
    const r = await guardedRead(f.store, SETTINGS_FILE, settingsCodec);
    if (r.kind === "locked") return lockSettings();
    synced = { store: f.store, data: r.kind === "ok" ? r.value : emptyFolderData() };
    if (r.kind === "ok") set({ data: r.value });
  });
}

/** 「重試讀取」：讀得到就解鎖，鎖住期間的修改與檔案合併後寫回；還是讀不到就維持鎖定。 */
export async function retrySettings(): Promise<void> {
  const f = getState().folder;
  if (f.state !== "ready" || !getState().settingsLocked) return;
  const r = await guardedRead(f.store, SETTINGS_FILE, settingsCodec);
  if (r.kind === "locked") {
    set({ toast: extra().store.settingsUnreadable });
    return;
  }
  unlockSettings();
  const { data, dirty } = getState();
  const next = r.kind === "ok" ? mergeFolderData(r.value, data) : data;
  if (dirty) await persist(next);
  else set({ data: next });
}

export function updatePrefs(p: Partial<Prefs>): void {
  const prefs = { ...getState().prefs, ...p };
  savePrefs(prefs);
  applyTheme(prefs.theme);
  set({ prefs });
  if (p.lang) void applyLang(prefs.lang).then((changed) => changed && set({}));
}

export function dismiss(key: string): void {
  const { dismissed } = getState().prefs;
  if (!dismissed.includes(key)) updatePrefs({ dismissed: [...dismissed, key] });
}

/**
 * 寫入資料夾失敗時判斷原因（#342）：使用中途權限被收回，就把狀態改成「需要重新授權」；
 * 資料夾被搬走或刪除，就改成「沒有資料夾」並忘記舊代號。回傳要顯示的說明；其他原因回傳 null（呼叫端顯示一般的失敗提示）。
 */
export async function noteFolderWriteError(e: unknown): Promise<string | null> {
  const f = getState().folder;
  if (f.state !== "ready" || !(e instanceof DOMException)) return null;
  if (e.name === "NotAllowedError" || e.name === "SecurityError") {
    const perm = await (f.store.permission?.() ?? Promise.resolve("prompt")).catch(() => "prompt");
    if (perm === "granted") return null;
    set({ folder: { state: "needsPermission", name: f.store.name } });
    return extra().store.folderPermissionLost;
  }
  if (e.name === "NotFoundError") {
    set({ folder: { state: "none" } });
    await forgetFolder().catch(() => undefined);
    return extra().store.folderGone;
  }
  return null;
}

/** 存設定：有資料夾就直接寫；沒有就記下「還沒下載」。 */
export async function persist(data: FolderData): Promise<void> {
  await saveLocal(data);
  void backupToDrive();
}

export async function saveLocal(data: FolderData): Promise<void> {
  set({ data });
  await queued(writeSettings);
}

async function writeSettings(): Promise<void> {
  const f = getState().folder;
  if (f.state !== "ready") {
    set({ dirty: true });
    return;
  }
  const { store } = f;
  const data = getState().data;
  let out = data;
  try {
    if (!getState().settingsLocked) {
      // 寫之前先確認原檔讀得懂；讀不到就鎖住，不覆蓋
      const text = await store.read(SETTINGS_FILE).catch(async (e: unknown) => {
        if (await noteFolderWriteError(e)) throw e;
        return undefined;
      });
      try {
        if (text === undefined) throw new Error("unreadable");
        if (text !== null) {
          // 寫入前重讀並合併，不蓋掉別的分頁或電腦後來存的內容（#380）
          const theirs = parseFolderData(text);
          out = synced?.store === store ? applyFolderChanges(synced.data, theirs, data) : mergeFolderData(theirs, data);
        }
      } catch {
        lockSettings();
      }
    }
    if (getState().settingsLocked) {
      await store.write(settingsRecovery!, serializeFolderData(data));
      set({ dirty: true });
      noticeRecovery(settingsRecovery!);
      return;
    }
    await store.write(SETTINGS_FILE, serializeFolderData(out));
    synced = { store, data: out };
    // 寫入期間記憶體又改過的話，把那部分套在合併結果上
    set((s) => ({ data: s.data === data ? out : applyFolderChanges(data, out, s.data), dirty: false }));
  } catch (e) {
    const why = await noteFolderWriteError(e);
    set({ dirty: true, toast: why ?? extra().store.folderWriteFail });
  }
}

/** 保存設定檔：手機走分享選單的「儲存到檔案」，桌機與不支援分享的瀏覽器下載。 */
export async function downloadSettings(): Promise<void> {
  const text = serializeFolderData(getState().data);
  const r = await saveFile(SETTINGS_FILE, text, "application/json", () =>
    downloadText(SETTINGS_FILE, text),
  );
  if (r !== "cancelled") set({ dirty: false });
}

const folderListeners = new Set<(store: FolderStore | null) => void>();

/** 資料夾換了（選新資料夾、重新授權、忘記資料夾）時通知；範本編輯器靠它重新讀檔再合併（#269）。 */
export function onFolderChange(fn: (store: FolderStore | null) => void): () => void {
  folderListeners.add(fn);
  return () => void folderListeners.delete(fn);
}

const notifyFolder = (store: FolderStore | null): void => folderListeners.forEach((fn) => fn(store));

/**
 * 開始使用一個資料夾：讀回資料夾裡的設定，與記憶體中的合併（#272）。
 * always：選新資料夾時記憶體的內容一律併進去並寫回；重新授權時只有記憶體有未保存的修改（dirty）才合併寫回，否則直接用檔案內容。
 */
async function adoptFolder(store: FolderStore, always: boolean): Promise<void> {
  set({ folder: { state: "ready", store } });
  unlockSettings();
  synced = null;
  resetCloudCheck();
  notifyFolder(store);
  const r = await queued(() => guardedRead(store, SETTINGS_FILE, settingsCodec));
  const { data, dirty } = getState();
  if (r.kind === "locked") {
    lockSettings();
    // 記憶體裡有東西才寫復原檔
    if (dirty || data.surveys.length || data.rosters.length || data.phrases) await persist(data);
    return;
  }
  if (!always && !dirty) {
    synced = { store, data: r.kind === "ok" ? r.value : emptyFolderData() };
    if (r.kind === "ok") set({ data: r.value });
    return;
  }
  // 資料夾裡已有設定：與目前記憶體中的合併，不覆蓋
  await persist(r.kind === "ok" ? mergeFolderData(r.value, data) : data);
}

export async function choosePickFolder(): Promise<void> {
  set({ folderDialog: false });
  try {
    const store = await pickFolder();
    if (!store) return;
    await adoptFolder(store, true);
  } catch {
    set({ toast: extra().store.folderUnusable });
  }
}

export async function reauthorize(): Promise<void> {
  const store = await reauthorizeFolder().catch(() => null);
  if (!store) return;
  try {
    await adoptFolder(store, false);
  } catch {
    set({ error: "settings" });
  }
}

export async function forgetThisFolder(): Promise<void> {
  await forgetFolder();
  unlockSettings();
  synced = null;
  resetCloudCheck();
  set({ folder: { state: "none" }, data: emptyFolderData() });
  notifyFolder(null);
}

/** 開啟設定檔（.sfh）：還原之前存的欄位對應與名單。 */
export async function importSettings(
  file: FileLike & { text(): Promise<string> },
): Promise<void> {
  try {
    const incoming = parseFolderData(await file.text());
    await persist(mergeFolderData(getState().data, incoming));
    const n = incoming.phrases?.length ?? 0;
    set({ toast: extra().store.configLoaded(incoming.surveys.length) + (n > 0 ? extra().store.phrasesMerged(n) : "") });
  } catch {
    set({ error: "settings" });
  }
}
