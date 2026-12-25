// 雲端自動備份的傳輸層：只負責「有權杖就把文字存到 Drive」。要不要存（開關偏好）、
// 提示怎麼跳（成功只一次、同種失敗只一次）由 store.backupToDrive 決定。
// 權杖只放在記憶體：重新整理頁面就沒了（硬規則 6：不寫進瀏覽器儲存）。
import { SETTINGS_FILE } from "../storage/folder-data";
import type { SaveFailure } from "../google/quota";
import type { DriveText } from "../google/types";

let token: string | null = null;
/** 還沒成功上傳的最新內容（失敗時保留，下次備份時補送）。 */
let latest: string | null = null;
/** 進行中的這一輪上傳；同一輪的呼叫者都拿到這一輪最後一次上傳的實際結果（#275）。 */
let round: Promise<CloudSaveResult> | null = null;

/** 每次登入或中斷就加 1：可能換了帳號，前一次的雲端檢查不能沿用（5.49）。 */
let session = 0;

export function setCloudToken(t: string | null): void {
  token = t;
  session++;
}

export function cloudSession(): number {
  return session;
}

export function hasCloudToken(): boolean {
  return token !== null;
}

export type CloudSaveResult =
  | { status: "no-token" }
  | { status: "saved"; at: number }
  | { status: "failed"; kind: SaveFailure };

/** 還有沒送出去（或上次失敗）的內容。 */
export function hasPendingBackup(): boolean {
  return latest !== null;
}

async function load() {
  const [{ createGoogleServices }, { classifySaveError }] = await Promise.all([import("../google"), import("../google/quota")]);
  return { svc: createGoogleServices(import.meta.env as Record<string, string | undefined>), classifySaveError };
}

export type CloudReadResult =
  | { status: "no-token" }
  | { status: "failed"; kind: SaveFailure }
  | { status: "ok"; file: DriveText | null };

/** 讀雲端那份設定檔（只在記憶體比對，不存進瀏覽器）；file 為 null 表示雲端還沒有這個檔。 */
export async function readFromDrive(): Promise<CloudReadResult> {
  const { svc, classifySaveError } = await load();
  const used = token;
  if (!svc || !used) return { status: "no-token" };
  try {
    return { status: "ok", file: await svc.drive.readText(used, SETTINGS_FILE) };
  } catch (err) {
    const kind = classifySaveError(err);
    if (kind === "auth" && token === used) token = null;
    return { status: "failed", kind };
  }
}

async function runRound(): Promise<CloudSaveResult> {
  const { svc, classifySaveError } = await load();
  if (!svc) return { status: "no-token" };
  while (latest !== null) {
    if (!token) return { status: "no-token" };
    const text = latest;
    latest = null;
    try {
      await svc.drive.saveText(token, SETTINGS_FILE, text);
    } catch (err) {
      // 失敗時保留最新一份（上傳期間又有更新就留那份），下次備份時再送
      latest ??= text;
      const kind = classifySaveError(err);
      if (kind === "auth") token = null;
      return { status: "failed", kind };
    }
  }
  return { status: "saved", at: Date.now() };
}

/**
 * 同時間只送一個請求；上傳中又有更新就在同一輪補送最新一份。
 * 同一輪的呼叫者都等到這一輪真正結束才拿到結果：最新內容上傳成功才回 saved，前一份失敗就一起回 failed（#275）。
 */
export function saveToDrive(text: string): Promise<CloudSaveResult> {
  if (!token) return Promise.resolve({ status: "no-token" });
  latest = text;
  round ??= runRound().finally(() => {
    round = null;
  });
  return round;
}
