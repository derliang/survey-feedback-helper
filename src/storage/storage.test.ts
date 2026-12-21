import { describe, expect, it, vi } from 'vitest';
import { type DirHandleLike, pendingFolderWrites, storeFromHandle } from './fsa';

/** 記憶體內的假資料夾：getFileHandle 找不到檔案時丟 NotFoundError，與瀏覽器一致。 */
function fakeDir(): DirHandleLike {
  const files = new Map<string, string>();
  return {
    name: '問卷小幫手',
    async getFileHandle(name, opts) {
      if (!files.has(name)) {
        if (!opts?.create) throw new DOMException('missing', 'NotFoundError');
        files.set(name, '');
      }
      return {
        async getFile() {
          return { text: async () => files.get(name) ?? '' };
        },
        async createWritable() {
          let buf = '';
          return {
            write: async (d: string) => void (buf += d),
            close: async () => void files.set(name, buf),
          };
        },
      };
    },
  };
}

describe('資料夾儲存提供者', () => {
  it('檔案不存在回傳 null，寫入後讀得回來', async () => {
    const store = storeFromHandle(fakeDir());
    expect(store.name).toBe('問卷小幫手');
    expect(await store.read('a.sfh')).toBeNull();
    await store.write('a.sfh', '{"x":1}');
    expect(await store.read('a.sfh')).toBe('{"x":1}');
    await store.write('a.sfh', '{"x":2}');
    expect(await store.read('a.sfh')).toBe('{"x":2}');
  });
  it('其他錯誤照常丟出', async () => {
    const dir = fakeDir();
    dir.getFileHandle = async () => {
      throw new DOMException('no', 'NotAllowedError');
    };
    await expect(storeFromHandle(dir).read('a')).rejects.toThrow();
  });
  it('寫入進行中才擋離開頁面（beforeunload），寫完即放行', async () => {
    const handlers: Array<(e: unknown) => void> = [];
    vi.stubGlobal('window', { addEventListener: (_t: string, h: (e: unknown) => void) => handlers.push(h) });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const dir = fakeDir();
    const inner = dir.getFileHandle.bind(dir);
    dir.getFileHandle = async (n, o) => {
      await gate;
      return inner(n, o);
    };
    const job = storeFromHandle(dir).write('a.sfh', 'x');
    expect(pendingFolderWrites()).toBe(1);
    const busy = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    handlers[0]?.(busy);
    expect(busy.preventDefault).toHaveBeenCalled();
    release();
    await job;
    expect(pendingFolderWrites()).toBe(0);
    const idle = { preventDefault: vi.fn(), returnValue: undefined as unknown };
    handlers[0]?.(idle);
    expect(idle.preventDefault).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('資料夾寫入排隊與失敗處理（#343、#342）', () => {
  it('同一個檔案連續寫入：較慢的舊寫入不會蓋掉較新的內容', async () => {
    const files = new Map<string, string>();
    let first = true;
    const dir: DirHandleLike = {
      name: 'd',
      async getFileHandle(name) {
        return {
          async getFile() {
            return { text: async () => files.get(name) ?? '' };
          },
          async createWritable() {
            let buf = '';
            const slow = first;
            first = false;
            return {
              write: async (d: string) => void (buf += d),
              // 第一筆（舊內容）晚 25 ms 才 close
              close: async () => {
                if (slow) await new Promise((r) => setTimeout(r, 25));
                files.set(name, buf);
              },
            };
          },
        };
      },
    };
    const store = storeFromHandle(dir);
    const a = store.write('a.sfh', 'old');
    const b = store.write('a.sfh', 'mid');
    const c = store.write('a.sfh', 'new');
    await Promise.all([a, b, c]);
    expect(files.get('a.sfh')).toBe('new');
    expect(pendingFolderWrites()).toBe(0);
  });

  it('連續寫入會合併：進行中的寫入之後只再寫最新的一次', async () => {
    const writes: string[] = [];
    const dir: DirHandleLike = {
      name: 'd',
      async getFileHandle() {
        return {
          async getFile() {
            return { text: async () => '' };
          },
          async createWritable() {
            let buf = '';
            return { write: async (d: string) => void (buf += d), close: async () => void writes.push(buf) };
          },
        };
      },
    };
    const store = storeFromHandle(dir);
    await Promise.all(['1', '2', '3', '4'].map((t) => store.write('x', t)));
    expect(writes).toEqual(['1', '4']);
  });

  it('寫入失敗時中止暫存檔（abort）並把錯誤丟給呼叫端', async () => {
    const abort = vi.fn(async () => {});
    const dir: DirHandleLike = {
      name: 'd',
      async getFileHandle() {
        return {
          async getFile() {
            return { text: async () => '' };
          },
          async createWritable() {
            return {
              write: async () => {
                throw new DOMException('x', 'NotAllowedError');
              },
              close: async () => {},
              abort,
            };
          },
        };
      },
    };
    await expect(storeFromHandle(dir).write('a', 'b')).rejects.toThrow();
    expect(abort).toHaveBeenCalledOnce();
    expect(pendingFolderWrites()).toBe(0);
  });

  it('permission() 回報目前的資料夾權限', async () => {
    const dir: DirHandleLike = { name: 'd', getFileHandle: async () => Promise.reject(new Error()), queryPermission: async () => 'prompt' };
    expect(await storeFromHandle(dir).permission?.()).toBe('prompt');
  });
});
