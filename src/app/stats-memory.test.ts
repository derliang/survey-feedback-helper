// 統計設定隨問卷存起來、重開時沿用（DESIGN 5.50）。全部是虛構資料。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tableFromCsv } from '../core';
import { emptyFolderData, mergeFolderData, mergeFromCloud, parseFolderData, serializeFolderData } from '../storage/folder-data';
import type { FolderData, SavedStats, SavedSurvey } from '../storage';
import { runVote, voteGuardPending } from './analysis';
import { checkCarry, guardPrints } from './stats-check';
import { hasLost, restoreStats, toSavedStats } from './stats-memory';
import { type StatsOpts, defaultStatsOpts } from './stats-opts';
import { acceptRecognition, getState, openDemoTable, openSurveyTable, resetStats, restart, saveSurvey, set, setSession, setStats, settleStatsCarry } from './store';
import { testSession } from './test-support';

const DAY = '2026-12-20';
const opts = (p: Partial<StatsOpts>): StatsOpts => ({ ...defaultStatsOpts(), ...p });
/** 經過一次寫檔與讀檔（含格式驗證）。 */
const viaFile = (stats: SavedStats): SavedStats => {
  const survey: SavedSurvey = { id: 'a', name: 'a', kind: 'vote', sourceLabel: '', headers: [], mapping: {}, labels: {}, scale: { min: 1, max: 5 }, lastUsed: DAY, rowCount: 0, rosterId: null, stats };
  return parseFolderData(serializeFolderData({ ...emptyFolderData(), surveys: [survey] })).surveys[0]!.stats!;
};

const HEAD = '時間戳記,你的名字,班長,班遊';
const ROWS = ['2026-10-04 12:00:00,王大明,甲小明,海邊', '2026-10-04 12:01:00,林雅婷,乙小華,山上', '2026-10-04 12:02:00,陳家豪,陳家豪,海邊'];
const ROLES = { 時間戳記: 'timestamp', 你的名字: 'respondentName', 班長: 'choice', 班遊: 'choice' };
const vote = (rows = ROWS, head = HEAD) => testSession([head, ...rows].join('\n'), ROLES, 'vote');

describe('存與讀回', () => {
  const s = vote();
  const full = opts({
    seed: 'draw-x', voteRules: { ...defaultStatsOpts().voteRules, multi: 'first', tie: 'manual', alternates: 1 }, seats: { 2: 2 }, guardDone: ['self'],
    guardSeen: { self: ['abc'] }, ballotOverrides: { 1: false }, tieManual: { 2: ['甲小明'] }, candidates: { 3: { mode: 'list', list: ['海邊', '山上'] } },
  });

  it('票選的每一項都存得起來、讀得回來，資料沒變時不必再核對', () => {
    const { stats, carry } = restoreStats(viaFile(toSavedStats('vote', s.table, [], full, DAY)!), s.table);
    expect(stats).toEqual(full);
    expect(carry).toMatchObject({ pending: false, touched: false });
    expect(hasLost(carry.lost)).toBe(false);
  });
  it('意見調查與報告回饋：去極端值、反向題、複選判定；全是預設值就不存', () => {
    const t = tableFromCsv('題一,題二,題三\n1,2,a');
    const o = opts({ trim: 1, reversed: [1], multi: { 2: false } });
    const saved = viaFile(toSavedStats('opinion', t, [], o, DAY)!);
    expect(saved.seed).toBeUndefined();
    expect(restoreStats(saved, t).stats).toMatchObject({ trim: 1, reversed: [1], multi: { 2: false } });
    expect(toSavedStats('opinion', t, [], defaultStatsOpts(), DAY)).toBeUndefined();
    expect(toSavedStats('course', t, [], o, DAY)).toBeUndefined();
  });
  it('票選就算沒改過任何選項也存抽籤編號', () => {
    expect(toSavedStats('vote', s.table, [], opts({ seed: 'draw-y' }), DAY)).toMatchObject({ seed: 'draw-y' });
  });
  it('除了候選人清單與指定當選人，存檔裡沒有作答內容', () => {
    const text = JSON.stringify(toSavedStats('vote', s.table, [], { ...full, tieManual: {}, candidates: {} }, DAY));
    for (const word of ['王大明', '林雅婷', '甲小明', '海邊', '12:01']) expect(text).not.toContain(word);
  });
  it('看不懂的內容略過、退回預設值，不影響其他設定', () => {
    const bad = { savedAt: DAY, trim: 9, voteRules: { multi: 'x', self: 'excludePick', alternates: 7 }, guard: { self: [1, 'a'], other: ['b'] }, ballots: [{ fp: 1 }, null], cols: [null, { header: '班長', nth: -1, seats: 999, candidates: { mode: 'z' } }] };
    expect(viaFile(bad as unknown as SavedStats)).toEqual({
      savedAt: DAY, voteRules: { ...defaultStatsOpts().voteRules, self: 'excludePick' }, guard: { self: ['a'] }, cols: [{ header: '班長', nth: 0 }],
    });
    expect(viaFile('壞掉' as unknown as SavedStats)).toBeUndefined();
  });
});

