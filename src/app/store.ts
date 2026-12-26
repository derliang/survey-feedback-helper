import { useEffect, useReducer, useRef } from "preact/hooks";
import { type ScaleLabel, type Table, type Theme, recognizeConfig } from "../core";
import {
  type FolderData,
  type FolderStatus,
  type Prefs,
  type SavedSurvey,
  SETTINGS_FILE,
  applyFolderChanges,
  applyTheme,
  cloudHasMore,
  downloadText,
  saveFile,
  emptyFolderData,
  forgetFolder,
  isEmptyFolderData,
  loadPrefs,
  mergeFolderData,
  mergeFromCloud,
  parseFolderData,
  pickFolder,
  reauthorizeFolder,
  restoreFolder,
  savePrefs,
  serializeFolderData,
  upsertRoster,
  upsertSurvey,
} from "../storage";
import type { FolderStore, PhraseCategory, SurveyKind } from "../storage";
import { createDebouncedFile, flushAllDebounced } from "../storage/debounced-file";
import { guardedRead, guardedWrite, type GuardedCodec } from "../storage/guarded-file";
import { applyLang } from "../ui/locale";
import type { SaveFailure } from "../google/quota";
import { strings as S } from "../ui/strings";
import { cloudSession, readFromDrive, saveToDrive, setCloudToken } from "./cloud";
import {
  QUICK_TEMPLATES,
  TEMPLATE_ID_PREFIX,
  templateAsSurvey,
} from "./quick-templates";
import { enTemplates, loadEnTemplates } from "./en-templates";
import { type StatsCarry, restoreStats, toSavedStats } from "./stats-memory";
import { type StatsOpts, defaultStatsOpts } from "./stats-opts";
import {
  type Review,
  commentTextAt,
  emptyReview,
  mergeReview,
  setKeywords,
  stampReview,
  parseReview,
  reviewFileName,
  serializeReview,
} from "./review";
import {
  type ColumnInfo,
  type Scale,
  analyzeColumns,
  applySavedMapping,
  detectScale,
  detectScaleLabels,
  inferKind,
  toSavedLabels,
  toSavedMapping,
} from "./columns";
import {
  LoadError,
  type FileLike,
  type SheetCandidate,
  recommendedSheet,
  sheetsFromFile,
  surveyNameFromFile,
} from "./load";
import { type RosterRow, isMixedClasses, rosterFromRows } from "./roster-input";
import {
  type CourseState,
  courseFileName,
  emptyCourseState,
  mergeCourse,
  parseCourse,
  reconcileCourse,
  stampCourse,
  serializeCourse,
} from "./course-app";
import { extra } from "../ui/strings-extra";

export type Route =
  | "home"
  | "prepare"
  | "stats"
  | "output"
  | "settings"
  | "method"
  | "review"
  | "editor"
  | "guide"
  | "templates";
export type Sub = "type" | "mapping" | "roster" | "compare" | "check";

/** 一份正在處理的問卷。作答資料只在記憶體，關掉分頁就沒有（硬規則 6）。 */
export interface Session {
  fileName: string;
  sourceLabel: string;
  name: string;
  table: Table;
  cols: ColumnInfo[];
  kind: SurveyKind;
  kindReason: string;
  kindConfirmed: boolean;
  scale: Scale;
  /** 老師確認過（或手動選過）量表上下限；之後不再被自動判斷覆蓋。 */
  scaleConfirmed: boolean;
  /** 老師自訂的量表標籤；null 表示用預設（稿 11d）。 */
  scaleLabels?: ScaleLabel[] | null;
  /** 留言主題（老師設定的名稱＋關鍵詞，稿 5f）。 */
  themes?: Theme[];
  mappingConfirmed: boolean;
  /** 這個檔有 2 張以上有資料的工作表時：全部候選、略過的空表與目前用哪一張；只有一張時是 null。 */
  sheetPool: SheetPool | null;
  /** 之前存過、欄位標題相似的設定，等老師回答「是不是之前的」。 */
  recognition: { survey: SavedSurvey; similarity: number } | null;
  /** 老師按 Esc／點遮罩先關掉詢問面板（#333）：辨識結果還在，改在頁頭提示「套用」。 */
  recognitionDeferred?: boolean;
  surveyId: string;
  /** 之前讀到的筆數，null 表示第一次讀。 */
  previousRows: number | null;
  rosterRows: RosterRow[] | null;
  rosterMixed: boolean;
  rosterSkipped: boolean;
  rosterName: string;
  /** 名單對照：老師對每一列的決定。 */
  resolutions: Record<number, "accept" | "exclude">;
  /** 資料檢查：被排除的列、書名合併、已處理或忽略的類別。 */
  excluded: number[];
  titleMerges: Record<string, string>;
  checkHandled: string[];
  /** 選課分組志願：名額、規則、種子與分配結果。 */
  course: CourseState;
  /** 教學頁的示範資料：不寫進資料夾，也不進最近的問卷。 */
  demo: boolean;
}

/** 檔案裡有資料的工作表（2 張以上）。 */
export interface SheetPool {
  sheets: SheetCandidate[];
  skipped: string[];
  /** 目前使用第幾張。 */
  index: number;
}

/** 「選擇工作表」頁的狀態：開檔後先選（open），或在準備資料頁更換（change）。 */
export interface SheetPick {
  mode: "open" | "change";
  fileName: string;
  sourceLabel: string;
  pool: SheetPool;
  /** 目前點選的那張。 */
  selected: number;
}

