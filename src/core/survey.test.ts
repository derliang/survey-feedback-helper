import { describe, expect, it } from 'vitest';
import { binDistribution, crossTab, groupMeans, splitMulti, summarizeChoice, summarizeLikert, summarizeOpen } from './survey';

describe('splitMulti', () => {
  it('無清單時依逗號（全形、頓號）拆並去重', () => {
    expect(splitMulti('A, B，C、A').selected).toEqual(['A', 'B', 'C']);
  });
  it('有清單時選項含逗號也拆得對；清單外歸 others', () => {
    const opts = ['看電影, 看影集', '運動', '閱讀'];
    expect(splitMulti('運動, 看電影, 看影集, 彈吉他', opts)).toEqual({ selected: ['看電影, 看影集', '運動'], others: ['彈吉他'] });
  });
  it('空白與 null', () => {
    expect(splitMulti('')).toEqual({ selected: [], others: [] });
    expect(splitMulti(null, ['a'])).toEqual({ selected: [], others: [] });
  });
});

describe('summarizeChoice', () => {
  it('單選：計次、比例、空白；依次數排序', () => {
    const r = summarizeChoice(['A', 'B', 'A', '', null, ' A ']);
    expect(r.answered).toBe(4);
    expect(r.blank).toBe(2);
    expect(r.counts).toEqual([{ option: 'A', count: 3, share: 0.75 }, { option: 'B', count: 1, share: 0.25 }]);
  });
  it('給選項清單：順序依清單、0 人也列、清單外歸其他（容忍全半形）', () => {
    const r = summarizeChoice(['甲', '乙', '丙丙', 'ｂ'], { options: ['甲', '乙', 'B', '丁'] });
    expect(r.counts.map((c) => [c.option, c.count])).toEqual([['甲', 1], ['乙', 1], ['B', 1], ['丁', 0]]);
    expect(r.others).toEqual([{ text: '丙丙', count: 1 }]);
  });
  it('複選：比例總和可超過 1', () => {
    const r = summarizeChoice(['A, B', 'A', 'B, C'], { multi: true, options: ['A', 'B', 'C'] });
    expect(r.counts.map((c) => c.count)).toEqual([2, 2, 1]);
    expect(r.counts.reduce((s, c) => s + c.share, 0)).toBeGreaterThan(1);
  });
  it('空資料', () => {
    expect(summarizeChoice([])).toEqual({ answered: 0, blank: 0, counts: [], others: [] });
    expect(summarizeChoice([''], { options: ['a'] }).counts).toEqual([{ option: 'a', count: 0, share: 0 }]);
  });
});

describe('summarizeLikert（0～10）', () => {
  it('平均、中位數、標準差、分布', () => {
    const r = summarizeLikert([8, 9, 10, 10, 7]);
    expect(r.n).toBe(5);
    expect(r.mean).toBeCloseTo(8.8);
    expect(r.median).toBe(9);
    expect(r.sd).toBeCloseTo(1.2, 1);
    expect(r.distribution).toHaveLength(11);
    expect(r.distribution[10]).toBe(2);
    expect(r.min).toBe(7);
    expect(r.max).toBe(10);
  });
  it('偶數筆中位數取中間兩數平均', () => {
    expect(summarizeLikert([1, 2, 3, 4]).median).toBe(2.5);
  });
  it('壞資料不計入：非數字、超出範圍、極端值；空白另計', () => {
    const r = summarizeLikert(['八', 11, -1, 1e9, '', null, '7', 5]);
    expect(r).toMatchObject({ n: 2, invalid: 4, blank: 2 });
    expect(r.mean).toBe(6);
  });
  it('全空與全壞 → mean 為 null 不是 NaN', () => {
    expect(summarizeLikert([])).toMatchObject({ n: 0, mean: null, median: null, sd: null });
    expect(summarizeLikert(['x'])).toMatchObject({ n: 0, mean: null, invalid: 1 });
  });
  it('小數計入平均但不進整數分布；單筆標準差為 0', () => {
    const r = summarizeLikert([7.5]);
    expect(r.mean).toBe(7.5);
    expect(r.distribution.every((x) => x === 0)).toBe(true);
    expect(r.sd).toBe(0);
  });
  it('自訂量表 1～5', () => {
    const r = summarizeLikert([1, 5, 6], { min: 1, max: 5 });
    expect(r.distribution).toEqual([1, 0, 0, 0, 1]);
    expect(r.invalid).toBe(1);
  });
});

