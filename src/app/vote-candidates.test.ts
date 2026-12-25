// 票選每一題指定候選人（DESIGN 5.48，F2）。全部虛構資料。
import { describe, expect, it } from 'vitest';
import { DEFAULT_VOTE_RULES, countedBallots, listPickReader, tableFromCsv, textPickReader } from '../core';
import { type StatsOpts, defaultStatsOpts, multiElected, runVote } from './analysis';
import { analyzeColumns, detectScale } from './columns';
import { emptyCourseState } from './course-app';
import { voteReport, voteSheets } from './output';
import type { RosterRow } from './roster-input';
import type { Session } from './store';

const ROSTER: RosterRow[] = ['王小明', '李小華', '陳大文'].map((name, i) => ({ class: '', seat: String(i + 1), name }));

/** 第一欄是填寫者，其餘每欄一題；rows 是各題的作答。 */
function vote(questions: string[], rows: string[][], rosterRows: RosterRow[] | null = null): Session {
  const q = (t: string) => `"${t}"`;
  const table = tableFromCsv([['填寫者', ...questions], ...rows.map((r, i) => [`填寫者${i}`, ...r])].map((r) => r.map(q).join(',')).join('\n'));
  const cols = analyzeColumns(table).map((c, i) => ({ ...c, role: (i === 0 ? 'respondentName' : 'choice') as never, confirm: false }));
  return {
    fileName: 't.csv', sourceLabel: 'Excel 檔', name: '虛構票選', table, cols, kind: 'vote', kindReason: '', kindConfirmed: true,
    scale: detectScale(table, cols), scaleConfirmed: true, sheetPool: null, mappingConfirmed: true, recognition: null, surveyId: 's1', previousRows: null,
    rosterRows, rosterMixed: false, rosterSkipped: false, rosterName: '', resolutions: {}, excluded: [], titleMerges: {}, checkHandled: [], course: emptyCourseState(),
    demo: false,
  };
}
const times = (n: number, ...answer: string[]): string[][] => Array.from({ length: n }, () => answer);
const run = (s: Session, patch: Partial<StatsOpts> = {}) => runVote(s, { ...defaultStatsOpts(), seed: 'draw-test', ...patch });
const rowsOf = (p: ReturnType<typeof run>['positions'][number]) => p.tally.rows.map((r) => [r.name, r.votes]);

describe('預設模式', () => {
  it('有名單且多數在名單上是全班名單；多數不在、或沒有名單是不是人名', () => {
    const rows = [['王小明', '贊成'], ['王小明', '反對'], ['李小華', '贊成']];
    expect(run(vote(['班長', '午休'], rows, ROSTER)).positions.map((p) => [p.mode, p.auto])).toEqual([['roster', true], ['text', true]]);
    const none = run(vote(['班長', '午休'], rows));
    expect(none.hasRoster).toBe(false);
    expect(none.positions.map((p) => p.mode)).toEqual(['text', 'text']);
  });
  it('老師改過就不再自動判斷；名單移除後「全班名單」退回自動判斷', () => {
    const rows = [['贊成'], ['王小明']];
    const pick = { candidates: { 1: { mode: 'roster' as const } } };
    expect(run(vote(['題目'], rows, ROSTER), pick).positions[0]).toMatchObject({ mode: 'roster', auto: false });
    expect(run(vote(['題目'], rows), pick).positions[0]).toMatchObject({ mode: 'text', auto: true });
  });
});

