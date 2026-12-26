import { describe, expect, it } from 'vitest';
import { tableFromCsv } from '../core';
import {
  type CourseState,
  cannotRun,
  capacityFromTable,
  courseApplicants,
  courseIssues,
  courseList,
  courseNames,
  emptyCourseState,
  includedCount,
  outsideIds,
  mergeSuggestions,
  moveTo,
  parseCourse,
  personLabel,
  resultStale,
  runAllocation,
  serializeCourse,
  stampTaipei,
} from './course-app';
import { hitSheets, listSheets, pendingSheets } from './course-out';
import { analyzeColumns, applySavedMapping, assignRanks, detectScale, gridGroup, inferKind, mappingProblems, movePref, prefColumns, toSavedMapping, withRank, withRole } from './columns';
import type { Session } from './store';

// 全部是虛構資料
const CSV = [
  '座號,姓名,第三志願,第一志願,第二志願',
  '1,甲,丙課,甲課,乙課',
  '2,乙,丙課,甲課,乙課',
  '3,丙,乙課,甲課,丙課',
  '4,丁,,,',
  '5,戊,甲課,乙課,丙課',
  '6,己,丙 課,乙課,甲課',
].join('\n');

function session(extra: Partial<Session> = {}): Session {
  const table = tableFromCsv(CSV);
  const cols = analyzeColumns(table);
  return {
    fileName: 't.csv', sourceLabel: 'Excel 檔', name: '選課', table, cols, kind: 'course', kindReason: '', kindConfirmed: true,
    scale: detectScale(table, cols), scaleConfirmed: true, sheetPool: null, mappingConfirmed: true, recognition: null, surveyId: 's1', previousRows: null,
    rosterRows: null, rosterMixed: false, rosterSkipped: false, rosterName: '', resolutions: {}, excluded: [], titleMerges: {}, checkHandled: [], course: emptyCourseState(),
    demo: false, ...extra,
  };
}

const withCaps = (c: CourseState, caps: Record<string, string>, min: Record<string, string> = {}): CourseState => ({ ...c, capacity: caps, minSize: min });

describe('志願欄對應', () => {
  it('欄名猜順序：第一、第二、第三志願，不是欄位出現的順序', () => {
    const cols = analyzeColumns(tableFromCsv(CSV));
    expect(prefColumns(cols).map((c) => c.header)).toEqual(['第一志願', '第二志願', '第三志願']);
    expect(cols.filter((c) => c.role === 'preference').every((c) => c.confirm)).toBe(true);
    expect(inferKind(cols).kind).toBe('course');
  });

  it('沒有志願欄或沒有姓名座號時擋下', () => {
    const cols = analyzeColumns(tableFromCsv(CSV));
    expect(mappingProblems('course', cols)).toEqual([]);
    expect(mappingProblems('course', cols.map((c) => (c.role === 'preference' ? { ...c, role: 'ignore' as const } : c)))).toHaveLength(1);
    expect(mappingProblems('course', cols.map((c) => (c.role === 'respondentName' || c.role === 'respondentSeat' ? { ...c, role: 'ignore' as const } : c)))).toHaveLength(1);
  });

  it('withRole／withRank／movePref：順序一律保持 1、2、3…，換順位會和原本佔用的欄對調', () => {
    let cols = analyzeColumns(tableFromCsv(CSV));
    cols = movePref(cols, 2, -1); // 第三志願欄（索引 2）上移
    expect(prefColumns(cols).map((c) => c.header)).toEqual(['第一志願', '第三志願', '第二志願']);
    cols = withRank(cols, 2, 1); // 第三志願欄指定成 1，原本的 1 對調
    expect(prefColumns(cols).map((c) => [c.header, c.rank])).toEqual([['第三志願', 1], ['第一志願', 2], ['第二志願', 3]]);
    cols = withRole(cols, 2, 'ignore'); // 離開志願後補齊
    expect(prefColumns(cols).map((c) => [c.header, c.rank])).toEqual([['第一志願', 1], ['第二志願', 2]]);
    cols = withRole(cols, 0, 'preference'); // 新增志願欄接在最後
    expect(prefColumns(cols).at(-1)?.index).toBe(0);
    expect(prefColumns(cols).at(-1)?.rank).toBe(3);
  });

  it('存檔對應的順序就是志願順序，讀回來順序不變', () => {
    const table = tableFromCsv(CSV);
    const cols = movePref(analyzeColumns(table), 2, -1);
    const saved = toSavedMapping(cols);
    expect(saved.preference).toEqual(['第一志願', '第三志願', '第二志願']);
    expect(prefColumns(applySavedMapping(table, saved)).map((c) => c.header)).toEqual(['第一志願', '第三志願', '第二志願']);
  });

  it('assignRanks：猜不到的欄接在後面，不重複', () => {
    const table = tableFromCsv('姓名,志願 A,志願 B\n甲,x,y');
    const cols = assignRanks(analyzeColumns(table));
    expect(prefColumns(cols).map((c) => c.rank)).toEqual([1, 2]);
  });

  it('單選方格：同一題的志願欄合併成一組，同題但沒當志願的欄列為對不上', () => {
    const table = tableFromCsv('姓名,志願選課 [第一志願],志願選課 [第二志願],志願選課 [備註]\n甲,a,b,c');
    const cols = analyzeColumns(table).map((c) => (c.header.includes('備註') ? { ...c, role: 'ignore' as const } : c));
    const g = gridGroup(cols);
    expect(g?.question).toBe('志願選課');
    expect(g?.members.map((m) => m.header)).toEqual(['志願選課 [第一志願]', '志願選課 [第二志願]']);
    expect(g?.unmatched.map((m) => m.header)).toEqual(['志願選課 [備註]']);
    expect(gridGroup(analyzeColumns(tableFromCsv(CSV)))).toBeNull();
  });
});