describe('summarizeOpen / crossTab', () => {
  it('開放題保留列索引並略過空白', () => {
    expect(summarizeOpen(['很好', '', '  ', '加油'])).toEqual({ answers: [{ row: 0, text: '很好' }, { row: 3, text: '加油' }], blank: 2 });
  });
  it('交叉分析：缺任一題者略過', () => {
    const r = crossTab(['男', '女', '男', '', '女'], ['同意', '同意', '不同意', '同意', null]);
    expect(r.rowLabels).toEqual(['男', '女']);
    expect(r.colLabels).toEqual(['同意', '不同意']);
    expect(r.counts).toEqual([[1, 1], [1, 0]]);
    expect(r.skipped).toBe(2);
  });
  it('長度不同以較短者為準；空輸入', () => {
    expect(crossTab(['a', 'b'], ['x']).counts).toEqual([[1]]);
    expect(crossTab([], [])).toEqual({ rowLabels: [], colLabels: [], counts: [], skipped: 0 });
  });
});

describe('groupMeans（交叉分析：各組平均）', () => {
  const g = ['甲', '乙', '甲', '乙', '', '甲'];
  const q1 = [5, 3, 4, 1, 5, 3];
  const q2 = [1, 2, null, 4, 5, ''];
  it('依分組算各題平均與人數，空白分組不計', () => {
    const r = groupMeans(g, [q1, q2], { min: 1, max: 5 });
    expect(r.groupLabels).toEqual(['甲', '乙']);
    expect(r.sizes).toEqual([3, 2]);
    expect(r.skipped).toBe(1);
    expect(r.means[0]).toEqual([4, 1]);
    expect(r.means[1]).toEqual([2, 3]);
    expect(r.counts[0]).toEqual([3, 1]);
  });
  it('某組沒人答某題時為 null', () => {
    const r = groupMeans(['甲', '乙'], [[4, null]], { min: 1, max: 5 });
    expect(r.means).toEqual([[4], [null]]);
    expect(r.counts[1]).toEqual([0]);
  });
});

describe('單選答案正規化（Issue #260）', () => {
  it('只差全半形、大小寫、空白的答案併成同一項，顯示第一次出現的原文', () => {
    const r = summarizeChoice([' A', 'a', 'Ａ', 'B']);
    expect(r.counts.map((c) => [c.option, c.count])).toEqual([['A', 3], ['B', 1]]);
  });
  it('標點不同仍是不同選項', () => {
    expect(summarizeChoice(['A-', 'A']).counts).toHaveLength(2);
  });
});

describe('binDistribution（Issue #246）', () => {
  it('0～100 分成 10 級，最後一級含 100', () => {
    const dist = Array<number>(101).fill(0);
    dist[0] = 1;
    dist[85] = 2;
    dist[100] = 3;
    const b = binDistribution(dist, 0);
    expect(b).toHaveLength(10);
    expect(b[0]).toEqual({ from: 0, to: 9, count: 1 });
    expect(b[8]).toEqual({ from: 80, to: 89, count: 2 });
    expect(b[9]).toEqual({ from: 90, to: 100, count: 3 });
    expect(binDistribution([], 0)).toEqual([]);
  });
});

describe('文字標籤的量表（Issue #258）', () => {
  it('1～5 分認得常用標籤組，換成分數算平均', () => {
    const r = summarizeLikert(['非常同意', '同意', '5', '普通'], { min: 1, max: 5 });
    expect(r).toMatchObject({ n: 4, invalid: 0 });
    expect(r.mean).toBe(4.25);
    expect(summarizeLikert(['非常滿意', '不滿意'], { min: 1, max: 5 }).mean).toBe(3.5);
  });
  it('老師自訂標籤優先；「8分」這類寫法仍算無效', () => {
    const labels = [{ value: 1, label: '差' }, { value: 5, label: '好' }];
    expect(summarizeLikert(['好', '差'], { min: 1, max: 5 }, labels).mean).toBe(3);
    expect(summarizeLikert(['8分'], { min: 0, max: 10 }).invalid).toBe(1);
  });
  it('選擇題的選項全是同一組標籤時依標籤順序排列', () => {
    const r = summarizeChoice(['同意', '同意', '同意', '非常同意', '不同意', '普通']);
    expect(r.counts.map((c) => c.option)).toEqual(['非常同意', '同意', '普通', '不同意']);
  });
});

describe('量表反向計分（Issue #365）', () => {
  it('reversed：分數換成 min+max−分數 再統計，分布跟著換', () => {
    const x = summarizeLikert([1, 2, 2, 5, null], { min: 1, max: 5 }, null, true);
    expect(x.mean).toBe(3.5);
    expect(x.distribution).toEqual([1, 0, 0, 2, 1]);
    expect(x.blank).toBe(1);
  });
  it('交叉分析的各組平均也照反向題換算', () => {
    const g = groupMeans(['甲', '甲', '乙'], [[1, 2, 5], [1, 2, 5]], { min: 1, max: 5 }, null, [true, false]);
    expect(g.means).toEqual([[4.5, 1.5], [1, 5]]);
  });
});
