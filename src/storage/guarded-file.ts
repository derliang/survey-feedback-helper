// 資料夾裡「老師一路累積的檔」（審稿進度、選課分組）的安全讀寫（#270、#287）。
// 審稿與選課原本各寫一份幾乎相同的流程，各自漏掉不同的防護；這裡收成一份：
// - 讀不到（權限、檔案損毀）回報 locked，呼叫端不得覆蓋原檔；
// - 鎖住期間的修改只寫復原檔；
// - 還沒從這個資料夾讀過（換了資料夾、讀檔還沒完成）時，先讀回資料夾裡的檔合併再寫，不直接蓋掉。
import type { FolderStore } from './types';

export interface GuardedCodec<T> {
  serialize(v: T): string;
  /** 解析失敗可以丟例外（讀取時視為讀不到）。 */
  parse(text: string): T;
  /** file 是資料夾裡的版本，mine 是記憶體中較新的修改；同一項以 mine 為準。 */
  merge(file: T, mine: T): T;
}

export type GuardedRead<T> = { kind: 'missing' } | { kind: 'ok'; value: T } | { kind: 'locked' };

/** 讀檔：沒有檔回 missing；讀取或解析失敗回 locked（不要在之後覆蓋這個檔）。 */
export async function guardedRead<T>(store: FolderStore, file: string, codec: Pick<GuardedCodec<T>, 'parse'>): Promise<GuardedRead<T>> {
  try {
    const text = await store.read(file);
    return text === null ? { kind: 'missing' } : { kind: 'ok', value: codec.parse(text) };
  } catch {
    return { kind: 'locked' };
  }
}

export interface GuardedWriteJob<T> {
  store: FolderStore;
  file: string;
  value: T;
  /** 原檔讀不到時的復原檔名；有值就只寫復原檔。 */
  recovery: string | null;
  /** 這個資料夾裡的檔已經讀進記憶體（已合併過）。false 時先讀回合併。 */
  known: boolean;
}

export type GuardedWriteResult<T> =
  | { kind: 'recovery' }
  /** fromFile：寫入前從資料夾讀回、已合併進去的版本（呼叫端也要併進記憶體）；沒讀或沒有檔為 null。 */
  | { kind: 'written'; fromFile: T | null };

/** 寫檔；失敗會丟出例外（呼叫端標成「尚未儲存」）。 */
export async function guardedWrite<T>(job: GuardedWriteJob<T>, codec: GuardedCodec<T>): Promise<GuardedWriteResult<T>> {
  if (job.recovery) {
    await job.store.write(job.recovery, codec.serialize(job.value));
    return { kind: 'recovery' };
  }
  let out = job.value;
  let fromFile: T | null = null;
  if (!job.known) {
    const old = await job.store.read(job.file);
    if (old !== null) {
      fromFile = codec.parse(old);
      out = codec.merge(fromFile, job.value);
    }
  }
  await job.store.write(job.file, codec.serialize(out));
  return { kind: 'written', fromFile };
}
