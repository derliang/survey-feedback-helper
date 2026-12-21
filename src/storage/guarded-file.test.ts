import { describe, expect, it } from 'vitest';
import { guardedRead, guardedWrite, type GuardedCodec } from './guarded-file';
import type { FolderStore } from './types';

function mem(files: Record<string, string>, failRead = false): FolderStore & { files: Record<string, string> } {
  return {
    kind: 'folder',
    name: 'm',
    files,
    read: async (f) => {
      if (failRead) throw new DOMException('no', 'NotAllowedError');
      return files[f] ?? null;
    },
    write: async (f, t) => {
      files[f] = t;
    },
  };
}
/** 以逗號分隔的字串集合，合併取聯集。 */
const codec: GuardedCodec<string[]> = {
  serialize: (v) => v.join(','),
  parse: (t) => {
    if (t === 'bad') throw new Error('bad');
    return t === '' ? [] : t.split(',');
  },
  merge: (a, b) => [...new Set([...a, ...b])],
};

describe('guardedRead', () => {
  it('沒有檔、有檔、讀不到、壞檔', async () => {
    expect(await guardedRead(mem({}), 'a', codec)).toEqual({ kind: 'missing' });
    expect(await guardedRead(mem({ a: 'x,y' }), 'a', codec)).toEqual({ kind: 'ok', value: ['x', 'y'] });
    expect(await guardedRead(mem({ a: 'x' }, true), 'a', codec)).toEqual({ kind: 'locked' });
    expect(await guardedRead(mem({ a: 'bad' }), 'a', codec)).toEqual({ kind: 'locked' });
  });
});

describe('guardedWrite', () => {
  it('鎖住時只寫復原檔，原檔不動', async () => {
    const s = mem({ a: '老師的資料' });
    expect(await guardedWrite({ store: s, file: 'a', value: ['新'], recovery: 'a-復原', known: true }, codec)).toEqual({ kind: 'recovery' });
    expect(s.files).toEqual({ a: '老師的資料', 'a-復原': '新' });
  });
  it('還沒讀過這個資料夾：先讀回合併再寫', async () => {
    const s = mem({ a: 'x,y' });
    expect(await guardedWrite({ store: s, file: 'a', value: ['z'], recovery: null, known: false }, codec)).toEqual({ kind: 'written', fromFile: ['x', 'y'] });
    expect(s.files.a).toBe('x,y,z');
  });
  it('已讀過：直接寫；讀回的檔壞了就丟例外、不寫', async () => {
    const s = mem({ a: 'x' });
    await guardedWrite({ store: s, file: 'a', value: ['z'], recovery: null, known: true }, codec);
    expect(s.files.a).toBe('z');
    const bad = mem({ a: 'bad' });
    await expect(guardedWrite({ store: bad, file: 'a', value: ['z'], recovery: null, known: false }, codec)).rejects.toThrow();
    expect(bad.files.a).toBe('bad');
  });
});
