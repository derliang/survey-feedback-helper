// 範本編輯器的資料夾存檔：先開編輯器（或輸出頁）、之後才選或重新授權資料夾，不能把資料夾裡的範本檔蓋掉（#269）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinTemplates } from '../../editor/builtin';
import { ensureEditable } from '../../editor/library';
import { EDITOR_FILE, emptyEditorData, parseEditorData, serializeEditorData } from '../../editor/project';
import { reauthorize, set } from '../../app/store';
import { memStore } from '../../app/test-support';
import * as fsa from '../../storage/fsa';
import { es, load, setOutputTemplate, chooseTemplate } from './state';

const mine = ensureEditable(builtinTemplates()[0]!, []);
const folderFile = () => {
  const d = emptyEditorData();
  d.templates.push(mine);
  return serializeEditorData(d);
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('編輯器資料不覆蓋資料夾裡的範本檔（#269）', () => {
  it('needsPermission 時載入，重新授權後選範本：資料夾原有的我的範本仍在', async () => {
    const store = memStore({ [EDITOR_FILE]: folderFile() });
    set({ folder: { state: 'needsPermission', name: 'A' } });
    await load();
    expect(es().data.templates).toEqual([]);
    vi.spyOn(fsa, 'reauthorizeFolder').mockResolvedValue(store);
    await reauthorize();
    await vi.advanceTimersByTimeAsync(0);
    setOutputTemplate('builtin-personal');
    await vi.advanceTimersByTimeAsync(600);
    const back = parseEditorData(store.files[EDITOR_FILE]!).data;
    expect(back.templates.map((t) => t.id)).toEqual([mine.id]);
    expect(back.settings.global.templateId).toBe('builtin-personal');
    expect(es().data.templates.map((t) => t.id)).toEqual([mine.id]);
  });
  it('資料夾換成另一個（沒有通知到）時，寫檔前也先讀回合併', async () => {
    const other = memStore({ [EDITOR_FILE]: folderFile() }, 'B');
    set({ folder: { state: 'ready', store: other } });
    chooseTemplate('builtin-x');
    await vi.advanceTimersByTimeAsync(600);
    const back = parseEditorData(other.files[EDITOR_FILE]!).data;
    expect(back.templates.map((t) => t.id)).toContain(mine.id);
  });
  it('資料夾裡的檔讀不到時不寫', async () => {
    const bad = memStore({ [EDITOR_FILE]: folderFile() }, 'C');
    bad.failRead.add(EDITOR_FILE);
    set({ folder: { state: 'ready', store: bad } });
    chooseTemplate('builtin-y');
    await vi.advanceTimersByTimeAsync(600);
    expect(bad.writes).toEqual([]);
    expect(es().unsaved).toBe(true);
  });
});