describe('欄位與票對回原本那一個', () => {
  it('欄位換順序、多一題：設定跟著標題走，逐張決定也還在', () => {
    const saved = toSavedStats('vote', vote().table, [], opts({ seats: { 2: 3 }, ballotOverrides: { 1: false } }), DAY)!;
    const moved = tableFromCsv(['班遊,新題目,班長,你的名字,時間戳記', '海邊,,甲小明,王大明,2026-10-04 12:00:00', '山上,,乙小華,林雅婷,2026-10-04 12:01:00'].join('\n'));
    const { stats, carry } = restoreStats(saved, moved);
    expect(stats.seats).toEqual({ 2: 3 });
    expect(stats.ballotOverrides).toEqual({ 1: false });
    expect(hasLost(carry.lost)).toBe(false);
  });
  it('兩題同名時分得出是哪一題', () => {
    const t = { headers: ['分數', '分數', '分數'], rows: [] };
    const saved = toSavedStats('opinion', t, [], opts({ reversed: [2] }), DAY)!;
    expect(restoreStats(saved, t).stats.reversed).toEqual([2]);
    expect(restoreStats(saved, { headers: ['分數', '分數'], rows: [] }).carry.lost.cols).toEqual(['分數']);
  });
  it('刪掉前面一列：決定跟著原本那張票；那張票不見了就回報，不套到別張', () => {
    const saved = toSavedStats('vote', vote().table, [], opts({ ballotOverrides: { 1: false } }), DAY)!;
    expect(restoreStats(saved, vote(ROWS.slice(1)).table).stats.ballotOverrides).toEqual({ 0: false });
    const gone = restoreStats(saved, vote([ROWS[0]!, ROWS[2]!]).table);
    expect(gone.stats.ballotOverrides).toEqual({});
    expect(gone.carry.lost.ballots).toBe(1);
  });
  it('內容完全相同的兩張票，只套到原本那一張', () => {
    const twin = vote([ROWS[0]!, ROWS[1]!, ROWS[0]!]).table;
    expect(restoreStats(toSavedStats('vote', twin, [], opts({ ballotOverrides: { 2: false } }), DAY)!, twin).stats.ballotOverrides).toEqual({ 2: false });
  });
});

describe('資料和上次不同時的票選核對', () => {
  const before = vote();
  const seen = { self: guardPrints(before, runVote(before, defaultStatsOpts()).issues, 'self') };
  const saved = toSavedStats('vote', before.table, [], opts({ guardDone: ['self'], guardSeen: seen }), DAY)!;
  const reopen = (rows: string[], from = saved) => {
    const s = vote(rows);
    const r = restoreStats(from, s.table);
    return { s, r, done: r.carry.pending ? checkCarry(s, r.stats, r.carry) : r };
  };

  it('多了一張正常的票：防弊確認照樣有效', () => {
    const { r, done } = reopen([...ROWS, '2026-10-04 12:03:00,張小美,甲小明,山上']);
    expect(r.carry.pending).toBe(true);
    expect(done.stats.guardDone).toEqual(['self']);
    expect(hasLost(done.carry.lost)).toBe(false);
  });
  it('多了一張沒看過的自投票：要重新確認；核對前也不會先露出正式結果', () => {
    const { s, r, done } = reopen([...ROWS, '2026-10-04 12:03:00,張小美,張小美,山上']);
    expect(voteGuardPending(runVote(s, r.stats), r.stats)).toEqual(['self']);
    expect(done.stats.guardDone).toEqual([]);
    expect(done.carry.lost.guard).toEqual(['self']);
  });
  it('指定的當選人還在同票名單就沿用，已不同票就不沿用並回報職位', () => {
    const rules = { ...defaultStatsOpts().voteRules, tie: 'manual' as const };
    const manual = toSavedStats('vote', before.table, [], opts({ voteRules: rules, tieManual: { 2: ['乙小華'] } }), DAY)!;
    const kept = reopen([...ROWS, '2026-10-04 12:03:00,張小美,,山上'], manual).done;
    expect(kept.stats.tieManual).toEqual({ 2: ['乙小華'] });
    const { done } = reopen([...ROWS, '2026-10-04 12:03:00,張小美,甲小明,山上'], manual);
    expect(done.stats.tieManual).toEqual({});
    expect(done.carry.lost.tie).toEqual(['班長']);
  });
});

