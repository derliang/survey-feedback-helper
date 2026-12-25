import type { Cell } from "../core/text";

/** Google 權限只用 drive.file（硬規則 4；check:google-scopes 會擋其他範圍）。 */
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

export interface GoogleConfig {
  clientId: string;
  apiKey: string;
  /** Google Cloud 專案編號，Picker 的 setAppId 用。 */
  appId: string;
}

/** Google API 回應失敗：status 是 HTTP 狀態，reason 是 Google 錯誤內的 reason／message。 */
export class GoogleApiError extends Error {
  constructor(
    public status: number,
    public reason = "",
  ) {
    super(`Google API ${status} ${reason}`.trim());
  }
}

/**
 * 登入：回傳存取權杖。使用者關掉視窗時 reject SignInCancelled；彈窗被瀏覽器擋下時 reject SignInPopupBlocked。
 * signIn 必須在使用者點擊的同步呼叫內開彈窗，所以登入腳本要先用 preload 載好（isReady 為 true 才可呼叫）。
 */
export interface GoogleAuth {
  /** 預先下載登入腳本（可重複呼叫）；失敗 reject，之後可再試。 */
  preload(): Promise<void>;
  /** 登入腳本是否已載好；沒載好時按鈕要停用。 */
  isReady(): boolean;
  signIn(opts?: { selectAccount?: boolean }): Promise<string>;
  revoke(token: string): Promise<void>;
}

export interface SheetInfo {
  title: string;
  /** 要讀的分頁：一般表格（GRID）且沒有隱藏。 */
  sheets: string[];
  /** 不讀的分頁：圖表分頁（OBJECT 等）與隱藏的分頁（#346）。 */
  skipped?: string[];
}

export interface SheetsApi {
  info(token: string, spreadsheetId: string): Promise<SheetInfo>;
  /** 讀一個工作表的全部儲存格（即時內容，不是匯出快照）。 */
  values(
    token: string,
    spreadsheetId: string,
    sheetTitle: string,
  ): Promise<Cell[][]>;
  /** 一次讀多個工作表（values:batchGet），依傳入順序回傳（#346）。 */
  batchValues?(
    token: string,
    spreadsheetId: string,
    sheetTitles: string[],
  ): Promise<Cell[][][]>;
}

export interface PickedFile {
  id: string;
  name: string;
}

export interface PickerApi {
  /** 開啟 Picker 選一份 Google 試算表；使用者取消回 null。 */
  pickSpreadsheet(token: string): Promise<PickedFile | null>;
}

/** 雲端硬碟裡的一份文字檔。 */
export interface DriveText {
  id: string;
  /** 最後更新時間（ISO）。 */
  modified: string;
  text: string;
}

export interface DriveApi {
  /** 讀同名檔案（找檔條件與 saveText 相同）；沒有這個檔回 null。 */
  readText(token: string, name: string): Promise<DriveText | null>;
  /**
   * 把文字檔存到使用者自己的雲端硬碟（drive.file：只看得到本程式建立的檔案）。
   * 同名檔案已存在就覆蓋內容，否則新建；回傳檔案 id。
   */
  saveText(token: string, name: string, text: string): Promise<string>;
}

export interface GoogleServices {
  auth: GoogleAuth;
  drive: DriveApi;
  sheets: SheetsApi;
  picker: PickerApi;
}
