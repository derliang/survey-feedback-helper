import { describe, expect, it } from 'vitest';
import { tableFromCsv } from '../core';
import { consecutiveDrops, summaryFromTable, trendOf } from './trend';
import { analyzeColumns, detectScale, withRole } from './columns';
import { defaultStatsOpts, runFeedback } from './analysis';
import { linesSvg } from '../ui/chart-svg';

// 全部是虛構資料
const wave = (a: number, b: number): string =>
  ['我的名字,被回饋者姓名,簡報內容,台風', `王大明,林雅婷,${a},${b}`, `陳家豪,林雅婷,${a},${b}`, `林雅婷,王大明,${a},${b}`, `陳家豪,王大明,${a},${b}`].join('\n');

describe('歷次趨勢接線', () => {
  it('另一份報告回饋檔可自動算出彙整，非報告回饋型回 null', () => {
    expect(summaryFromTable(tableFromCsv(wave(8, 9)))).not.toBeNull();
    expect(summaryFromTable(tableFromCsv('代號,意見\n甲,好\n乙,不好'))).toBeNull();
  });

  it('目前問卷放最後；連續下降會被挑出來', () => {
    const w1 = summaryFromTable(tableFromCsv(wave(9, 9)))!;
    const w2 = summaryFromTable(tableFromCsv(wave(8, 9)))!;
    const w3 = summaryFromTable(tableFromCsv(wave(6, 9)))!;
    const t = trendOf([{ id: '1', label: '第一次', summary: w1 }, { id: '2', label: '第二次', summary: w2 }, { id: '3', label: '壞檔', summary: null }], { label: '這次', summary: w3 });
    expect(t.labels).toEqual(['第一次', '第二次', '這次']);
    expect(consecutiveDrops(t).map((d) => d.label)).toEqual(['簡報內容']);
    expect(t.items.find((i) => i.label === '台風')?.direction).toBe('flat');
  });

  it('折線圖在線尾標題名與分數', () => {
    const svg = linesSvg([{ label: '內容', values: [9, 8, 6] }], ['a', 'b', 'c'], { title: '圖', max: 10 });
    expect(svg).toContain('內容 6');
    expect(svg).toContain('aria-label="圖"');
  });
});

describe('較早問卷沿用目前欄位對應（Issue #222）', () => {
  // 「內容完整」欄混入文字雜訊，自動判斷不會當評分；目前問卷已手動改為評分
  const noisy = ['我的名字,被回饋者姓名,台風,內容完整', '甲,丙,6,5', '乙,丙,7,6', '丁,丙,5,abc', '甲,戊,6,7', '乙,戊,7,xx', '丁,戊,8,6'].join('\n');
  it('同題名欄位沿用目前問卷的題型', () => {
    const t = tableFromCsv(noisy);
    const cur = analyzeColumns(t);
    const fixed = withRole(cur, cur.find((c) => c.header === '內容完整')!.index, 'score');
    const withRef = summaryFromTable(t, { cols: fixed, scale: { min: 0, max: 10 } })!;
    expect(withRef.items.map((i) => i.label)).toContain('內容完整');
    expect(summaryFromTable(t)?.items.map((i) => i.label) ?? []).not.toContain('內容完整');
  });
});

describe('較早問卷套用目前的反向題與去極端值（#278）', () => {
  it('同一份檔當較早一次，班均與目前一致', () => {
    const csv = ['我的名字,被回饋者姓名,我覺得很緊張,台風', '王大明,林雅婷,2,4', '陳家豪,林雅婷,4,4', '林雅婷,王大明,3,4', '陳家豪,王大明,5,4'].join('\n');
    const t = tableFromCsv(csv);
    const cols = analyzeColumns(t);
    const tense = cols.find((c) => c.header === '我覺得很緊張')!.index;
    const opts = { trim: 0, reversed: [tense] };
    const current = runFeedback({ table: t, cols, scale: detectScale(t, cols), excluded: [], rosterRows: null, resolutions: {}, kind: 'feedback' }, { ...defaultStatsOpts(), ...opts });
    // 較早的檔欄位順序不同：反向題以題名對應
    const swapped = tableFromCsv(['我的名字,被回饋者姓名,台風,我覺得很緊張', '王大明,林雅婷,4,2', '陳家豪,林雅婷,4,4', '林雅婷,王大明,4,3', '陳家豪,王大明,4,5'].join('\n'));
    const earlier = summaryFromTable(swapped, { cols, scale: detectScale(t, cols), opts })!;
    expect(earlier.classMean.value).toBeCloseTo(current.classMean.value!, 6);
    const tr = trendOf([{ id: '1', label: '較早', summary: earlier }], { label: '這次', summary: current });
    expect(tr.classMean.points.map((p) => p.direction).slice(1)).toEqual(['flat']);
  });
});
