// 雲端備份、覆蓋保護（DESIGN 5.49）與手動讀回（5.51）。
import { type FolderData, SETTINGS_FILE, cloudHasMore, isEmptyFolderData, mergeFromCloud, parseFolderData, serializeFolderData } from '../../storage';
import { strings as S } from '../../ui/strings';
import type { SaveFailure } from '../../google/quota';
import { cloudSession, readFromDrive, saveToDrive, setCloudToken } from '../cloud';
import { extra } from '../../ui/strings-extra';
import { getState, set } from './core';
import { saveLocal, updatePrefs } from './folder';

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
export function resetCloudCheck(): void {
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