describe('名額與分配的資料接線', () => {
  it('課程名相近的選項建議合併，按「合併」後課程數減少，按「不合併」後不再提示', () => {
    const s = session();
    const c0 = emptyCourseState();
    expect(mergeSuggestions(s, c0)).toEqual([{ option: '丙 課', into: '丙課' }]);
    expect(courseNames(s, c0)).toHaveLength(4);
    const merged = { ...c0, merges: { '丙 課': '丙課' } };
    expect(mergeSuggestions(s, merged)).toEqual([]);
    expect(courseNames(s, merged)).toHaveLength(3);
    expect(mergeSuggestions(s, { ...c0, declined: ['丙 課'] })).toEqual([]);
  });

  it('填答者依座號排序，排除的列不算，志願套用合併', () => {
    const s = session({ excluded: [0] });
    const c = { ...emptyCourseState(), merges: { '丙 課': '丙課' }, priority: ['5'] };
    const { list, people } = courseApplicants(s, c);
    expect(list.map((a) => a.id)).toEqual(['1', '2', '3', '4', '5']);
    expect(personLabel(people.get('5'))).toBe('06 己');
    expect(list.find((a) => a.id === '5')?.prefs).toEqual(['乙課', '甲課', '丙課']);
    expect(list.find((a) => a.id === '5')?.priority).toBe(true);
    expect(list.find((a) => a.id === '3')?.prefs).toEqual([]);
  });

  it('提示：名額沒填、全 0、最少大於名額、總名額不足', () => {
    const s = session();
    const c = { ...emptyCourseState(), merges: { '丙 課': '丙課' } };
    expect(cannotRun(courseIssues(s, c))).toContain('未設定名額');
    expect(cannotRun(courseIssues(s, withCaps(c, { 甲課: '0', 乙課: '0', 丙課: '0' })))).toContain('都是 0');
    expect(cannotRun(courseIssues(s, withCaps(c, { 甲課: '2', 乙課: '2', 丙課: '1' }, { 丙課: '3' })))).toContain('最少開班');
    const ok = courseIssues(s, withCaps(c, { 甲課: '2', 乙課: '2', 丙課: '1' }));
    expect(cannotRun(ok)).toBeNull();
    expect(ok.shortfall).toBe(1);
    expect(courseList(s, withCaps(c, { 甲課: '2', 乙課: '2', 丙課: '1' }, { 乙課: '2' })).find((x) => x.name === '乙課')?.minSize).toBe(2);
  });

  it('分配：同資料同抽籤編號結果相同；名額限制；手動移動不改原結果', () => {
    const s = session();
    const c = runAllocation(s, withCaps({ ...emptyCourseState(), seed: 'seed-1', merges: { '丙 課': '丙課' } }, { 甲課: '2', 乙課: '2', 丙課: '1' }));
    const again = runAllocation(s, c);
    expect(again.result).toEqual(c.result);
    const filled = (name: string) => c.result!.filter((a) => a.course === name).length;
    expect(filled('甲課')).toBeLessThanOrEqual(2);
    expect(filled('乙課')).toBeLessThanOrEqual(2);
    expect(filled('丙課')).toBeLessThanOrEqual(1);
    expect(c.result!.find((a) => a.id === '3')?.reason).toBe('noPrefs');
    expect(resultStale(s, c)).toBe(false);
    expect(resultStale(session({ excluded: [1] }), c)).toBe(true);
    // Issue #119：名額、優先名單變動要被偵測；最少人數不影響；重新分配後恢復
    expect(resultStale(s, { ...c, capacity: { ...c.capacity, 甲課: '1' } })).toBe(true);
    expect(resultStale(s, { ...c, priority: ['0'] })).toBe(true);
    expect(resultStale(s, { ...c, minSize: { 甲課: '5' } })).toBe(false);
    expect(resultStale(s, runAllocation(s, { ...c, capacity: { ...c.capacity, 甲課: '1' } }))).toBe(false);
    expect(resultStale(s, { ...c, basis: null })).toBe(false);
    const moved = moveTo(s, c, '3', '甲課');
    expect(moved.result!.find((a) => a.id === '3')).toMatchObject({ course: '甲課', manual: true });
    expect(c.result!.find((a) => a.id === '3')?.course).toBeNull();
  });

  it('存檔：序列化後讀回一樣；壞檔欄位退回預設', () => {
    const c = runAllocation(session(), withCaps({ ...emptyCourseState(), seed: 'x', priority: ['1'], fixed: true }, { 甲課: '3', 乙課: '3', 丙課: '3', '丙 課': '1' }));
    expect(parseCourse(serializeCourse(c))).toEqual(c);
    const bad = parseCourse('{"capacity":{"a":1},"result":"x","seed":""}');
    expect(bad.capacity).toEqual({});
    expect(bad.result).toBeNull();
    expect(bad.seed).not.toBe('');
  });

  it('台北時間格式', () => {
    expect(stampTaipei('2026-11-01T06:20:00.000Z')).toBe('2026/11/01 14:20');
    expect(stampTaipei(null)).toBe('');
  });
});

