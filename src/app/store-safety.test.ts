// 資料夾檔案的安全：讀不到時不覆蓋、示範資料不寫、延遲寫入不遺失、非同步讀取不串到別份問卷（#270、#277、#279、#280、#281）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { courseFileName, parseCourse, serializeCourse, emptyCourseState } from './course-app';
import { parseReview, reviewFileName, setComment, setTeacher, emptyReview, serializeReview } from './review';
import { getState, loadCourse, loadReview, persist, reauthorize, restart, set, setSettingsKeywords, updateCourse, updateReview } from './store';
import { SETTINGS_FILE, emptyFolderData, mergePhrases, parseFolderData, serializeFolderData } from '../storage/folder-data';
import * as fsa from '../storage/fsa';
import { memStore, testSession } from './test-support';
import { pendingDebouncedWrites } from '../storage/debounced-file';

const CSV = ['填寫者,被評者,內容,意見', '王大明,林雅婷,4,很好'].join('\n');
const ROLES = { 填寫者: 'respondentName', 被評者: 'targetName', 內容: 'score', 意見: 'comment' };
const tick = () => vi.advanceTimersByTimeAsync(600);

beforeEach(() => {
  vi.useFakeTimers();
  restart();
});
afterEach(async () => {
  await vi.runAllTimersAsync();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('審稿檔讀不到時不覆蓋（#270）', () => {
  it('讀取失敗後的修改另存復原檔，原檔不動；重試成功後合併寫回', async () => {
    const id = 's-lock';
    const old = serializeReview(setTeacher(emptyReview(id), 'k1', '老師寫了一整學期的評語'));
    const store = memStore({ [reviewFileName(id)]: old });
    store.failRead.add(reviewFileName(id));
    set({ folder: { state: 'ready', store }, session: testSession(CSV, ROLES, 'feedback', { surveyId: id }) });
    await loadReview();
    expect(getState().reviewLocked).toBe(true);
    updateReview((r) => setTeacher(r, 'k2', '新的一句'));
    await tick();
    expect(store.files[reviewFileName(id)]).toBe(old);
    const rec = Object.keys(store.files).find((f) => f.includes('復原'))!;
    expect(rec).toMatch(/^審稿進度-s-lock-復原-\d{8}-\d{6}\.json$/);
    expect(parseReview(store.files[rec]!, id).teacher).toEqual({ k2: '新的一句' });
    expect(getState().reviewUnsaved).toBe(true);
    // 老師檢查好資料夾，按「重試讀取」
    store.failRead.clear();
    await loadReview({ force: true });
    expect(getState().reviewLocked).toBe(false);
    await tick();
    expect(parseReview(store.files[reviewFileName(id)]!, id).teacher).toEqual({ k1: '老師寫了一整學期的評語', k2: '新的一句' });
    expect(getState().reviewUnsaved).toBe(false);
  });
  it('選課檔讀不到時同樣不覆蓋', async () => {
    const id = 's-lock2';
    const old = serializeCourse({ ...emptyCourseState(), capacity: { 舊課: '9' } });
    const store = memStore({ [courseFileName(id)]: old });
    store.failRead.add(courseFileName(id));
    set({ folder: { state: 'ready', store }, session: testSession(CSV, ROLES, 'course', { surveyId: id }) });
    await loadCourse();
    expect(getState().courseLocked).toBe(true);
    updateCourse((c) => ({ ...c, capacity: { 新課: '3' } }));
    await tick();
    expect(store.files[courseFileName(id)]).toBe(old);
    store.failRead.clear();
    await loadCourse({ force: true });
    await tick();
    expect(parseCourse(store.files[courseFileName(id)]!).capacity).toEqual({ 舊課: '9', 新課: '3' });
  });
});

describe('先開頁面、後選資料夾也不覆蓋（#269 同類）', () => {
  it('沒有資料夾時改審稿，之後選了已有審稿檔的資料夾：合併而不是蓋掉', async () => {
    const id = 's-late';
    const store = memStore({ [reviewFileName(id)]: serializeReview(setComment(emptyReview(id), 'f1', 'adopt')) });
    set({ folder: { state: 'none' }, session: testSession(CSV, ROLES, 'feedback', { surveyId: id }) });
    await loadReview();
    set({ folder: { state: 'ready', store } });
    updateReview((r) => setComment(r, 'f2', 'hide'));
    await tick();
    expect(parseReview(store.files[reviewFileName(id)]!, id).status).toEqual({ f1: 'adopt', f2: 'hide' });
  });
});

describe('示範資料不寫進資料夾（#277）', () => {
  it('審稿只改記憶體', async () => {
    const store = memStore();
    set({ folder: { state: 'ready', store }, session: testSession(CSV, ROLES, 'feedback', { surveyId: 's-demo', demo: true }) });
    await loadReview();
    updateReview((r) => setComment(r, 'f0', 'adopt'));
    await tick();
    expect(store.writes).toEqual([]);
    expect(getState().review?.status).toEqual({ f0: 'adopt' });
    expect(getState().reviewUnsaved).toBe(false);
  });
});

describe('延遲寫入（#279、#280）', () => {
  it('打完評語 0.5 秒內按「重新開始」，最後一筆仍寫出', async () => {
    const store = memStore();
    set({ folder: { state: 'ready', store }, session: testSession(CSV, ROLES, 'feedback', { surveyId: 's-fast' }) });
    await loadReview();
    updateReview((r) => setTeacher(r, 'k', '最後一句'));
    expect(pendingDebouncedWrites()).toBeGreaterThan(0);
    restart();
    await vi.advanceTimersByTimeAsync(0);
    expect(parseReview(store.files[reviewFileName('s-fast')]!, 's-fast').teacher).toEqual({ k: '最後一句' });
  });
  it('重新開始會清掉選課與鎖定狀態', () => {
    set({ courseUnsaved: true, courseLocked: true, reviewLocked: true, statSel: 'x' });
    restart();
    const s = getState();
    expect([s.courseUnsaved, s.courseLocked, s.reviewLocked, s.statSel]).toEqual([false, false, false, null]);
  });
  it('沒有資料夾時進選課畫面，還沒修改不算未存', async () => {
    set({ folder: { state: 'none' }, session: testSession(CSV, ROLES, 'course', { surveyId: 's-c' }) });
    await loadCourse();
    expect(getState().courseUnsaved).toBe(false);
  });
});

describe('讀檔期間換了問卷（#281）', () => {
  it('舊問卷的名額不會套到新問卷', async () => {
    const store = memStore({ [courseFileName('old')]: serializeCourse({ ...emptyCourseState(), capacity: { 舊課: '9' } }) });
    let release!: () => void;
    const slow = { ...store, read: (f: string) => new Promise<string | null>((r) => (release = () => r(store.files[f] ?? null))) };
    set({ folder: { state: 'ready', store: slow }, session: testSession(CSV, ROLES, 'course', { surveyId: 'old' }) });
    const p = loadCourse();
    await vi.advanceTimersByTimeAsync(0);
    restart();
    set({ session: testSession(CSV, ROLES, 'course', { surveyId: 'new' }) });
    release();
    await p;
    expect(getState().session?.course.capacity).toEqual({});
  });
});

describe('重新授權不蓋掉記憶體中的修改（#272）與評語庫合併方向（#284）', () => {
  it('授權前改的名單與評語，授權後仍在，也寫進資料夾', async () => {
    const fileData = { ...emptyFolderData(), rosters: [{ id: 'r1', name: '舊名單', students: [] }], phrases: [{ id: 'c1', name: '鼓勵', phrases: [{ title: '舊', text: '舊的一句' }] }] };
    const store = memStore({ [SETTINGS_FILE]: serializeFolderData(fileData) });
    set({ folder: { state: 'needsPermission', name: 'A' }, data: emptyFolderData(), dirty: false });
    await persist({ ...emptyFolderData(), rosters: [{ id: 'r1', name: '新名單', students: [] }], phrases: [{ id: 'c1', name: '鼓勵', phrases: [{ title: '新', text: '新的一句' }] }] });
    expect(getState().dirty).toBe(true);
    vi.spyOn(fsa, 'reauthorizeFolder').mockResolvedValue(store);
    await reauthorize();
    const disk = parseFolderData(store.files[SETTINGS_FILE]!);
    expect(getState().data.rosters.map((r) => r.name)).toEqual(['新名單']);
    expect(disk.rosters.map((r) => r.name)).toEqual(['新名單']);
    expect(disk.phrases![0]!.phrases.map((p) => p.text)).toEqual(['新的一句', '舊的一句']);
    expect(getState().dirty).toBe(false);
  });
  it('沒有未保存的修改時，重新授權直接用資料夾的內容', async () => {
    const store = memStore({ [SETTINGS_FILE]: serializeFolderData({ ...emptyFolderData(), rosters: [{ id: 'r9', name: '資料夾名單', students: [] }] }) });
    set({ folder: { state: 'needsPermission', name: 'A' }, data: emptyFolderData(), dirty: false });
    vi.spyOn(fsa, 'reauthorizeFolder').mockResolvedValue(store);
    await reauthorize();
    expect(getState().data.rosters.map((r) => r.name)).toEqual(['資料夾名單']);
    expect(store.writes).toEqual([]);
  });
  it('mergePhrases：同類以 incoming 為準，句子聯集；只有一邊有的類照留', () => {
    const a = [{ id: 'c1', name: 'A', phrases: [{ title: 'x', text: '一' }, { title: 'y', text: '二' }] }, { id: 'c2', name: 'B', phrases: [] }];
    const b = [{ id: 'c1', name: 'A2', phrases: [{ title: 'z', text: '二' }, { title: 'w', text: '三' }] }];
    const m = mergePhrases(a, b)!;
    expect(m.map((c) => c.name)).toEqual(['A2', 'B']);
    expect(m[0]!.phrases.map((p) => p.text)).toEqual(['二', '三', '一']);
    expect(mergePhrases(undefined, b)).toBe(b);
    expect(mergePhrases(a, undefined)).toBe(a);
  });
});

describe('設定頁的關鍵字提醒併進新建的審稿（#273）', () => {
  afterEach(() => setSettingsKeywords(() => []));
  it('資料夾沒有審稿檔：新建時併入；已有檔案的不動', async () => {
    setSettingsKeywords((kind) => (kind === 'feedback' ? ['遲到'] : []));
    const store = memStore({});
    set({ folder: { state: 'ready', store }, session: testSession(CSV, ROLES, 'feedback', { surveyId: 'kw1' }) });
    await loadReview();
    expect(getState().review!.keywords).toContain('遲到');
    expect(getState().review!.keywords).toContain('白痴');
    restart();
    const store2 = memStore({ [reviewFileName('kw2')]: serializeReview({ ...emptyReview('kw2'), keywords: ['只用這個'] }) });
    set({ folder: { state: 'ready', store: store2 }, session: testSession(CSV, ROLES, 'feedback', { surveyId: 'kw2' }) });
    await loadReview();
    expect(getState().review!.keywords).toEqual(['只用這個']);
  });
  it('設定晚於審稿載入：只補進這次新建、還沒動過的審稿', async () => {
    set({ session: testSession(CSV, ROLES, 'feedback', { surveyId: 'kw3' }) });
    await loadReview();
    setSettingsKeywords(() => ['遲到']);
    expect(getState().review!.keywords).toContain('遲到');
    updateReview((r) => ({ ...r, keywords: r.keywords.filter((k) => k !== '遲到') }));
    setSettingsKeywords(() => ['遲到']);
    expect(getState().review!.keywords).not.toContain('遲到');
  });
});