describe('自動存與沿用（store）', () => {
  const file = (rows = ROWS) => openSurveyTable(tableFromCsv([HEAD, ...rows].join('\n')), '選幹部');
  const savedNow = () => getState().data.surveys[0]?.stats;
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 20, 12) });
    restart();
    set({ data: emptyFolderData(), folder: { state: 'none' }, dirty: false });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const first = async () => {
    file();
    setSession({ kind: 'vote', mappingConfirmed: true });
    await saveSurvey();
  };
  const reopen = (rows?: string[]) => {
    restart();
    file(rows);
    acceptRecognition();
  };

  it('改了就自動存；重開同一份回到同一個抽籤編號與名額', async () => {
    await first();
    const { seed } = getState().stats;
    expect(savedNow()?.seed).toBe(seed);
    setStats({ seats: { 2: 2 } });
    await vi.advanceTimersByTimeAsync(600);
    expect(savedNow()).toMatchObject({ savedAt: DAY, cols: [{ header: '班長', seats: 2 }] });
    vi.setSystemTime(new Date(2026, 11, 26, 12));
    reopen();
    expect(getState().stats).toMatchObject({ seed, seats: { 2: 2 } });
    expect(getState().statsCarry).toMatchObject({ pending: false, touched: false });
    // 只是打開，沒有改：存的日期不變
    expect(savedNow()?.savedAt).toBe(DAY);
  });
  it('剛改完還沒寫出去就重新開始，修改不會不見', async () => {
    await first();
    setStats({ seats: { 2: 3 } });
    reopen();
    expect(getState().stats.seats).toEqual({ 2: 3 });
  });
  it('有設定套不上、老師還沒改之前，上次存的原樣留著；改了才換成現在的', async () => {
    await first();
    setStats({ ballotOverrides: { 1: false } });
    await vi.advanceTimersByTimeAsync(600);
    const old = savedNow();
    reopen([ROWS[0]!, ROWS[2]!]);
    expect(getState().statsCarry?.lost.ballots).toBe(1);
    expect(savedNow()).toEqual(old);
    setStats({ seats: { 2: 2 } });
    await vi.advanceTimersByTimeAsync(600);
    expect(savedNow()?.ballots).toBeUndefined();
  });
  it('核對結果不算老師改過，不會改寫存檔', async () => {
    await first();
    const old = savedNow();
    reopen();
    const { stats, statsCarry } = getState();
    settleStatsCarry({ stats, carry: statsCarry! });
    await vi.advanceTimersByTimeAsync(600);
    expect(savedNow()).toEqual(old);
  });
  it('改回預設值：選項回到預設並存檔，抽籤編號、欄位對應與名單不動', async () => {
    await first();
    const { seed } = getState().stats;
    setStats({ seats: { 2: 2 }, candidates: { 3: { mode: 'list', list: ['海邊'] } } });
    reopen();
    const { cols } = getState().session!;
    resetStats();
    await vi.advanceTimersByTimeAsync(600);
    expect(getState()).toMatchObject({ statsCarry: null, stats: { seed, seats: {} } });
    expect(getState().session!.cols).toBe(cols);
    expect(savedNow()?.seed).toBe(seed);
    expect(savedNow()?.cols).toBeUndefined();
  });
  it('示範資料不存', async () => {
    openDemoTable(tableFromCsv([HEAD, ...ROWS].join('\n')), []);
    setStats({ seats: { 2: 2 } });
    await vi.advanceTimersByTimeAsync(600);
    expect(getState().data.surveys).toEqual([]);
  });
});

describe('設定檔合併不會丟掉統計設定', () => {
  const survey = (lastUsed: string, stats?: SavedStats): FolderData => ({
    ...emptyFolderData(),
    surveys: [{ id: 'a', name: 'a', kind: 'vote', sourceLabel: '', headers: [], mapping: {}, labels: {}, scale: { min: 1, max: 5 }, lastUsed, rowCount: 0, rosterId: null, ...(stats ? { stats } : {}) }],
  });
  it('較新的那份連同統計設定一起留下', () => {
    const newer = survey('2026-12-21', { savedAt: '2026-12-21', seed: 'new' });
    const older = survey(DAY, { savedAt: DAY, seed: 'old' });
    for (const merge of [mergeFolderData, mergeFromCloud]) for (const [a, b] of [[newer, older], [older, newer]] as const) expect(merge(a, b).surveys[0]!.stats?.seed).toBe('new');
  });
});
