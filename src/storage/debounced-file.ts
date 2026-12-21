// 延遲寫檔（#279、#287）：連續修改合併成一次寫入；排程中與寫入中都算「還沒存好」，
// 讓離開確認、換版判斷與「重新開始」都看得到。審稿、選課與範本編輯器共用這一份邏輯。

export interface DebouncedFile {
  /** 排程（或重新排程）一次寫入；job 是最新的寫法（已帶著當下的內容），舊排程直接被取代。 */
  schedule(job: () => Promise<void>): void;
  /** 立刻執行排程中的寫入，並等目前進行中的寫入結束。 */
  flush(): Promise<void>;
  /** 取消還沒執行的排程（不影響已在寫的）。 */
  cancel(): void;
  /** 有排程中或寫入中的工作。 */
  pending(): boolean;
  /** 有還沒開始寫的排程（寫入工作完成時用來判斷「之後還有新修改」）。 */
  queued(): boolean;
}

const all = new Set<DebouncedFile>();
let guardInstalled = false;

function installGuard(): void {
  if (guardInstalled || typeof window === 'undefined') return;
  guardInstalled = true;
  window.addEventListener('beforeunload', (e) => {
    if (pendingDebouncedWrites() > 0) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  // 關分頁或切到背景前把排程中的寫入送出去（不一定來得及，但能補上大部分情況）
  window.addEventListener('pagehide', () => void flushAllDebounced());
  if (typeof document !== 'undefined')
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flushAllDebounced();
    });
}

export function createDebouncedFile(delay = 500): DebouncedFile {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let job: (() => Promise<void>) | null = null;
  let running: Promise<void> | null = null;

  async function fire(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    // 同一個檔一次只寫一份：前一份還在寫就等它，再寫最新的
    while (running) await running.catch(() => undefined);
    const j = job;
    if (!j) return;
    job = null;
    const p = j();
    running = p;
    try {
      await p;
    } finally {
      running = null;
    }
  }

  const f: DebouncedFile = {
    schedule(next) {
      installGuard();
      job = next;
      clearTimeout(timer);
      timer = setTimeout(() => void fire().catch(() => undefined), delay);
    },
    async flush() {
      await fire();
      while (running) await running.catch(() => undefined);
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
      job = null;
    },
    pending: () => job !== null || running !== null,
    queued: () => job !== null,
  };
  all.add(f);
  return f;
}

/** 排程中或寫入中的延遲寫檔數（離開確認與換版判斷用）。 */
export function pendingDebouncedWrites(): number {
  let n = 0;
  for (const f of all) if (f.pending()) n++;
  return n;
}

/** 把全部排程中的寫入立刻送出並等它們結束。 */
export async function flushAllDebounced(): Promise<void> {
  await Promise.all([...all].map((f) => f.flush().catch(() => undefined)));
}