describe('不是人名：照原本作答計票', () => {
  const only = (answers: string[], patch: Partial<StatsOpts> = {}) => run(vote(['題目'], answers.map((a) => [a])), patch).positions[0]!;
  it('不去座號前綴（B2）', () => {
    expect(rowsOf(only(['1號方案', '2號方案', '2號方案', '3D列印社', 'D列印社'], { candidates: { 1: { mode: 'text' } } }))).toEqual([['2號方案', 2], ['1號方案', 1], ['3D列印社', 1], ['D列印社', 1]]);
    expect(rowsOf(only(['01 王小明', '王小明'], { candidates: { 1: { mode: 'text' } } }))).toHaveLength(2);
  });
  it('選項本身有逗號、頓號：不拆開，也不會被「限投一票」判成無效', () => {
    for (const long of ['同意，但要調整時間', '同意, 但要調整時間', '手機、平板都不帶']) {
      const p = only(['同意', long, long, '不同意']);
      expect(rowsOf(p)[0]).toEqual([long, 2]);
      expect(p.multiPick).toBe(0);
    }
  });
  it('真的選了好幾項：限投一票時無效，關掉後逐項計票', () => {
    const answers = ['甲案', '乙案', '甲案、乙案'];
    expect(only(answers)).toMatchObject({ multiPick: 1 });
    expect(rowsOf(only(answers, { voteRules: { ...DEFAULT_VOTE_RULES, oneVote: false } })).sort()).toEqual([['乙案', 2], ['甲案', 2]].sort());
  });
  it('Google 複選題的組合（半形逗號）也認得', () => {
    const read = textPickReader(['A, B', 'A, C', 'B, C']);
    expect(read('A, B').map((n) => n.text)).toEqual(['A', 'B']);
    expect(read('A, D').map((n) => n.text)).toEqual(['A, D']);
  });
});

describe('沒名單、老師沒改過模式：座號寫法併成同一人（使用者 2026-12-26 裁示）', () => {
  const only = (answers: string[], patch: Partial<StatsOpts> = {}, roster: RosterRow[] | null = null) => run(vote(['班長'], answers.map((a) => [a]), roster), patch).positions[0]!;
  it('去掉座號後正好等於別人填的名字就併票，結果跟著變', () => {
    const p = only(['01 王小明', '1、王小明', '王小明', '王小明', '李大華', '李大華', '李大華']);
    expect(p).toMatchObject({ mode: 'text', auto: true });
    expect(rowsOf(p)).toEqual([['王小明', 4], ['李大華', 3]]);
    expect(p.election.elected).toEqual(['王小明']);
    expect(p.multiPick).toBe(0);
  });
  it('沒有對應的名字就照原文顯示', () => {
    expect(rowsOf(only(['1、王小明', '1、王小明', '2、李大華']))).toEqual([['1、王小明', 2], ['2、李大華', 1]]);
    expect(rowsOf(only(['1號方案', '2號方案', '3D列印社']))).toHaveLength(3);
  });
  it('座號不同就不是同一個，不併（#377）', () => {
    expect(rowsOf(only(['1號方案', '2號方案', '方案']))).toHaveLength(3);
  });
  it('一格填兩人、其中一個帶座號，也認得出是兩人；同一人寫兩次只算一人', () => {
    expect(only(['01 王小明、李大華', '王小明', '李大華']).multiPick).toBe(1);
    expect(rowsOf(only(['01 王小明、王小明', '王小明']))).toEqual([[expect.any(String), 2]]);
  });
  it('老師選了「不是人名」、或有匯入名單，就不併', () => {
    const answers = ['01 甲案', '甲案'];
    expect(rowsOf(only(answers, { candidates: { 1: { mode: 'text' } } }))).toHaveLength(2);
    expect(rowsOf(only(answers, {}, ROSTER))).toHaveLength(2);
  });
  it('「自己打候選人」先列的答案是原文，直接套用不會讓任何票變無效', () => {
    const answers = ['01 王小明', '王小明'];
    const list = only(answers).answers.map((a) => a.name);
    expect(list).toHaveLength(2);
    expect(only(answers, { candidates: { 1: { mode: 'list', list } } }).tally.invalid).toBe(0);
  });
});