describe('選課分組輸出', () => {
  const s = session();
  const c = runAllocation(s, withCaps({ ...emptyCourseState(), seed: 's9', merges: { '丙 課': '丙課' } }, { 甲課: '2', 乙課: '2', 丙課: '1' }, { 丙課: '1' }));
  const s2 = { ...s, course: c };

  it('分組名單：總表加每課一張加分配紀錄', () => {
    const sheets = listSheets(s2);
    expect(sheets.map((x) => x.name).sort()).toEqual(['總表', '甲課', '乙課', '丙課', '分配紀錄'].sort());
    expect(sheets[0]!.rows).toHaveLength(3 + 6);
    const seed = sheets.at(-1)!.rows.find((r) => r[0] === '抽籤編號');
    expect(seed?.[1]).toBe('s9');
  });

  it('分組名單列印版面（5.45 E）：直式、三列抬頭、簽到欄、頁尾抽籤編號與頁次', async () => {
    const sheets = listSheets(s2, new Date(2026, 11, 24));
    const one = sheets.find((x) => x.name === '甲課')!;
    expect(one.rows.slice(0, 3).map((r) => (r[0] as { v: string }).v)).toEqual([expect.stringContaining(' · 分組名單'), expect.stringMatching(/^甲課（\d+／\d+ 人）$/), '指導老師：＿＿＿＿　上課地點：＿＿＿＿']);
    expect(one.rows[3]!.map((h) => (h as { v: string }).v)).toEqual(['座號', '姓名', '第幾志願', '簽到／備註']);
    expect([one.portrait, one.printTitleRows, one.footerLeft]).toEqual([true, [4, 4], '抽籤編號 s9 · 2026/12/24']);
    expect(sheets[0]!.printTitleRows).toEqual([3, 3]);
    const { buildXlsx } = await import('../export/xlsx');
    const { strFromU8, unzipSync } = await import('fflate');
    const xml = strFromU8(unzipSync(buildXlsx([one]))['xl/worksheets/sheet1.xml']!);
    expect(xml).toContain('orientation="portrait"');
    expect(xml).toContain('<headerFooter><oddFooter>&amp;L抽籤編號 s9 · 2026/12/24&amp;R第 &amp;P／&amp;N 頁</oddFooter></headerFooter>');
  });

  it('待安排：沒分到的人與原因', () => {
    const [sheet] = pendingSheets(s2);
    const pending = c.result!.filter((a) => a.course === null);
    expect(sheet!.rows).toHaveLength(1 + pending.length);
    expect(JSON.stringify(sheet!.rows)).toContain('沒填志願');
  });

  it('命中統計：第幾志願人數加待安排等於總人數', () => {
    const [hit, per] = hitSheets(s2);
    const nums = hit!.rows.slice(1, -1).map((r) => r[1] as number);
    expect(nums.reduce((a, b) => a + b, 0)).toBe(6);
    expect(JSON.stringify(per!.rows[0])).toContain('最少開班');
  });
});