/** 雲端那份不能直接蓋掉時的詢問（DESIGN 5.49）；有值＝備份暫停中，open＝詢問視窗開著。 */
export interface CloudGuard {
  open: boolean;
  fileId: string;
  /** 雲端檔最後更新時間（ISO）。 */
  modified: string;
  /** 雲端那份的內容；null 表示讀不出來。 */
  data: FolderData | null;
}

export interface AppState {
  ready: boolean;
  /** 選擇工作表頁；有值時取代目前的畫面。 */
  sheetPick: SheetPick | null;
  route: Route;
  sub: Sub | null;
  session: Session | null;
  folder: FolderStatus;
  data: FolderData;
  /** 沒有資料夾時，設定有更新但還沒下載。 */
  dirty: boolean;
  prefs: Prefs;
  folderDialog: boolean;
  confirmRestart: boolean;
  toast: string | null;
  /** 每出現一則 toast 加 1（#334）：同樣文字連續出現也會重新計時。由 set() 自動維護。 */
  toastSeq: number;
  /** 雲端備份失敗提示（不自動消失，可有動作鈕）。 */
  cloudAlert: SaveFailure | null;
  /** 雲端備份狀態（設定頁用）；權杖與時間都只在記憶體。 */
  cloud: { lastSaved: number | null; paused: SaveFailure | null };
  cloudGuard: CloudGuard | null;
  error: LoadError["reason"] | "settings" | null;
  /** 從「最近的問卷」卡片點進來，等選檔後優先比對這一份。 */
  pendingRecent: string | null;
  oldBrowser: boolean;
  /** 統計畫面上老師調整的選項與審稿；只屬於目前這份問卷。 */
  stats: StatsOpts;
  /** 統計選項是沿用上次存的（DESIGN 5.50）；沒有可沿用的是 null。 */
  statsCarry: StatsCarry | null;
  review: Review | null;
  /** 審稿進度存不進資料夾（沒有資料夾或寫入失敗）。 */
  reviewUnsaved: boolean;
  /** 統計畫面目前選的題目／職位／被評者。 */
  statSel: string | null;
  /** 選課分組結果存不進資料夾（沒有資料夾或寫入失敗）。 */
  courseUnsaved: boolean;
  /** 審稿進度檔讀取失敗：原檔鎖住不寫，修改改存復原檔，等老師按「重試讀取」（#270）。 */
  reviewLocked: boolean;
  /** 選課分組檔讀取失敗：同上。 */
  courseLocked: boolean;
  /** 設定檔讀取失敗：同上（#376）。 */
  settingsLocked: boolean;
  /** Service Worker 有新版本在等待。 */
  updateReady: boolean;
  /** 使用者已按「稍後再說」。 */
  updateDismissed: boolean;
  /** 程式第一次存進瀏覽器：頁頂顯示一次「已可離線使用」（不佔用提示浮層，避免蓋掉其他提示）。 */
  offlineReady: boolean;
}

const initial: AppState = {
  ready: false,
  sheetPick: null,
  route: "home",
  sub: null,
  session: null,
  folder: { state: "none" },
  data: emptyFolderData(),
  dirty: false,
  prefs: { theme: "auto", lang: "zh", dismissed: [], cloudBackup: false, batchMode: "zip", duplex: true },
  folderDialog: false,
  confirmRestart: false,
  toast: null,
  toastSeq: 0,
  cloudAlert: null,
  cloud: { lastSaved: null, paused: null },
  cloudGuard: null,
  error: null,
  pendingRecent: null,
  oldBrowser: false,
  stats: defaultStatsOpts(),
  statsCarry: null,
  review: null,
  reviewUnsaved: false,
  statSel: null,
  courseUnsaved: false,
  reviewLocked: false,
  courseLocked: false,
  settingsLocked: false,
  updateReady: false,
  updateDismissed: false,
  offlineReady: false,
};

let state: AppState = initial;
const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function set(
  patch: Partial<AppState> | ((s: AppState) => Partial<AppState>),
): void {
  const p = typeof patch === "function" ? patch(state) : patch;
  const seq = p.toast ? { toastSeq: state.toastSeq + 1 } : null;
  state = { ...state, ...p, ...seq };
  listeners.forEach((l) => l());
}

export function setSession(
  patch: Partial<Session> | ((s: Session) => Partial<Session>),
): void {
  set((s) =>
    s.session
      ? {
          session: {
            ...s.session,
            ...(typeof patch === "function" ? patch(s.session) : patch),
          },
        }
      : {},
  );
}

/**
 * 只訂閱狀態的一部分（#322）：選出的值沒變（預設 Object.is）就不重繪。
 * 例如統計頁的資料提示只看 session；打老師評語、toast 出現消失都不必讓它重繪。
 */
export function useAppSelector<T>(sel: (s: AppState) => T, eq: (a: T, b: T) => boolean = Object.is): T {
  const [, force] = useReducer((n: number) => n + 1, 0);
  const cur = sel(state);
  const last = useRef(cur);
  last.current = cur;
  const selRef = useRef(sel);
  selRef.current = sel;
  useEffect(() => {
    const on = () => {
      if (!eq(last.current, selRef.current(state))) force(undefined as never);
    };
    listeners.add(on);
    on(); // 繪製到訂閱之間狀態可能已經變了
    return () => void listeners.delete(on);
  }, []);
  return cur;
}

export function useApp(): AppState {
  const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(force as () => void);
    return () => void listeners.delete(force as () => void);
  }, []);
  return state;
}