describe('自己打候選人', () => {
  const s = vote(['班遊地點'], [...times(15, '海邊'), ...times(12, '山上'), ...times(2, '海编'), ...times(1, '都可以')]);
  const pick = (list: string[], patch: Partial<StatsOpts> = {}) => run(s, { ...patch, candidates: { 1: { mode: 'list', list } } });

  it('不在清單上的算無效票，並說得出是哪些、幾張；計入票數不含無效票', () => {
    const p = pick(['海邊', '山上']).positions[0]!;
    expect(rowsOf(p)).toEqual([['海邊', 15], ['山上', 12]]);
    expect(p.tally.invalid).toBe(3);
    expect(p.tally.offList).toEqual([{ name: '海编', votes: 2 }, { name: '都可以', votes: 1 }]);
    expect(countedBallots(p.tally)).toBe(27);
  });
  it('面板用的作答清單照票數排，不受目前模式影響；清單上沒人投的也列出', () => {
    const p = pick(['海邊', '遊樂園']).positions[0]!;
    expect(p.answers.map((a) => [a.name, a.votes])).toEqual([['海邊', 15], ['山上', 12], ['海编', 2], ['都可以', 1]]);
    expect(rowsOf(p)).toEqual([['海邊', 15], ['遊樂園', 0]]);
  });
  it('清單項目本身有逗號時整格比對；拆開後有一段在清單上才算多項', () => {
    const read = listPickReader(['看海，吃海鮮', '爬山']);
    expect(read('看海，吃海鮮')).toHaveLength(1);
    expect(read('爬山、睡覺').map((n) => n.text)).toEqual(['爬山', '睡覺']);
    expect(read('睡覺、發呆').map((n) => n.text)).toEqual(['睡覺、發呆']);
  });
});

describe('「誰沒投」以外的規則不受模式影響', () => {
  it('自投照樣偵測、名額與抽籤照舊', () => {
    const s = vote(['班長'], [['填寫者0'], ['填寫者0'], ['乙'], ['乙']]);
    for (const c of [undefined, { 1: { mode: 'text' as const } }, { 1: { mode: 'list' as const, list: ['填寫者0', '乙'] } }]) {
      const v = run(s, { candidates: c });
      expect(v.issues.filter((i) => i.kind === 'self').map((i) => i.ballotIds)).toEqual([[0]]);
      expect(v.positions[0]!.election.tied).toHaveLength(2);
      expect(v.positions[0]!.election.draw?.seed).toBe('draw-test|1');
    }
  });
  it('兩題班規都是「贊成」最多，不提示「同一人當選多個職位」；選人的題目照提示', () => {
    const rules = vote(['手機', '午休'], times(3, '贊成', '贊成'), ROSTER);
    expect(multiElected(run(rules).positions)).toEqual([]);
    const people = times(3, '王小明', '王小明');
    expect(multiElected(run(vote(['班長', '副班長'], people, ROSTER)).positions)).toHaveLength(1);
    expect(multiElected(run(vote(['班長', '副班長'], people)).positions)).toHaveLength(1);
  });
});

describe('匯出檔用字', () => {
  const s = vote(['班長', '班遊地點'], [...times(3, '王小明', '海邊'), ...times(1, '李小華', '海编')], ROSTER);
  const v = run(s, { candidates: { 2: { mode: 'list', list: ['海邊', '山上'] } } });
  it('公告版：選人寫「當選」，其餘寫「最多票」；比例以計入票數為分母；明細寫出不在清單上的作答', () => {
    const doc = voteReport(s, v);
    const cards = doc.blocks.find((b) => b.type === 'winners');
    expect(cards?.type === 'winners' && cards.cards.map((c) => [c.label, c.name, c.note])).toEqual([['班長 當選', '王小明', '3 票 · 75%'], ['班遊地點 最多票', '海邊', '3 票 · 100%']]);
    const tags = doc.blocks.flatMap((b) => (b.type === 'bars' ? [b.rows[0]!.tag] : []));
    expect(tags).toEqual(['當選', '最多票']);
    const json = JSON.stringify(doc.blocks);
    expect(json).toContain('計入 3 票 · 未投 0 · 不在清單上 1（「海编」1）');
    expect(json).toContain('其餘 1 項 0 票');
    expect(json).toContain('其餘 1 位 0 票');
  });
  it('Excel：兩種題目都有時表頭兩個都寫，只有一種就寫那一種', () => {
    const head = (x: ReturnType<typeof run>, i: number) => voteSheets(x)[i]!.rows[0]!.map((c) => (typeof c === 'object' && c !== null && 'v' in c ? c.v : c));
    expect(head(v, 0)).toEqual(['職位', '當選／最多票', '抽籤']);
    expect(head(v, 1)).toEqual(['職位', '名次', '候選人', '票數']);
    const people = run(vote(['班長'], times(2, '王小明'), ROSTER));
    expect([head(people, 0)[1], head(people, 1)[2]]).toEqual(['當選', '姓名']);
  });
});
