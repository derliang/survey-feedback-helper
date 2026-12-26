// 全域狀態本體：型別、state、訂閱、換頁。其他 store 模組都建在這之上。
import type { ColumnInfo, Scale } from '../columns';
import type { CourseState } from '../course-app';
import { type FolderData, type FolderStatus, type Prefs, type SavedSurvey, type SurveyKind, emptyFolderData } from '../../storage';
import { LoadError, type SheetCandidate } from '../load';
import type { Review } from '../review';
import type { RosterRow } from '../roster-input';
import type { SaveFailure } from '../../google/quota';
import type { ScaleLabel, Table, Theme } from '../../core';
import type { StatsCarry } from '../stats-memory';
import { type StatsOpts, defaultStatsOpts } from '../stats-opts';
import { extra } from '../../ui/strings-extra';
import { useEffect, useReducer, useRef } from 'preact/hooks';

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

export function go(route: Route, sub: Sub | null = null): void {
  set({ route, sub });
  window.scrollTo?.(0, 0);
}

/** 復原檔名的時間戳（本機時間，到秒）。 */
function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export const recoveryFileName = (file: string, at = new Date()): string => file.replace(/\.(json|sfh)$/, `-復原-${stamp(at)}.$1`);

const recoveryNoticed = new Set<string>();

/** 同一個復原檔只提示一次。 */
export function noticeRecovery(file: string): void {
  if (recoveryNoticed.has(file)) return;
  recoveryNoticed.add(file);
  set({ toast: extra().store.recoverySaved(file) });
}