describe('名單外填答者（納入）', () => {
  // 名單只有座號 1～5，己（6 號）不在名單上
  const rosterRows = [1, 2, 3, 4, 5].map((n, i) => ({ class: '', seat: String(n), name: '甲乙丙丁戊'[i]! }));

  it('有名單時，名單外的人預設不進分配；按納入後才算', () => {
    const s = session({ rosterRows });
    const c = emptyCourseState();
    expect(courseApplicants(s, c).list).toHaveLength(5);
    expect(outsideIds(s, c).size).toBe(1);
    const c2 = { ...c, included: [...outsideIds(s, c)] };
    expect(courseApplicants(s, c2).list).toHaveLength(6);
    expect(includedCount(s, c2)).toBe(1);
    expect(outsideIds(s, c2).size).toBe(0);
  });

  it('沒有名單時不影響原有行為；included 會存檔與讀回', () => {
    const s = session();
    expect(courseApplicants(s, emptyCourseState()).list).toHaveLength(6);
    const back = parseCourse(serializeCourse({ ...emptyCourseState(), included: ['5'] }));
    expect(back.included).toEqual(['5']);
    expect(parseCourse('{}').included).toEqual([]);
  });
});

describe('#321 同一次繪製只掃一次回覆表', () => {
  it('courseApplicants 依用到的欄位記住結果；摘要、是否過期、問題檢查共用同一份', async () => {
    const { applicantStats, courseSummary } = await import('./course-app');
    const s = session();
    let c = withCaps(emptyCourseState(), { 甲課: '2', 乙課: '2', 丙課: '2' });
    c = runAllocation(s, c);
    const before = applicantStats.computed;
    courseApplicants(s, c);
    courseSummary(s, c);
    resultStale(s, c);
    courseIssues(s, c);
    moveTo(s, c, '0', null);
    expect(applicantStats.computed - before).toBeLessThanOrEqual(1);
    // 拖曳移動學生只改 result：不用重掃
    const moved = moveTo(s, c, '0', null);
    const n = applicantStats.computed;
    courseApplicants(s, moved);
    expect(applicantStats.computed).toBe(n);
    // 改了排除的列、優先名單：要重算，結果正確
    const s2 = { ...s, excluded: [0] };
    expect(courseApplicants(s2, c).list.map((a) => a.id)).not.toContain('0');
    expect(courseApplicants(s, { ...c, priority: ['1'] }).list.find((a) => a.id === '1')?.priority).toBe(true);
    s.resolutions = { 1: 'accept' }; // 測試會直接改欄位：換了參照就要重算
    const m = applicantStats.computed;
    courseApplicants(s, c);
    expect(applicantStats.computed).toBe(m + 1);
  });
});

