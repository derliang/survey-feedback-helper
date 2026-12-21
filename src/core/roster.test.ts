import { describe, expect, it } from 'vitest';
import { buildRoster, compareRoster, matchPerson, rosterClassKey, type Student } from './roster';

const roster: Student[] = [
  { class: '301', seat: 1, name: '王小明' },
  { class: '301', seat: 2, name: '李小華' },
  { class: '301', seat: 3, name: '陳大文' },
  { class: '301', seat: 4, name: '林美玲' },
];

describe('buildRoster', () => {
  it('回報座號重複、同名、座號無效、姓名空白，其餘仍建立', () => {
    const { students, problems } = buildRoster([
      { class: '301', seat: 1, name: '王小明' },
      { class: '301', seat: 1, name: '李小華' },
      { class: '301', seat: 3, name: '王小明' },
      { class: '301', seat: 'x', name: '無座號' },
      { class: '301', seat: 5, name: '  ' },
    ]);
    expect(students).toHaveLength(3);
    expect(problems.map((p) => p.kind).sort()).toEqual(['badSeat', 'blankName', 'duplicateName', 'duplicateSeat']);
  });
  it('不同班可以有同座號', () => {
    expect(buildRoster([{ class: '301', seat: 1, name: 'A' }, { class: '302', seat: 1, name: 'B' }]).problems).toEqual([]);
  });
});

describe('matchPerson', () => {
  it('姓名對、座號對', () => {
    expect(matchPerson(roster, { name: '王小明', seat: '1' }).status).toBe('ok');
  });
  it('容忍姓名空白與全形、座號 01', () => {
    expect(matchPerson(roster, { name: ' 王 小明', seat: '０１' }).status).toBe('ok');
  });
  it('姓名對、座號不同 → seatMismatch，仍指向姓名那位', () => {
    const m = matchPerson(roster, { name: '李小華', seat: 3 });
    expect(m.status).toBe('seatMismatch');
    expect(m.student?.seat).toBe(2);
  });
  it('只填姓名沒填座號 → ok', () => {
    expect(matchPerson(roster, { name: '陳大文' }).status).toBe('ok');
  });
  it('姓名打錯一個字 → unknownName 並建議最接近的人', () => {
    const m = matchPerson(roster, { name: '王小民', seat: 1 });
    expect(m.status).toBe('unknownName');
    expect(m.suggestion?.name).toBe('王小明');
  });
  it('名單沒有的人（冒名）：沒有建議時 suggestion 為座號持有者', () => {
    const m = matchPerson(roster, { name: '張三豐', seat: 4 });
    expect(m.status).toBe('unknownName');
    expect(m.suggestion?.name).toBe('林美玲');
  });
  it('完全陌生且座號也不存在 → 無建議', () => {
    const m = matchPerson(roster, { name: '張三豐', seat: 40 });
    expect(m).toEqual({ status: 'unknownName', student: null, suggestion: null });
  });
  it('只有座號 → seatOnly；座號不存在 → unknownName', () => {
    expect(matchPerson(roster, { seat: 2 }).status).toBe('seatOnly');
    expect(matchPerson(roster, { seat: 9 }).status).toBe('unknownName');
  });
  it('都沒填 → blank', () => {
    expect(matchPerson(roster, {}).status).toBe('blank');
    expect(matchPerson(roster, { name: ' ', seat: '' }).status).toBe('blank');
  });
  it('混班同名：用座號或班級分辨，否則 ambiguous', () => {
    const mixed: Student[] = [
      { class: '301', seat: 1, name: '王小明' },
      { class: '302', seat: 5, name: '王小明' },
    ];
    expect(matchPerson(mixed, { name: '王小明' }).status).toBe('ambiguous');
    expect(matchPerson(mixed, { name: '王小明', seat: 5 }).student?.class).toBe('302');
    expect(matchPerson(mixed, { name: '王小明', class: '301' }).student?.seat).toBe(1);
  });
  it('空名單：任何人都是 unknownName', () => {
    expect(matchPerson([], { name: '王小明' }).status).toBe('unknownName');
  });
});

describe('compareRoster', () => {
  it('誰沒填、重複、冒名、座號對不上同時出現', () => {
    const r = compareRoster(roster, [
      { id: 0, person: { name: '王小明', seat: 1 } },
      { id: 1, person: { name: '王小明', seat: 1 } },
      { id: 2, person: { name: '李小華', seat: 9 } },
      { id: 3, person: { name: '路人甲', seat: 7 } },
      { id: 4, person: {} },
    ]);
    expect(r.missing.map((s) => s.name)).toEqual(['陳大文', '林美玲']);
    expect(r.duplicates).toEqual([{ student: roster[0], ids: [0, 1] }]);
    expect(r.seatMismatches.map((x) => x.id)).toEqual([2]);
    expect(r.unknown.map((x) => x.id)).toEqual([3]);
    expect(r.blank).toEqual([4]);
  });
  it('座號對不上的人仍算已填（不在 missing）', () => {
    const r = compareRoster(roster, [{ id: 'a', person: { name: '李小華', seat: 4 } }]);
    expect(r.missing.map((s) => s.name)).not.toContain('李小華');
  });
  it('空回覆：全班都沒填；空名單：沒有 missing', () => {
    expect(compareRoster(roster, []).missing).toHaveLength(4);
    expect(compareRoster([], [{ id: 1, person: { name: 'x' } }]).missing).toEqual([]);
  });
});

