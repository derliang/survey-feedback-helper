import type { SavedMapping, Student } from '../core';
import type { VoteIssueKind } from '../core/vote';
import type { VoteRules } from '../core/vote-rules';

export type SurveyKind = 'vote' | 'opinion' | 'feedback' | 'course';

/** 票選一題的候選人（DESIGN 5.48）：全班名單／老師自己列的清單／不是人名（照原本作答計票）。 */
export type CandidateMode = 'roster' | 'list' | 'text';
export interface CandidateChoice {
  mode: CandidateMode;
  /** mode 是 'list' 時的候選人；改成別的模式也留著，切回來不用重打。 */
  list?: string[];
}

/** 一題的統計設定；用標題（nth：第幾個同名標題）對回欄位，換欄順序也對得上。 */
export interface SavedStatsCol {
  header: string;
  nth: number;
  reversed?: boolean;
  multi?: boolean;
  seats?: number;
  /** 同票時老師指定的當選人。 */
  tie?: string[];
  candidates?: CandidateChoice;
}

/**
 * 隨問卷存的統計設定（DESIGN 5.50）；只寫和預設不同的項目，票選一定有抽籤編號。
 * 不含作答內容，例外是老師列的候選人清單與指定的當選人（使用者 2026-12-26 裁示「記住清單」）。
 */
export interface SavedStats {
  /** 存的日期（YYYY-MM-DD）。 */
  savedAt: string;
  trim?: number;
  seed?: string;
  voteRules?: VoteRules;
  /** 計入統計的資料指紋：和上次一樣就全部照舊，不必重新核對。 */
  data?: string;
  /** 確認過的防弊類別 → 確認時那些票的內容指紋。 */
  guard?: Partial<Record<VoteIssueKind, string[]>>;
  /** 逐張決定：票的內容指紋（nth：第幾張內容相同的票）。 */
  ballots?: { fp: string; nth: number; include: boolean }[];
  cols?: SavedStatsCol[];
}

/** 存進資料夾的一份問卷設定（欄位標題、對應與統計設定，不含作答內容；例外見 SavedStats）。 */
export interface SavedSurvey {
  id: string;
  name: string;
  kind: SurveyKind;
  sourceLabel: string;
  headers: string[];
  mapping: SavedMapping;
  /** 老師改過的欄位顯示名稱：原標題 → 顯示名稱。 */
  labels: Record<string, string>;
  scale: { min: number; max: number };
  /** 老師自訂的量表標籤（分數→文字，稿 11d）；沒有就用預設。 */
  scaleLabels?: { value: number; label: string }[];
  /** 留言主題（名稱＋關鍵詞，稿 5f）。 */
  themes?: { name: string; keywords: string[] }[];
  /** 上次開啟的日期（ISO，只到日）。 */
  lastUsed: string;
  /** 上次讀到的回覆筆數，用來標「比上次多 N 筆」。 */
  rowCount: number;
  rosterId: string | null;
  stats?: SavedStats;
}

export interface SavedRoster {
  id: string;
  name: string;
  students: Student[];
}

/** 設定檔（.sfh）的內容：設定與名單，不含任何問卷作答資料。 */
export interface FolderData {
  version: 1;
  surveys: SavedSurvey[];
  rosters: SavedRoster[];
  /** 常用評語（老師自訂過才有；沒有就用內建六類）。 */
  phrases?: PhraseCategory[];
}

/** 常用評語：短標題（籌碼顯示用）與整句；整句可含 {姓名}。 */
export interface Phrase {
  title: string;
  text: string;
}
export interface PhraseCategory {
  id: string;
  name: string;
  phrases: Phrase[];
}

/** 儲存提供者：實體資料夾（自動存取）。下載與上傳退回見 download.ts。 */
export interface FolderStore {
  kind: 'folder';
  name: string;
  read(file: string): Promise<string | null>;
  write(file: string, text: string): Promise<void>;
  /** 目前的讀寫權限（寫入失敗時用來判斷是不是權限被收回，#342）。 */
  permission?(): Promise<'granted' | 'denied' | 'prompt'>;
}

export type FolderStatus =
  | { state: 'unsupported' }
  | { state: 'none' }
  | { state: 'needsPermission'; name: string }
  | { state: 'ready'; store: FolderStore };