describe('匯入名額檔（Issue #368）', () => {
  const names = ['文學與電影', '程式設計入門', '創意寫作'];
  it('兩欄或三欄（課程、名額、最少開班人數）：比對課程名稱帶入名額與最少人數', () => {
    const t = tableFromCsv('\ufeff課程名稱,名額,最少開班人數\n文學與電影,18,8\n程式設計入門 ,14,\n創意寫作,15,10\n');
    const r = capacityFromTable(t, names)!;
    expect(r.capacity).toEqual({ 文學與電影: '18', 程式設計入門: '14', 創意寫作: '15' });
    expect(r.minSize).toEqual({ 文學與電影: '8', 創意寫作: '10' });
    expect(r.unmatched).toEqual([]);
    expect(r.missing).toEqual([]);
  });
  it('對不上的課程列出來；名額檔沒寫到的課程也列出來；名額不是整數的列不帶入', () => {
    const t = tableFromCsv('課程,名額\n文學與電影,18\n天文觀測,20\n程式設計入門,十四\n');
    const r = capacityFromTable(t, names)!;
    expect(r.capacity).toEqual({ 文學與電影: '18' });
    expect(r.unmatched).toEqual(['天文觀測']);
    expect(r.bad).toEqual(['程式設計入門']);
    expect(r.missing).toEqual(['程式設計入門', '創意寫作']);
  });
  it('寫法相近（全形、少個字）也對得上，但列出來請老師確認', () => {
    const t = tableFromCsv('課程,名額\n文學與電影課,18\n');
    const r = capacityFromTable(t, names)!;
    expect(r.capacity).toEqual({ 文學與電影: '18' });
    expect(r.fuzzy).toEqual([{ from: '文學與電影課', to: '文學與電影' }]);
  });
  it('找不到課程欄或名額欄 → null', () => {
    expect(capacityFromTable(tableFromCsv('甲,乙\n丙,丁\n'), names)).toBeNull();
  });
});
describe('匯入名額檔：沒有欄名（Issue #368）', () => {
  it('第一列就是資料時也讀得到', () => {
    const r = capacityFromTable(tableFromCsv('文學與電影,18,8\n創意寫作,15,10\n'), ['文學與電影', '創意寫作'])!;
    expect(r.capacity).toEqual({ 文學與電影: '18', 創意寫作: '15' });
    expect(r.minSize).toEqual({ 文學與電影: '8', 創意寫作: '10' });
  });
});

describe('匯入名額檔：同一門課寫了兩次（#442）', () => {
  const names = ['微積分', '攝影社'];
  it('第一列打錯、第二列正確：帶入第二列，並說寫了兩次，不說對不上', () => {
    const r = capacityFromTable(tableFromCsv('課程,名額,最少\n微積分,-3,1\n天文觀測,10,\n微積分,9,2\n攝影社,12,\n'), names)!;
    expect(r.capacity).toEqual({ 微積分: '9', 攝影社: '12' });
    expect(r.minSize).toEqual({ 微積分: '2' });
    expect(r.repeated).toEqual(['微積分']);
    expect(r.unmatched).toEqual(['天文觀測']);
    expect(r.bad).toEqual([]);
    expect(r.missing).toEqual([]);
  });
  it('兩列都讀得成整數：用第一列；都讀不成：列為不是整數', () => {
    const r = capacityFromTable(tableFromCsv('課程,名額\n微積分,8\n微積分,9\n攝影社,十\n攝影社,x\n'), names)!;
    expect(r.capacity).toEqual({ 微積分: '8' });
    expect(r.repeated).toEqual(['微積分', '攝影社']);
    expect(r.bad).toEqual(['攝影社']);
  });
});
