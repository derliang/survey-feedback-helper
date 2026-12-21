// 瀏覽器只存「資料夾存取代號」；用 IndexedDB 因為 FileSystemHandle 不能放進 localStorage。
const DB = 'sfh-handles';
const STORE = 'kv';

// 連線只開一次並重複使用（#343：原本每次 get／set／delete 都開新連線又從不關閉）。
// 連線被關閉、被其他分頁要求升版或開啟失敗時清掉，下次重開。
let conn: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (conn) return conn;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      const drop = () => {
        if (conn === p) conn = null;
      };
      db.onclose = drop;
      db.onversionchange = () => {
        drop();
        db.close();
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  conn = p;
  p.catch(() => {
    if (conn === p) conn = null;
  });
  return p;
}

/** 測試用：關閉並忘記目前的連線。 */
export async function closeIdb(): Promise<void> {
  const p = conn;
  conn = null;
  if (p) (await p.catch(() => null))?.close();
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined;
  }
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbDelete(key: string): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* 瀏覽器不讓用就當作沒有 */
  }
}