describe('compareRoster 的重複判斷（#147）', () => {
  const p = { class: '301', seat: 1, name: '王小明' };
  it('有分組（報告回饋）：同填寫者對不同被評者不算重複，同被評者才算', () => {
    const c = compareRoster(roster, [
      { id: 0, person: p, dupGroup: 'A' },
      { id: 1, person: p, dupGroup: 'B' },
      { id: 2, person: p, dupGroup: 'B' },
    ]);
    expect(c.duplicates).toHaveLength(1);
    expect(c.duplicates[0]!.ids).toEqual([1, 2]);
  });
  it('沒分組：同一位學生多份就算重複（原行為）', () => {
    const c = compareRoster(roster, [{ id: 0, person: p }, { id: 1, person: p }]);
    expect(c.duplicates).toHaveLength(1);
  });
});

describe('姓名欄座號＋姓名連寫（#207）', () => {
  const roster = [
    { class: '', seat: 1, name: '甲生' },
    { class: '', seat: 12, name: '乙生' },
  ];
  it('「12乙生」對到 12 號乙生，重複也能抓到', () => {
    expect(matchPerson(roster, { name: '12乙生' }).status).toBe('ok');
    expect(matchPerson(roster, { name: '12 乙生' }).student?.seat).toBe(12);
    expect(matchPerson(roster, { name: '5號乙生' }).status).toBe('seatMismatch');
    const c = compareRoster(roster, [
      { id: 0, person: { name: '12乙生' } },
      { id: 1, person: { name: '12乙生' } },
      { id: 2, person: { name: '1甲生' } },
    ]);
    expect(c.unknown).toHaveLength(0);
    expect(c.duplicates).toHaveLength(1);
    expect(c.missing).toHaveLength(0);
  });
});

describe('班級寫法不同與名單沒填班級（Issue #244）', () => {
  it('「301班」「三年一班」「3年1班」都對得到 301', () => {
    for (const cls of ['301', '301班', '三年一班', '3年1班', '３年１班']) {
      expect(matchPerson(roster, { class: cls, name: '王小明' }).status).toBe('ok');
    }
    expect(rosterClassKey('三年十二班')).toBe('312');
    expect(rosterClassKey('高二甲班')).toBe('高二甲');
  });
  it('名單沒填班級（同班貼上）時不用班級過濾', () => {
    const noClass = roster.map((s) => ({ ...s, class: '' }));
    expect(matchPerson(noClass, { class: '301', name: '李小華', seat: 2 }).status).toBe('ok');
  });
  it('問卷班級不在名單上：退回全名單比對，標 classMismatch 請老師確認', () => {
    const m = matchPerson(roster, { class: '302', name: '陳大文' });
    expect(m.status).toBe('classMismatch');
    expect(m.student?.seat).toBe(3);
    const c = compareRoster(roster, [{ id: 0, person: { class: '302', name: '陳大文' } }]);
    expect(c.classMismatches.map((x) => x.id)).toEqual([0]);
    expect(c.missing.map((s) => s.name)).not.toContain('陳大文');
    // 班級對不上又只有座號：分不出是誰
    expect(matchPerson(roster, { class: '302', seat: 3 }).status).toBe('unknownName');
  });
  it('名單有填班級、問卷班級也在名單上：照舊只在該班比對', () => {
    const two: Student[] = [...roster, { class: '302', seat: 1, name: '張三' }];
    expect(matchPerson(two, { class: '301', name: '張三' }).status).toBe('unknownName');
  });
});

describe('班級寫法正規化（Issue #366）', () => {
  it('名單混寫「301」「301班」：當成同一班，顯示用最常見的寫法', () => {
    const { students, problems } = buildRoster([
      { class: '301', seat: 1, name: '甲' },
      { class: '301', seat: 2, name: '乙' },
      { class: '301班', seat: 3, name: '丙' },
      { class: '301班', seat: 1, name: '丁' },
    ]);
    expect(students.map((s) => s.class)).toEqual(['301', '301', '301', '301']);
    expect(problems.some((p) => p.kind === 'duplicateSeat')).toBe(true);
  });
  it('被評者鍵：301、301班、三年一班、全形數字是同一人', async () => {
    const { personKey } = await import('./check');
    const keys = ['301', '301班', '３０１', '三年一班'].map((c) => personKey({ class: c, name: '王小明' }));
    expect(new Set(keys).size).toBe(1);
  });
  it('互評被評者班級寫法不一，同一人只算一位', async () => {
    const { summarizeFeedback } = await import('./feedback');
    const rec = (id: number, rater: string, cls: string, s: number) => ({ id, rater: { name: rater }, target: { class: cls, name: '王小明' }, scores: { a: s } });
    const r = summarizeFeedback([rec(0, '甲', '301', 4), rec(1, '乙', '301班', 2)], [{ id: 'a', label: 'A' }], { scale: { min: 1, max: 5 } });
    expect(r.targets).toHaveLength(1);
    expect(r.targets[0]?.items[0]?.mean).toBe(3);
  });
});
