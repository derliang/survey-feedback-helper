import { describe, expect, it } from 'vitest';
import { countVoteIssues, decideInclusion, detectVoteIssues, elect, pickNames, tallyPosition, DEFAULT_VOTE_RULES, type Ballot } from './vote';
import { makeSeed, seededShuffle } from './random';

const t = (min: number, sec = 0) => `2026/10/12 14:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
const ballot = (id: number, voter: string, picks: Record<string, string | null>, ts: string | null = t(id)): Ballot => ({ id, voter: { name: voter }, timestamp: ts, picks });

const base: Ballot[] = [
  ballot(0, '甲', { 班長: '丙', 副班長: '丁' }),
  ballot(1, '乙', { 班長: '丙', 副班長: '甲' }),
  ballot(2, '丙', { 班長: '丙', 副班長: '丁' }), // 自投
  ballot(3, '丁', { 班長: '甲', 副班長: '乙' }),
  ballot(4, '戊', { 班長: '甲', 副班長: '' }),
];

describe('detectVoteIssues', () => {
  it('乾淨資料無問題；空輸入無問題', () => {
    expect(detectVoteIssues([ballot(0, '甲', { 班長: '乙' })])).toEqual([]);
    expect(detectVoteIssues([])).toEqual([]);
  });
  it('多票、自投（含空白與全形差異）', () => {
    const issues = detectVoteIssues([...base, ballot(5, ' 甲 ', { 班長: '甲' }, t(5)), ballot(6, '甲', { 班長: '乙' }, t(6))]);
    expect(issues.find((i) => i.kind === 'multi')?.ballotIds).toEqual([0, 5, 6]);
    expect(issues.filter((i) => i.kind === 'self').map((i) => [i.ballotIds[0], i.detail])).toEqual([[2, '班長'], [5, '班長']]);
  });
  it('時間異常：無法解析、不在投票期間、短時間湧入', () => {
    const win = { start: Date.UTC(2026, 9, 12, 14, 0, 0), end: Date.UTC(2026, 9, 12, 14, 30, 0) };
    const bs = [
      ballot(0, 'a', { 班長: 'x' }, t(1)),
      ballot(1, 'b', { 班長: 'x' }, '亂碼'),
      ballot(2, 'c', { 班長: 'x' }, '2026/10/12 15:00:00'),
      ...[10, 11, 12, 13].map((s, i) => ballot(10 + i, `r${i}`, { 班長: 'x' }, t(20, s))),
    ];
    const issues = detectVoteIssues(bs, { window: win, burst: { count: 4, withinMs: 5000 } });
    const time = issues.filter((i) => i.kind === 'time');
    expect(time.find((i) => i.detail === 'unparsable')?.ballotIds).toEqual([1]);
    expect(time.find((i) => i.detail === 'outsideWindow')?.ballotIds).toEqual([2]);
    expect(time.find((i) => i.detail === 'burst')?.ballotIds.sort()).toEqual([10, 11, 12, 13]);
  });
  it('整批票都沒有時間（沒有時間欄）不算時間異常；只有部分空白才算（Issue #247、#150）', () => {
    const some = [ballot(0, '甲', { 班長: '乙' }, null), ballot(1, '乙', { 班長: '甲' })];
    expect(countVoteIssues(detectVoteIssues(some)).time).toBe(1);
    const bs = [ballot(0, '甲', { 班長: '乙' }, null), ballot(1, '乙', { 班長: '甲' }, null), ballot(2, '丙', { 班長: '甲' }, '')];
    expect(countVoteIssues(detectVoteIssues(bs)).time).toBe(0);
    const inc = decideInclusion(bs, detectVoteIssues(bs), { ...DEFAULT_VOTE_RULES, time: 'exclude' });
    expect(inc.decisions.every((d) => d.included)).toBe(true);
  });
  it('有電子郵件時，同人多票以信箱判斷（Issue #257）', () => {
    const bs: Ballot[] = [
      { id: 0, voter: { name: '王小明', email: 'a@x.tw' }, picks: { 班長: '乙' } },
      { id: 1, voter: { name: '王曉明', email: 'A@X.tw' }, picks: { 班長: '丙' } },
    ];
    expect(detectVoteIssues(bs).filter((i) => i.kind === 'multi').map((i) => i.ballotIds)).toEqual([[0, 1]]);
  });
  it('空白票：全部職位都沒投', () => {
    const issues = detectVoteIssues([ballot(0, '甲', { 班長: '', 副班長: null }), ballot(1, '乙', {})]);
    expect(issues.filter((i) => i.kind === 'blank').map((i) => i.ballotIds[0])).toEqual([0, 1]);
  });
});

describe('decideInclusion', () => {
  const dupe = [...base, ballot(5, '甲', { 班長: '乙', 副班長: '丁' }, t(5))];
  it('預設：同人多票只算最後一張，自投照算', () => {
    const inc = decideInclusion(dupe, detectVoteIssues(dupe), DEFAULT_VOTE_RULES);
    expect(inc.decisions.filter((d) => !d.included).map((d) => d.ballotId)).toEqual([0]);
    expect(inc.manualCount).toBe(0);
  });
  it('多票規則：first / none / all', () => {
    const issues = detectVoteIssues(dupe);
    const excluded = (multi: 'first' | 'none' | 'all') =>
      decideInclusion(dupe, issues, { ...DEFAULT_VOTE_RULES, multi }).decisions.filter((d) => !d.included).map((d) => d.ballotId);
    expect(excluded('first')).toEqual([5]);
    expect(excluded('none')).toEqual([0, 5]);
    expect(excluded('all')).toEqual([]);
  });
  it('多票以時間戳記為準而不是輸入順序', () => {
    const bs = [ballot(0, '甲', { 班長: '乙' }, t(9)), ballot(1, '甲', { 班長: '丙' }, t(1))];
    const inc = decideInclusion(bs, detectVoteIssues(bs), DEFAULT_VOTE_RULES);
    expect(inc.decisions.find((d) => d.included)?.ballotId).toBe(0);
  });
  it('自投規則：整張不算／只剔除自投那格', () => {
    const issues = detectVoteIssues(base);
    expect(decideInclusion(base, issues, { ...DEFAULT_VOTE_RULES, self: 'excludeBallot' }).decisions[2]?.included).toBe(false);
    const d = decideInclusion(base, issues, { ...DEFAULT_VOTE_RULES, self: 'excludePick' }).decisions[2];
    expect(d?.included).toBe(true);
    expect(d?.droppedPositions).toEqual(['班長']);
  });
  it('空白票一律不算；時間異常依規則', () => {
    const bs = [ballot(0, '甲', {}), ballot(1, '乙', { 班長: '丙' }, '壞')];
    const issues = detectVoteIssues(bs);
    expect(decideInclusion(bs, issues, DEFAULT_VOTE_RULES).decisions.map((d) => d.included)).toEqual([false, true]);
    expect(decideInclusion(bs, issues, { ...DEFAULT_VOTE_RULES, time: 'exclude' }).decisions.map((d) => d.included)).toEqual([false, false]);
  });
  it('逐張覆寫：與整類預設不同才算手動調整；覆寫為計入時自投整張照算', () => {
    const issues = detectVoteIssues(base);
    const rules = { ...DEFAULT_VOTE_RULES, self: 'excludePick' as const };
    const inc = decideInclusion(base, issues, rules, new Map([[2, true], [0, true], [3, false]]));
    expect(inc.manualCount).toBe(1); // 只有 3 與預設不同；0、2 覆寫值＝計入，與預設「計入」相同
    expect(inc.decisions[2]?.droppedPositions).toEqual([]);
    expect(inc.decisions[3]?.manual).toBe(true);
  });
});

describe('tallyPosition', () => {
  it('得票、同票同名次跳號、棄權', () => {
    const inc = decideInclusion(base, detectVoteIssues(base));
    const r = tallyPosition(base, inc, '班長');
    expect(r.rows).toEqual([
      { name: '丙', votes: 3, rank: 1 },
      { name: '甲', votes: 2, rank: 2 },
    ]);
    const v = tallyPosition(base, inc, '副班長');
    expect(v.abstain).toBe(1);
    expect(v.rows.map((x) => [x.name, x.votes, x.rank])).toEqual([['丁', 2, 1], ['乙', 1, 2], ['甲', 1, 2]]);
  });
  it('給候選人名單：0 票者也列出，名單外算無效票', () => {
    const bs = [ballot(0, 'a', { 班長: '甲' }), ballot(1, 'b', { 班長: '路人' })];
    const r = tallyPosition(bs, decideInclusion(bs, detectVoteIssues(bs)), '班長', ['甲', '乙']);
    expect(r.rows).toEqual([{ name: '甲', votes: 1, rank: 1 }, { name: '乙', votes: 0, rank: 2 }]);
    expect(r.invalid).toBe(1);
  });
  it('手動排除後重算票數與名次；全部排除得空表', () => {
    const issues = detectVoteIssues(base);
    const inc = decideInclusion(base, issues, DEFAULT_VOTE_RULES, new Map([[0, false], [1, false], [2, false]]));
    expect(tallyPosition(base, inc, '班長').rows).toEqual([{ name: '甲', votes: 2, rank: 1 }]);
    const none = decideInclusion(base, issues, DEFAULT_VOTE_RULES, new Map(base.map((b) => [b.id, false])));
    expect(tallyPosition(base, none, '班長')).toMatchObject({ rows: [], validBallots: 0 });
  });
  it('沒有名單時「01 王小明」與「王小明」算同一人，顯示較多的寫法（Issue #260）', () => {
    const bs = [ballot(0, 'a', { 班長: '01 王小明' }), ballot(1, 'b', { 班長: '王小明' }), ballot(2, 'c', { 班長: '王小明' }), ballot(3, 'd', { 班長: '李大華' })];
    const r = tallyPosition(bs, decideInclusion(bs, detectVoteIssues(bs)), '班長');
    expect(r.rows).toEqual([{ name: '王小明', votes: 3, rank: 1 }, { name: '李大華', votes: 1, rank: 2 }]);
  });
  it('一格多人逐一計票；有名單時名單外的名字不算（Issue #249）', () => {
    const bs = [ballot(0, 'a', { 模範生: '王小明, 李大華' }), ballot(1, 'b', { 模範生: '王小明、路人' }), ballot(2, 'c', { 模範生: '路人' })];
    const inc = decideInclusion(bs, detectVoteIssues(bs));
    expect(tallyPosition(bs, inc, '模範生').rows.map((x) => [x.name, x.votes])).toEqual([['王小明', 2], ['路人', 2], ['李大華', 1]]);
    const withRoster = tallyPosition(bs, inc, '模範生', ['王小明', '李大華']);
    expect(withRoster.rows.map((x) => [x.name, x.votes])).toEqual([['王小明', 2], ['李大華', 1]]);
    expect(withRoster.invalid).toBe(1);
  });
  it('pickNames：編號不是人、座號前綴去掉、同人只算一次', () => {
    expect(pickNames('1、王小明').map((n) => n.key)).toEqual(['王小明']);
    expect(pickNames('01 王小明, 02 李大華').map((n) => n.key)).toEqual(['王小明', '李大華']);
    expect(pickNames('王小明、王小明').map((n) => n.key)).toEqual(['王小明']);
    expect(pickNames('5').map((n) => n.key)).toEqual(['5']);
    expect(pickNames(null)).toEqual([]);
  });
  it('複選票裡含自己也算自投', () => {
    const issues = detectVoteIssues([ballot(0, '甲', { 模範生: '乙, 甲' })]);
    expect(issues.filter((i) => i.kind === 'self')).toHaveLength(1);
  });
  it('excludePick 只讓該職位少一票', () => {
    const inc = decideInclusion(base, detectVoteIssues(base), { ...DEFAULT_VOTE_RULES, self: 'excludePick' });
    expect(tallyPosition(base, inc, '班長').rows[0]).toEqual({ name: '丙', votes: 2, rank: 1 });
    expect(tallyPosition(base, inc, '副班長').rows[0]?.votes).toBe(2);
  });
});

describe('elect 與可重現抽籤', () => {
  const tallyOf = (votes: [string, number][]) => ({
    position: 'p',
    rows: votes.map(([name, v], i) => ({ name, votes: v, rank: i + 1 })),
    invalid: 0,
    abstain: 0,
    validBallots: 0,
  });
  it('名額邊界無同票：不抽籤', () => {
    const e = elect(tallyOf([['甲', 5], ['乙', 3], ['丙', 1]]), 2, 'seed');
    expect(e).toMatchObject({ elected: ['甲', '乙'], draw: null, tied: [] });
  });
  it('邊界同票：同一抽籤編號永遠同一結果；記錄抽籤編號與依據', () => {
    const tl = tallyOf([['甲', 5], ['乙', 3], ['丙', 3], ['丁', 3], ['戊', 1]]);
    const a = elect(tl, 2, 'abc12345');
    const b = elect(tl, 2, 'abc12345');
    expect(a).toEqual(b);
    expect(a.certain).toEqual(['甲']);
    expect(a.elected).toHaveLength(2);
    expect(a.tied).toHaveLength(3);
    expect(a.draw?.seed).toBe('abc12345');
    expect(a.draw?.order.slice().sort()).toEqual(['丁', '丙', '乙']);
    expect(a.draw?.basis).toContain('3|');
  });
  it('輸入順序不同、抽籤編號相同 → 結果相同（可重現）', () => {
    const a = elect(tallyOf([['乙', 3], ['丙', 3], ['丁', 3]]), 1, 's');
    const b = elect(tallyOf([['丁', 3], ['乙', 3], ['丙', 3]]), 1, 's');
    expect(a.elected).toEqual(b.elected);
  });
  it('不同抽籤編號可得不同順序（至少有一個抽籤編號不同）', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f'];
    const orders = new Set(['s1', 's2', 's3', 's4', 's5'].map((s) => seededShuffle(names, s).join('')));
    expect(orders.size).toBeGreaterThan(1);
  });
  it('名額多於有票者、0 票者不當選、名額 0、空表', () => {
    expect(elect(tallyOf([['甲', 2], ['乙', 0]]), 3, 's').elected).toEqual(['甲']);
    expect(elect(tallyOf([['甲', 2]]), 0, 's').elected).toEqual([]);
    expect(elect(tallyOf([]), 1, 's').draw).toBeNull();
  });
  it('全員同票', () => {
    const e = elect(tallyOf([['甲', 1], ['乙', 1], ['丙', 1]]), 1, 'x');
    expect(e.certain).toEqual([]);
    expect(e.elected).toHaveLength(1);
  });
  it('seededShuffle 不改動輸入；makeSeed 為 8 位十六進位', () => {
    const input = [1, 2, 3];
    seededShuffle(input, 'a');
    expect(input).toEqual([1, 2, 3]);
    expect(makeSeed(() => 0.5)).toMatch(/^[0-9a-f]{8}$/);
    expect(makeSeed()).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('同票名單自然排序（#150）', () => {
  it('1方馨 排在 19 號之前，不依字串排序', () => {
    const bs = ['19陳', '1方馨', '2李', '10王'].map((n, i) => ballot(i, `v${i}`, { 班長: n }));
    const tally = tallyPosition(bs, decideInclusion(bs, detectVoteIssues(bs)), '班長');
    expect(tally.rows.map((r) => r.name)).toEqual(['1方馨', '2李', '10王', '19陳']);
    const e = elect(tally, 2, 's');
    expect(e.tied).toEqual(['1方馨', '2李', '10王', '19陳']);
  });
});

describe('候補、同票老師指定與防弊件數（#175）', () => {
  const tallyOf = (votes: [string, number][]) => ({
    position: 'p',
    rows: votes.map(([name, v], i) => ({ name, votes: v, rank: i + 1 })),
    invalid: 0,
    abstain: 0,
    validBallots: 0,
  });
  it('候補：當選者之後依票數排，最多 N 人；預設 0 人', () => {
    const tl = tallyOf([['甲', 5], ['乙', 3], ['丙', 2], ['丁', 1]]);
    expect(elect(tl, 1, 's').alternates).toEqual([]);
    expect(elect(tl, 1, 's', { alternates: 2 }).alternates).toEqual(['乙', '丙']);
  });
  it('同票抽籤時落選的同票者先補候補', () => {
    const tl = tallyOf([['甲', 5], ['乙', 3], ['丙', 3], ['丁', 1]]);
    const e = elect(tl, 2, 's', { alternates: 1 });
    expect(e.alternates).toHaveLength(1);
    expect(['乙', '丙']).toContain(e.alternates[0]);
    expect(e.elected).not.toContain(e.alternates[0]);
  });
  it('同票由老師指定：不抽籤，沒選齊時標待指定、當選者暫不含同票者', () => {
    const tl = tallyOf([['甲', 5], ['乙', 3], ['丙', 3]]);
    const none = elect(tl, 2, 's', { tie: 'manual' });
    expect(none).toMatchObject({ elected: ['甲'], draw: null, pendingManual: true });
    const one = elect(tl, 2, 's', { tie: 'manual', manual: ['丙', '路人'] });
    expect(one).toMatchObject({ elected: ['甲', '丙'], draw: null, pendingManual: false });
  });
  it('countVoteIssues：同一張票兩個職位都自投只算一張（Issue #251）', () => {
    const bs = [ballot(0, '甲', { 班長: '甲', 副班長: '甲' }), ballot(1, '乙', { 班長: '甲' })];
    expect(countVoteIssues(detectVoteIssues(bs)).self).toBe(1);
    // 期間外又在湧入的同一張票也只算一張
    const win = { start: Date.UTC(2026, 9, 12, 14, 0, 0), end: Date.UTC(2026, 9, 12, 14, 0, 1) };
    const burst = [1, 2, 3].map((s) => ballot(s, `r${s}`, { 班長: 'x' }, t(5, s)));
    expect(countVoteIssues(detectVoteIssues(burst, { window: win, burst: { count: 3, withinMs: 5000 } })).time).toBe(3);
  });
  it('countVoteIssues：同人多票以人計，其餘以票計', () => {
    const bs = [ballot(0, '甲', { 班長: '甲' }), ballot(1, '甲', { 班長: '乙' }), ballot(2, '乙', { 班長: null })];
    expect(countVoteIssues(detectVoteIssues(bs))).toEqual({ multi: 1, self: 1, time: 0, blank: 1 });
  });
});

describe('數字開頭的選項不併在一起（Issue #377）', () => {
  const tally = (picks: string[]) => {
    const bs = picks.map((p, i) => ballot(i, `v${i}`, { 班長: p }));
    return tallyPosition(bs, decideInclusion(bs, detectVoteIssues(bs)), '班長').rows.map((r) => [r.name, r.votes]);
  };
  it('日期、方案編號、班級是不同選項', () => {
    expect(tally(['5月1日', '6月1日', '6月1日'])).toEqual([['6月1日', 2], ['5月1日', 1]]);
    expect(tally(['1號方案', '2號方案'])).toHaveLength(2);
    expect(tally(['101班', '102班'])).toHaveLength(2);
    expect(tally(['12/5', '13/5'])).toHaveLength(2);
  });
  it('同一座號的各種寫法仍算同一人（#260、#243）', () => {
    expect(tally(['01 王小明', '王小明', '1、王小明', '301 01 王小明', '1號王小明'])).toEqual([[expect.any(String), 5]]);
  });
  it('同一格填兩個去前綴後相同的選項，是兩個', () => {
    expect(pickNames('1號方案、2號方案')).toHaveLength(2);
  });
});
