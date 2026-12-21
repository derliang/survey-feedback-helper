import { idbDelete, idbGet, idbSet } from './idb';
import type { FolderStatus, FolderStore } from './types';

// File System Access API 的最小型別（TypeScript 內建 DOM 型別未必涵蓋）
interface WritableLike {
  write(data: string): Promise<void>;
  close(): Promise<void>;
  abort?(reason?: unknown): Promise<void>;
}
interface FileHandleLike {
  getFile(): Promise<{ text(): Promise<string> }>;
  createWritable(): Promise<WritableLike>;
}
export interface DirHandleLike {
  name: string;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandleLike>;
  queryPermission?(d: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(d: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

const HANDLE_KEY = 'folder';

// 寫入資料夾是非同步的；寫入進行中（含排隊中）關分頁會丟這次更新，所以此時讓瀏覽器跳出離開確認。
let pendingWrites = 0;
let guardInstalled = false;

function onBeforeUnload(e: BeforeUnloadEvent): void {
  if (pendingWrites > 0) {
    e.preventDefault();
    e.returnValue = '';
  }
}

export function pendingFolderWrites(): number {
  return pendingWrites;
}

function installGuard(): void {
  if (!guardInstalled && typeof window !== 'undefined') {
    window.addEventListener('beforeunload', onBeforeUnload);
    guardInstalled = true;
  }
}

/** 寫一次檔；失敗時中止 writable，避免資料夾裡留下 .crswap 暫存檔（#342）。 */
async function writeOnce(dir: DirHandleLike, file: string, text: string): Promise<void> {
  const fh = await dir.getFileHandle(file, { create: true });
  const w = await fh.createWritable();
  try {
    await w.write(text);
    await w.close();
  } catch (e) {
    await w.abort?.().catch(() => undefined);
    throw e;
  }
}

interface Waiter {
  resolve: () => void;
  reject: (e: unknown) => void;
}
interface FileQueue {
  busy: boolean;
  /** 還沒開始寫的最新內容；排隊時只留最新一份，等前一筆寫完再寫（#343）。 */
  next: { text: string; waiters: Waiter[] } | null;
}

export function fsaSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

/**
 * 以資料夾代號建立儲存提供者；檔案不存在回傳 null。
 * 寫入以檔案為單位排隊：同一個檔案一次只寫一筆，排隊中的多筆只寫最新的內容，
 * 所以較慢的舊寫入不會在較新的寫入之後才完成、蓋掉新內容（#343）。
 * 每個 write() 的 Promise 在「它的內容或更新的內容」寫好時完成；那一筆寫入失敗時丟出錯誤。
 */
export function storeFromHandle(dir: DirHandleLike): FolderStore {
  const queues = new Map<string, FileQueue>();
  const pump = async (file: string, q: FileQueue) => {
    q.busy = true;
    while (q.next) {
      const job = q.next;
      q.next = null;
      try {
        await writeOnce(dir, file, job.text);
        for (const w of job.waiters) w.resolve();
      } catch (e) {
        for (const w of job.waiters) w.reject(e);
      } finally {
        pendingWrites--;
      }
    }
    q.busy = false;
  };
  return {
    kind: 'folder',
    name: dir.name,
    async read(file) {
      try {
        const fh = await dir.getFileHandle(file);
        return await (await fh.getFile()).text();
      } catch (e) {
        if (e instanceof DOMException && e.name === 'NotFoundError') return null;
        throw e;
      }
    },
    write(file, text) {
      installGuard();
      return new Promise<void>((resolve, reject) => {
        let q = queues.get(file);
        if (!q) queues.set(file, (q = { busy: false, next: null }));
        if (q.next) {
          q.next.text = text;
          q.next.waiters.push({ resolve, reject });
        } else {
          pendingWrites++;
          q.next = { text, waiters: [{ resolve, reject }] };
        }
        if (!q.busy) void pump(file, q);
      });
    },
    async permission() {
      return (await dir.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
    },
  };
}

/** 啟動時還原：不支援、沒選過、需重新授權、已就緒。 */
export async function restoreFolder(): Promise<FolderStatus> {
  if (!fsaSupported()) return { state: 'unsupported' };
  const dir = await idbGet<DirHandleLike>(HANDLE_KEY);
  if (!dir) return { state: 'none' };
  const perm = (await dir.queryPermission?.({ mode: 'readwrite' })) ?? 'prompt';
  if (perm === 'granted') return { state: 'ready', store: storeFromHandle(dir) };
  return { state: 'needsPermission', name: dir.name };
}

/** 跳出瀏覽器的選資料夾視窗；使用者取消回傳 null。 */
export async function pickFolder(): Promise<FolderStore | null> {
  const picker = (window as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandleLike> }).showDirectoryPicker;
  try {
    const dir = await picker.call(window, { id: 'sfh', mode: 'readwrite' });
    await idbSet(HANDLE_KEY, dir);
    return storeFromHandle(dir);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    throw e;
  }
}

/** 重新授權已記住的資料夾（需在使用者點擊中呼叫）。 */
export async function reauthorizeFolder(): Promise<FolderStore | null> {
  const dir = await idbGet<DirHandleLike>(HANDLE_KEY);
  if (!dir) return null;
  const perm = (await dir.requestPermission?.({ mode: 'readwrite' })) ?? 'denied';
  return perm === 'granted' ? storeFromHandle(dir) : null;
}

/** 忘記這個資料夾：只清瀏覽器裡的代號，不動資料夾內任何檔案。 */
export async function forgetFolder(): Promise<void> {
  await idbDelete(HANDLE_KEY);
}
