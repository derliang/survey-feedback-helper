import { describe, expect, it } from 'vitest';
import { getState, persist, set } from './store';
import type { FolderStore } from '../storage';
import { emptyFolderData } from '../storage/folder-data';

function failingStore(err: DOMException, perm: 'granted' | 'prompt' | 'denied' = 'prompt'): FolderStore {
  return {
    kind: 'folder',
    name: '問卷資料夾',
    read: async () => null,
    write: async () => Promise.reject(err),
    permission: async () => perm,
  };
}

describe('使用中途資料夾權限被收回或資料夾不見（#342）', () => {
  it('權限被收回：狀態改成需要重新授權，保留尚未儲存', async () => {
    set({ folder: { state: 'ready', store: failingStore(new DOMException('x', 'NotAllowedError')) }, dirty: false });
    await persist(emptyFolderData());
    expect(getState().folder).toEqual({ state: 'needsPermission', name: '問卷資料夾' });
    expect(getState().dirty).toBe(true);
  });

  it('資料夾被搬走或刪除：狀態改成沒有資料夾，並說明要重新選擇', async () => {
    set({ folder: { state: 'ready', store: failingStore(new DOMException('x', 'NotFoundError')) }, dirty: false, toast: null });
    await persist(emptyFolderData());
    expect(getState().folder.state).toBe('none');
    expect(getState().dirty).toBe(true);
    expect(String(getState().toast)).toContain('重新選擇');
  });

  it('權限其實還在（其他原因失敗）：維持已連線，顯示一般的寫入失敗', async () => {
    set({ folder: { state: 'ready', store: failingStore(new DOMException('x', 'NotAllowedError'), 'granted') }, dirty: false });
    await persist(emptyFolderData());
    expect(getState().folder.state).toBe('ready');
    expect(getState().dirty).toBe(true);
  });
});