/** 今天（本地時區）的 YYYY-MM-DD。不能用 toISOString：台北早上 8 點前會變成前一天（Issue #390）。 */
export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** 瀏覽器太舊的判斷：缺少我們用到的基本功能就提示（仍可繼續使用）。 */
export function isOldBrowser(): boolean {
  return !(
    typeof structuredClone === "function" &&
    typeof Array.prototype.at === "function" &&
    typeof Object.hasOwn === "function"
  );
}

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

async function saveLocal(data: FolderData): Promise<void> {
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

let announced = false;
const alerted = new Set<SaveFailure>();

/* 開始備份前的覆蓋保護（DESIGN.md 5.49）；都只在記憶體，重新整理就重新檢查 */

/** 哪一次登入已檢查過雲端那份；null 表示還沒檢查通過。 */
let checkedSession: number | null = null;
/** 老師選了「用這台的資料蓋掉」的雲端檔，本次開啟不再問。 */
let overwriteOk: string | null = null;
/** 自動觸發的詢問同一次開啟只彈一次。 */
let guardShown = false;
let checking: Promise<boolean> | null = null;

/** 本機的資料整份換掉時（忘記資料夾、改用另一個資料夾的內容），之前的檢查與同意都不算數。 */
function resetCloudCheck(): void {
  checkedSession = null;
  overwriteOk = null;
}

// 原檔讀不到時記憶體裡的設定不完整，不能拿去蓋掉雲端那份（#376）
const canBackup = (): boolean => getState().prefs.cloudBackup && !getState().settingsLocked;

/** 讀雲端那份與本機比對；可以上傳才回 true。讀取失敗、讀不出內容、雲端有本機沒有的資料都不上傳。 */
async function checkCloud(): Promise<boolean> {
  const session = cloudSession();
  const r = await readFromDrive();
  if (!canBackup()) return false;
  if (session !== cloudSession()) return true; // 讀的期間重新登入過：呼叫端會用新的登入再檢查一次
  if (r.status === "no-token") return false;
  if (r.status === "failed") {
    set({ cloudGuard: null }); // 改顯示失敗原因；下次連得上時再檢查
    noteCloudFailure(r.kind);
    return false;
  }
  if (r.file && r.file.id !== overwriteOk) {
    let cloud: FolderData | null = null;
    try {
      cloud = parseFolderData(r.file.text);
    } catch {
      /* 讀不出來：先不蓋掉，問老師 */
    }
    if (!cloud || cloudHasMore(getState().data, cloud)) {
      set((st) => ({
        cloudGuard: { open: !guardShown, fileId: r.file!.id, modified: r.file!.modified, data: cloud },
        cloud: { ...st.cloud, paused: null },
        cloudAlert: null,
      }));
      guardShown = true;
      return false;
    }
  }
  checkedSession = session;
  set({ cloudGuard: null });
  return true;
}

function noteCloudFailure(kind: SaveFailure): void {
  set((st) => ({ cloud: { ...st.cloud, paused: kind } }));
  if (!alerted.has(kind)) {
    alerted.add(kind);
    set({ cloudAlert: kind });
  }
}

/** 老師在覆蓋詢問選了什麼；later 含關閉視窗與 Esc：本次開啟不上傳，開關不變。 */
export async function answerCloudGuard(choice: "merge" | "overwrite" | "later"): Promise<void> {
  const g = getState().cloudGuard;
  if (!g) return;
  if (choice === "later") return set({ cloudGuard: { ...g, open: false } });
  if (choice === "overwrite") {
    overwriteOk = g.fileId;
    set({ cloudGuard: null });
    return backupToDrive();
  }
  if (!g.data) return;
  checkedSession = cloudSession();
  set({ cloudGuard: null });
  const seq = getState().toastSeq;
  await saveLocal(mergeFromCloud(getState().data, g.data));
  // 存進資料夾失敗時保留那則失敗提示，不用「已讀回」蓋掉
  const savedOk = getState().toastSeq === seq;
  await backupToDrive();
  if (savedOk) set({ toast: S.cloud.guardMerged(g.data.surveys.length, g.data.rosters.length) });
}

/* 從雲端硬碟讀回（DESIGN.md 5.51）：只在老師按按鈕時讀，確認後才合併 */

export type CloudLookup =
  | { status: "ok"; data: FolderData; modified: string }
  | { status: "none" }
  | { status: "bad" }
  | { status: "net" }
  | { status: "login" };

export async function findCloudBackup(): Promise<CloudLookup> {
  const r = await readFromDrive();
  if (r.status === "no-token") return { status: "login" };
  if (r.status === "failed") return { status: r.kind === "auth" ? "login" : "net" };
  if (!r.file) return { status: "none" };
  try {
    return { status: "ok", data: parseFolderData(r.file.text), modified: r.file.modified };
  } catch {
    return { status: "bad" };
  }
}

export async function restoreFromCloud(cloud: FolderData): Promise<void> {
  const seq = getState().toastSeq;
  await saveLocal(mergeFromCloud(getState().data, cloud));
  // 存進資料夾失敗時保留那則失敗提示，不用「已讀回」蓋掉
  const savedOk = getState().toastSeq === seq;
  const st = getState();
  const inFolder = st.folder.state === "ready" && !st.settingsLocked;
  await backupToDrive(true);
  if (savedOk) set({ toast: S.cloud.restore.done(cloud.surveys.length, cloud.rosters.length, inFolder) });
}

/**
 * 開關開著且這次已登入 Google 時，把設定檔也存一份到使用者的雲端硬碟（DESIGN.md 5.28）。
 * 每次登入後第一次上傳前先檢查雲端那份（5.49）；manual＝老師自己按的，暫停中也重新檢查並詢問。
 * 成功只在每次開啟的第一次跳提示；同種失敗每次開啟只跳一次，之後只更新設定頁狀態。
 */
export async function backupToDrive(manual = false): Promise<void> {
  if (!canBackup()) return;
  if (getState().cloudGuard && !manual) return;
  while (checkedSession !== cloudSession()) {
    checking ??= checkCloud().finally(() => {
      checking = null;
    });
    if (await checking) continue;
    const g = getState().cloudGuard;
    if (g && manual) set({ cloudGuard: { ...g, open: true } });
    return;
  }
  if (!canBackup()) return;
  const { data } = getState();
  // 新電腦還沒載入設定時，空的內容會蓋掉雲端那份（#381）
  if (isEmptyFolderData(data)) {
    set({ toast: extra().store.cloudEmpty });
    return;
  }
  const r = await saveToDrive(serializeFolderData(data));
  if (r.status === "no-token") return;
  if (r.status === "saved") {
    set({ cloud: { lastSaved: r.at, paused: null }, cloudAlert: null });
    if (!announced) {
      announced = true;
      set({ toast: S.cloud.savedFirst(SETTINGS_FILE) });
    }
    return;
  }
  noteCloudFailure(r.kind);
}

/** 設定頁的開關：關→開要先經確認卡才呼叫 true；開→關呼叫 false（雲端那份不刪）。 */
export function setCloudBackup(on: boolean, disconnect = false): void {
  updatePrefs({ cloudBackup: on });
  if (on) {
    alerted.clear();
    void backupToDrive(true);
  } else {
    set({ cloud: { lastSaved: null, paused: null }, cloudAlert: null, cloudGuard: null });
    if (disconnect) setCloudToken(null);
  }
}

/** 中斷 Google 連線（DESIGN 5.39 P10）：只清記憶體中的登入，開關與雲端檔不動，不需確認。 */
export function disconnectGoogle(): void {
  setCloudToken(null);
  set({ cloud: { lastSaved: null, paused: null }, cloudAlert: null, cloudGuard: null });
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

function newId(): string {
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** 開啟問卷檔。找得到相似的已存設定就先問老師「是不是之前的」。 */
export async function openSurveyFile(file: FileLike): Promise<void> {
  let loaded;
  try {
    [loaded] = await Promise.all([sheetsFromFile(file), loadEnTemplates()]);
  } catch (e) {
    set({ error: e instanceof LoadError ? e.reason : "unreadable" });
    return;
  }
  offerSheets(file.name, loaded.sheets, loaded.skipped, undefined);
}

/** Google 試算表直讀來的表格：與開 Excel 檔同一條路（辨識已存設定、進對應欄位）。多個分頁有資料時沿用「選擇工作表」頁。 */
export function openSurveyTable(
  table: Table,
  name: string,
  pool?: { sheets: SheetCandidate[]; skipped: string[] },
): void {
  const label = "Google 試算表";
  if (pool && pool.sheets.length >= 2) return offerSheets(name, pool.sheets, pool.skipped, label);
  startSession(table, name, { sourceLabel: label });
}

/** 只有一張有資料就直接開始；2 張以上先讓老師選（預選資料列最多的那張）。 */
function offerSheets(
  fileName: string,
  sheets: SheetCandidate[],
  skipped: string[],
  sourceLabel: string | undefined,
): void {
  const first = sheets[0];
  if (!first) return;
  if (sheets.length === 1) {
    startSession(first.table, fileName, sourceLabel ? { sourceLabel } : {});
    return;
  }
  const best = recommendedSheet(sheets);
  set({
    sheetPick: {
      mode: "open",
      fileName,
      sourceLabel: sourceLabel ?? "Excel 檔",
      pool: { sheets, skipped, index: best },
      selected: best,
    },
    error: null,
  });
}

export function pickSheet(index: number): void {
  set((s) => (s.sheetPick ? { sheetPick: { ...s.sheetPick, selected: index } } : {}));
}

export function cancelSheetPick(): void {
  set({ sheetPick: null });
}

/** 準備資料頁的「更換工作表」：回到選擇頁，預選目前這張。 */
export function requestSheetChange(): void {
  const s = getState().session;
  if (!s?.sheetPool) return;
  set({
    sheetPick: {
      mode: "change",
      fileName: s.fileName,
      sourceLabel: s.sourceLabel,
      pool: s.sheetPool,
      selected: s.sheetPool.index,
    },
  });
}

/** 「用這張工作表」／「更換」：開始（或重新開始）這份問卷的準備流程。 */
export function confirmSheet(): void {
  const pick = getState().sheetPick;
  if (!pick) return;
  const chosen = pick.pool.sheets[pick.selected];
  if (!chosen) return;
  const pool: SheetPool = { ...pick.pool, index: pick.selected };
  if (pick.mode === "change") {
    const old = getState().session;
    // 同一張就不動；換了才重新判斷欄位（學生名單、問卷名稱與編號保留）
    if (old && old.sheetPool?.index === pick.selected) return set({ sheetPick: null });
    startSession(chosen.table, pick.fileName, {
      sourceLabel: pick.sourceLabel,
      pool,
      keep: old ?? undefined,
    });
    return;
  }
  startSession(chosen.table, pick.fileName, { sourceLabel: pick.sourceLabel, pool });
}

/** 示範資料（教學頁 R-001）：不比對、不存進資料夾、不進「最近的問卷」，重新開始即清除。 */
export function openDemoTable(table: Table, rosterRows: RosterRow[]): void {
  startSession(table, "示範資料.xlsx", { demo: true, rosterRows });
}

function startSession(
  table: Table,
  fileName: string,
  opts: {
    demo?: boolean;
    rosterRows?: RosterRow[];
    sourceLabel?: string;
    pool?: SheetPool;
    /** 更換工作表時帶著走的舊工作階段：名稱、編號與學生名單保留，其餘重來。 */
    keep?: Session;
  },
): void {
  const file = { name: fileName };
  const { data, pendingRecent } = opts.demo
    ? { data: emptyFolderData(), pendingRecent: null }
    : getState();
  let hit = recognizeConfig(
    table.headers,
    data.surveys.map((s) => ({
      id: s.id,
      name: s.name,
      headers: s.headers,
      mapping: s.mapping,
    })),
  );
  if (!hit && pendingRecent) {
    const want = data.surveys.find((s) => s.id === pendingRecent);
    if (want)
      hit = recognizeConfig(
        table.headers,
        [
          {
            id: want.id,
            name: want.name,
            headers: want.headers,
            mapping: want.mapping,
          },
        ],
        0.5,
      );
  }
  let saved = hit
    ? data.surveys.find((s) => s.id === hit?.config.id)
    : undefined;
  if (!hit) {
    // 沒有之前存過的：看看是不是用快速範本的題目建的表單（標題相符就自動帶入）
    const tpls = [...QUICK_TEMPLATES.map(templateAsSurvey), ...enTemplates()];
    hit = recognizeConfig(
      table.headers,
      tpls.map((t) => ({
        id: t.id,
        name: t.name,
        headers: t.headers,
        mapping: t.mapping,
      })),
    );
    const tplHit = hit;
    saved = tplHit ? tpls.find((t) => t.id === tplHit.config.id) : undefined;
  }
  const keep = opts.keep;
  const cols = analyzeColumns(table);
  const { kind, reason } = inferKind(cols);
  const session: Session = {
    fileName: file.name,
    sourceLabel: opts.sourceLabel ?? (/\.(csv|tsv|txt)$/i.test(file.name) ? "CSV／TSV 檔" : "Excel 檔"),
    name: keep?.name ?? surveyNameFromFile(file.name),
    table,
    cols,
    kind,
    kindReason: reason,
    kindConfirmed: false,
    scale: detectScale(table, cols),
    scaleConfirmed: false,
    scaleLabels: detectScaleLabels(table, cols),
    themes: [],
    mappingConfirmed: false,
    sheetPool: opts.pool && opts.pool.sheets.length >= 2 ? opts.pool : null,
    recognition:
      saved && hit ? { survey: saved, similarity: hit.similarity } : null,
    surveyId: keep?.surveyId ?? newId(),
    previousRows: null,
    rosterRows: keep ? keep.rosterRows : (opts.rosterRows ?? null),
    rosterMixed: keep?.rosterMixed ?? false,
    rosterSkipped: keep?.rosterSkipped ?? false,
    rosterName: keep ? keep.rosterName : opts.demo ? "示範名單" : "",
    demo: opts.demo === true,
    resolutions: {},
    excluded: [],
    titleMerges: {},
    checkHandled: [],
    course: emptyCourseState(),
  };
  set({ ...sessionReset(), session, route: "prepare", sub: null });
}

/**
 * 換問卷（含更換工作表）或重新開始時歸零的欄位（#280）。先把排程中的審稿、選課寫入送出（#279）：
 * 寫入工作已帶著當下的內容與鎖定狀態，歸零之後才完成也不會寫錯檔。
 */
function sessionReset(): Partial<AppState> {
  void flushAllDebounced();
  courseLoadedFor = null;
  reviewLoaded = null;
  reviewIsNew = false;
  courseLoaded = null;
  reviewRecovery = null;
  courseRecovery = null;
  return {
    sheetPick: null,
    error: null,
    pendingRecent: null,
    stats: defaultStatsOpts(),
    statsCarry: null,
    review: null,
    reviewUnsaved: false,
    reviewLocked: false,
    statSel: null,
    courseUnsaved: false,
    courseLocked: false,
  };
}

/** 「是之前的問卷」：帶入已存的對應，跳過欄位對應精靈。 */
export function acceptRecognition(): void {
  const s = getState().session;
  if (!s?.recognition) return;
  // 剛改完就重開同一份：辨識時拿到的可能還是上一次寫入前的內容，以目前的設定為準
  const hit = s.recognition.survey;
  const saved = getState().data.surveys.find((x) => x.id === hit.id) ?? hit;
  const cols = applySavedMapping(s.table, saved.mapping, saved.labels);
  const roster = saved.rosterId
    ? getState().data.rosters.find((r) => r.id === saved.rosterId)
    : undefined;
  // 快速範本不是老師存過的問卷（#282）：只帶入對應、量表與題型；名稱保留檔名、不算「比上次多幾筆」，每份各用自己的編號
  const isTpl = saved.id.startsWith(TEMPLATE_ID_PREFIX);
  setSession({
    recognition: null,
    recognitionDeferred: false,
    surveyId: isTpl ? newId() : saved.id,
    name: isTpl ? s.name : saved.name,
    kind: saved.kind,
    kindConfirmed: true,
    kindReason: extra().store.kindReasonSaved,
    cols,
    scale: saved.scale,
    scaleConfirmed: true,
    scaleLabels: saved.scaleLabels ?? null,
    themes: saved.themes ?? [],
    mappingConfirmed: true,
    previousRows: isTpl ? null : saved.rowCount,
    rosterRows: roster
      ? roster.students.map((st) => ({
          class: st.class,
          seat: String(st.seat),
          name: st.name,
        }))
      : null,
    rosterMixed: roster ? isMixedClasses(roster.students) : false,
    rosterName: roster?.name ?? "",
  });
  if (saved.stats && !isTpl) {
    const { stats, carry } = restoreStats(saved.stats, s.table);
    set({ stats, statsCarry: carry });
  }
  void saveSurvey();
}

export function rejectRecognition(): void {
  setSession({ recognition: null, recognitionDeferred: false });
}

/** 先關掉「是不是之前的問卷」面板，不回答（#333）：之後還能在頁頭按「套用」。 */
export function deferRecognition(): void {
  setSession({ recognitionDeferred: true });
}

/** 把目前的對應與統計設定存進設定（資料夾或待下載）。不含作答資料（例外見 SavedStats）。 */
export async function saveSurvey(): Promise<void> {
  const { session, stats, statsCarry } = getState();
  if (session) await writeSurvey(session, stats, statsCarry);
}

async function writeSurvey(s: Session, stats: StatsOpts, carry: StatsCarry | null): Promise<void> {
  if (s.demo) return;
  const { data } = getState();
  // 老師還沒改過就原樣寫回：開錯檔案、有些設定套不上時，上次存的不會因此不見
  const savedStats = carry && !carry.touched ? carry.saved : toSavedStats(s.kind, s.table, s.excluded, stats, today());
  const survey: SavedSurvey = {
    id: s.surveyId,
    name: s.name,
    kind: s.kind,
    sourceLabel: s.sourceLabel,
    headers: s.table.headers,
    mapping: toSavedMapping(s.cols),
    labels: toSavedLabels(s.cols),
    scale: s.scale,
    ...(s.scaleLabels ? { scaleLabels: s.scaleLabels } : {}),
    ...(s.themes && s.themes.length > 0 ? { themes: s.themes } : {}),
    lastUsed: today(),
    rowCount: s.table.rows.length,
    rosterId: s.rosterRows ? `r-${s.surveyId}` : null,
    ...(savedStats ? { stats: savedStats } : {}),
  };
  let next = upsertSurvey(data, survey);
  if (s.rosterRows) {
    const { students } = rosterFromRows(s.rosterRows);
    next = upsertRoster(next, {
      id: `r-${s.surveyId}`,
      name: s.rosterName || `${s.name} 名單`,
      students,
    });
  }
  await persist(next);
}

export function requestRestart(): void {
  if (getState().session) set({ confirmRestart: true });
  else go("home");
}

export function restart(): void {
  set({ ...sessionReset(), confirmRestart: false, session: null, route: "home", sub: null });
}

/** 存常用評語庫（跟著設定檔：有資料夾就寫進去，沒有就等老師下載）。 */
export function savePhrases(phrases: PhraseCategory[]): Promise<void> {
  return persist({ ...getState().data, phrases });
}

export function go(route: Route, sub: Sub | null = null): void {
  set({ route, sub });
  window.scrollTo?.(0, 0);
}

/* ───────── 統計選項與審稿 ───────── */

const statsFile = createDebouncedFile();

/** 改統計選項，並稍後跟問卷設定一起存（連續調整時合併成一次）。示範資料只改記憶體。 */
export function setStats(patch: Partial<StatsOpts>): void {
  set((s) => ({ stats: { ...s.stats, ...patch }, statsCarry: s.statsCarry && { ...s.statsCarry, touched: true } }));
  scheduleStatsWrite();
}

function scheduleStatsWrite(): void {
  const { session, stats, statsCarry } = getState();
  if (!session || session.demo) return;
  statsFile.schedule(() => {
    // 還是同一份問卷就用最新狀態；已經換問卷的話，寫排程當下的內容
    const now = getState();
    return now.session?.surveyId === session.surveyId ? writeSurvey(now.session, now.stats, now.statsCarry) : writeSurvey(session, stats, statsCarry);
  });
}

/** 「改回預設值」：只改統計選項，不動欄位對應與名單。抽籤編號沒有預設值，換掉會讓已公布的抽籤結果變動，所以留著。 */
export function resetStats(): void {
  set((s) => ({ stats: { ...defaultStatsOpts(), seed: s.stats.seed }, statsCarry: null }));
  scheduleStatsWrite();
}

/** 沿用的票選設定重算票數核對過了（stats-check.ts）；不算老師改過，不觸發存檔。 */
export function settleStatsCarry(next: { stats: StatsOpts; carry: StatsCarry }): void {
  set({ stats: next.stats, statsCarry: next.carry });
}

/** 這份審稿是從哪個資料夾讀回來的（id → 資料夾）；寫檔時資料夾不同（或還沒讀完）就先讀回合併，不直接覆蓋（#269、#270）。 */
let reviewLoaded: { id: string; store: FolderStore } | null = null;
/** 原檔讀不到時，這次修改改存的復原檔名（#270）。 */
let reviewRecovery: { id: string; file: string } | null = null;
const reviewFile = createDebouncedFile();

/** 復原檔名的時間戳（本機時間，到秒）。 */
function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
export const recoveryFileName = (file: string, at = new Date()): string => file.replace(/\.(json|sfh)$/, `-復原-${stamp(at)}.$1`);

/**
 * 設定頁的「關鍵字提醒」（#273）：新建的審稿進度把它併進預設提醒詞。設定存在編輯器資料裡（延遲載入），
 * 由編輯器載入後提供；它晚於審稿建立時，只補進這次才新建、老師還沒動過的審稿。
 */
let settingsKeywords: (kind: string) => readonly string[] = () => [];
/** 目前的審稿是這次新建（資料夾裡沒有檔、老師還沒動過）。 */
let reviewIsNew = false;
function withSettingsKeywords(r: Review, kind: string): Review {
  const add = settingsKeywords(kind).filter((k) => !r.keywords.includes(k));
  return add.length ? setKeywords(r, [...r.keywords, ...add]) : r;
}
export function setSettingsKeywords(fn: (kind: string) => readonly string[]): void {
  settingsKeywords = fn;
  const { review, session } = getState();
  if (reviewIsNew && review && session && review.surveyId === session.surveyId) {
    const next = withSettingsKeywords(review, session.kind);
    if (next !== review) set({ review: next });
  }
}

/**
 * 進統計畫面時讀回這份問卷的審稿進度（資料夾沒有就從空白開始）。
 * 讀取失敗（不是「沒有檔」）時鎖住原檔：之後的修改改存復原檔，老師按「重試讀取」（force）成功才解鎖（#270）。
 * 示範資料不讀也不寫資料夾（#277）。
 */
export async function loadReview(opts: { force?: boolean } = {}): Promise<void> {
  const { session, folder, review } = getState();
  if (!session) return;
  if (!opts.force && review?.surveyId === session.surveyId) return;
  const id = session.surveyId;
  await reviewFile.flush(); // 先寫完排程中的修改再讀，避免讀到舊檔
  let loaded = emptyReview(id);
  let hadFile = false;
  let locked = false;
  let from: FolderStore | null = null;
  if (folder.state === "ready" && !session.demo) {
    const r = await guardedRead(folder.store, reviewFileName(id), reviewCodec(id));
    if (r.kind === "locked") locked = true;
    else {
      if (r.kind === "ok") {
        loaded = r.value;
        hadFile = true;
      }
      from = folder.store;
    }
  }
  // 讀檔期間換了問卷：這份結果不屬於目前的問卷（#281）
  if (getState().session?.surveyId !== id) return;
  if (!hadFile && !locked) loaded = withSettingsKeywords(loaded, session.kind);
  const cur = getState().review;
  const edited = cur?.surveyId === id && (getState().reviewUnsaved || reviewFile.pending());
  if (locked) {
    reviewRecovery = { id, file: recoveryFileName(reviewFileName(id)) };
    set({ review: cur?.surveyId === id ? cur : loaded, reviewLocked: true, toast: extra().store.reviewUnreadable });
    return;
  }
  if (from) reviewLoaded = { id, store: from };
  reviewRecovery = null;
  // 讀檔期間或鎖住期間老師已經改過：與檔案合併，記憶體中的修改為準
  const next = edited && cur ? mergeReview(loaded, cur) : loaded;
  reviewIsNew = !hadFile && !edited;
  // 剛讀進來、老師還沒動過審稿，沒有東西會遺失，所以不亮「尚未儲存」（Issue #90）；改了而存不進資料夾時 writeReview 才會亮。
  set({ review: next, reviewLocked: false, reviewUnsaved: edited ? getState().reviewUnsaved : false });
  if (edited) scheduleReviewWrite();
}

interface ReviewJob {
  review: Review;
  demo: boolean;
  recovery: string | null;
}

async function writeReview(job: ReviewJob): Promise<void> {
  if (job.demo) return;
  const id = job.review.surveyId;
  const isCurrent = () => getState().review?.surveyId === id;
  const folder = getState().folder;
  if (folder.state !== "ready") {
    if (isCurrent()) set({ reviewUnsaved: true });
    return;
  }
  const store = folder.store;
  try {
    // 原檔讀不到時只寫復原檔；讀的不是這個資料夾（或還沒讀完）時先讀回合併，不直接蓋掉
    const res = await guardedWrite(
      { store, file: reviewFileName(id), value: job.review, recovery: job.recovery, known: reviewLoaded?.id === id && reviewLoaded.store === store },
      reviewCodec(id),
    );
    if (res.kind === "recovery") {
      if (isCurrent()) set({ reviewUnsaved: true });
      noticeRecovery(job.recovery!);
      return;
    }
    reviewLoaded = { id, store };
    const file = res.fromFile;
    if (file && isCurrent()) set((st) => ({ review: st.review ? mergeReview(file, st.review) : mergeReview(file, job.review) }));
    if (isCurrent() && !reviewFile.queued()) set({ reviewUnsaved: false });
  } catch (e) {
    const why = await noteFolderWriteError(e);
    if (isCurrent()) set({ reviewUnsaved: true, toast: why ?? extra().store.reviewWriteFail });
    else if (why) set({ toast: why });
  }
}
const recoveryNoticed = new Set<string>();
/** 同一個復原檔只提示一次。 */
function noticeRecovery(file: string): void {
  if (recoveryNoticed.has(file)) return;
  recoveryNoticed.add(file);
  set({ toast: extra().store.recoverySaved(file) });
}
const reviewCodec = (id: string): GuardedCodec<Review> => ({ serialize: serializeReview, parse: (t) => parseReview(t, id), merge: mergeReview });
const courseCodec: GuardedCodec<CourseState> = { serialize: serializeCourse, parse: parseCourse, merge: mergeCourse };

function scheduleReviewWrite(): void {
  const { review, session, reviewLocked } = getState();
  if (!review || !session || session.demo) return;
  const job: ReviewJob = {
    review,
    demo: session.demo,
    recovery: reviewLocked && reviewRecovery?.id === review.surveyId ? reviewRecovery.file : null,
  };
  reviewFile.schedule(() => writeReview(job));
}

/** 改審稿並稍後存回資料夾（連續打字時合併成一次寫入）。示範資料只改記憶體（#277）。 */
export function updateReview(fn: (r: Review) => Review): void {
  const { review, session } = getState();
  if (!session) return;
  const base = review?.surveyId === session.surveyId ? review : withSettingsKeywords(emptyReview(session.surveyId), session.kind);
  reviewIsNew = false;
  // 審過的留言記下內容指紋，日後資料列異動時才認得出來（#271）
  set({ review: stampReview(fn(base), (k) => commentTextAt(session, k)) });
  scheduleReviewWrite();
}

export async function downloadReview(): Promise<void> {
  const { review } = getState();
  if (!review) return;
  const name = reviewFileName(review.surveyId);
  const text = serializeReview(review);
  const r = await saveFile(name, text, "application/json", () =>
    downloadText(name, text),
  );
  if (r !== "cancelled") set({ reviewUnsaved: false });
}

/* ───────── 選課分組志願 ───────── */

let courseLoadedFor: string | null = null;
/** 選課狀態是從哪個資料夾讀回來的；寫檔時不同就先讀回合併（#269 同類問題）。 */
let courseLoaded: { id: string; store: FolderStore } | null = null;
let courseRecovery: { id: string; file: string } | null = null;
const courseFile = createDebouncedFile();

/**
 * 進名額與分配畫面時讀回這份問卷的名額與結果（資料夾沒有就從空白開始）。
 * 讀取失敗時鎖住原檔，修改改存復原檔（#270）；讀檔期間換了問卷就丟掉結果（#281）。
 */
export async function loadCourse(opts: { force?: boolean } = {}): Promise<void> {
  const { session, folder } = getState();
  if (!session) return;
  if (!opts.force && courseLoadedFor === session.surveyId) return;
  const id = session.surveyId;
  courseLoadedFor = id;
  if (folder.state !== "ready" || session.demo) {
    set({ courseLocked: false });
    return;
  }
  await courseFile.flush();
  const r = await guardedRead(folder.store, courseFileName(id), courseCodec);
  const locked = r.kind === "locked";
  const file = r.kind === "ok" ? r.value : null;
  const s = getState().session;
  if (s?.surveyId !== id) return;
  if (locked) {
    courseRecovery = { id, file: recoveryFileName(courseFileName(id)) };
    set({ courseLocked: true, toast: extra().store.courseUnreadable });
    return;
  }
  courseLoaded = { id, store: folder.store };
  courseRecovery = null;
  const edited = (opts.force && getState().courseUnsaved) || courseFile.pending();
  if (file) setSession({ course: reconcileCourse(edited ? mergeCourse(file, s.course) : file, s) });
  set({ courseLocked: false });
  if (edited) scheduleCourseWrite();
}

interface CourseJob {
  id: string;
  course: CourseState;
  recovery: string | null;
}

async function writeCourse(job: CourseJob): Promise<void> {
  const isCurrent = () => getState().session?.surveyId === job.id;
  const folder = getState().folder;
  if (folder.state !== "ready") {
    if (isCurrent()) set({ courseUnsaved: true });
    return;
  }
  const store = folder.store;
  try {
    const res = await guardedWrite(
      { store, file: courseFileName(job.id), value: job.course, recovery: job.recovery, known: courseLoaded?.id === job.id && courseLoaded.store === store },
      courseCodec,
    );
    if (res.kind === "recovery") {
      if (isCurrent()) set({ courseUnsaved: true });
      noticeRecovery(job.recovery!);
      return;
    }
    courseLoaded = { id: job.id, store };
    const file = res.fromFile;
    if (file && isCurrent()) setSession((cur) => ({ course: mergeCourse(file, cur.course) }));
    if (isCurrent() && !courseFile.queued()) set({ courseUnsaved: false });
  } catch (e) {
    const why = await noteFolderWriteError(e);
    if (isCurrent()) set({ courseUnsaved: true, toast: why ?? extra().store.courseWriteFail });
    else if (why) set({ toast: why });
  }
}

function scheduleCourseWrite(): void {
  const { session, courseLocked } = getState();
  if (!session || session.demo) return;
  const job: CourseJob = {
    id: session.surveyId,
    course: session.course,
    recovery: courseLocked && courseRecovery?.id === session.surveyId ? courseRecovery.file : null,
  };
  courseFile.schedule(() => writeCourse(job));
}

/** 改名額、規則或結果，稍後存回資料夾（連續輸入時合併成一次寫入）。示範資料不寫入。 */
export function updateCourse(fn: (c: CourseState) => CourseState): void {
  const s = getState().session;
  if (!s) return;
  // 優先名單、納入名單記下每列的內容指紋，資料列異動時才認得出來（#271）
  setSession({ course: stampCourse(reconcileCourse(fn(s.course), s), s) });
  scheduleCourseWrite();
}
