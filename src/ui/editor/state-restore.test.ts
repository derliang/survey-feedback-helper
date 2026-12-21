// #323：範本還沒讀完時還原整包備份，還原的內容不能被隨後讀完的舊資料蓋掉；同時呼叫 load 只讀一次。
import { describe, expect, it, vi } from 'vitest';
import { set } from '../../app/store';
import { emptyEditorData, serializeEditorData } from '../../editor/project';
import { applyEditorData, es, load } from './state';

describe('#323 整包還原與範本讀取的先後', () => {
  it('讀取期間還原的資料保留；load 重複呼叫只讀一次', async () => {
    vi.useFakeTimers();
    const onDisk = { ...emptyEditorData(), images: { old: 'data:,舊' } };
    let release: (t: string) => void = () => {};
    const read = vi.fn(() => new Promise<string | null>((r) => (release = r)));
    const write = vi.fn(async () => {});
    set({ folder: { state: 'ready', store: { kind: 'folder', name: '測試', read, write } } });
    const p1 = load();
    const p2 = load();
    expect(es().loaded).toBe(false);
    const restored = { ...emptyEditorData(), images: { mine: 'data:,還原' } };
    applyEditorData(restored); // 讀取完成前按了還原
    release(serializeEditorData(onDisk));
    await Promise.all([p1, p2]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(es().loaded).toBe(true);
    expect(es().data.images).toEqual({ mine: 'data:,還原' });
    vi.useRealTimers();
  });
});
