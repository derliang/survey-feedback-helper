import { describe, expect, it } from 'vitest';
import { compareRoster, splitClassSeat, suggestRoles, tableFromCsv } from '../core';
import { analyzeColumns, detectScale, personRefs, scaleSuspect, suspectScoreColumns } from './columns';

describe('疑似評分欄與量表不符的提示（#145）', () => {
  it('評分欄混了文字與越界值被判成選擇題 → 列為疑似評分欄', () => {
    const rows = ['填寫者,被評者,表達', ...Array.from({ length: 8 }, (_, i) => `甲${i},乙,${i % 2 ? '缺' : 11 + (i % 3)}`), '甲9,乙,5', '甲10,乙,6', '甲11,乙,7'];
    const table = tableFromCsv(rows.join('\n'));
    const cols = analyzeColumns(table).map((c) => (c.header === '表達' ? { ...c, role: 'choice' as const } : c));
    expect(suspectScoreColumns(table, cols).map((c) => c.header)).toEqual(['表達']);
  });
  it('真的選擇題（文字選項）不被當成評分欄', () => {
    const table = tableFromCsv(['填寫者,選擇', '甲,紅', '乙,藍', '丙,紅', '丁,綠'].join('\n'));
    const cols = analyzeColumns(table).map((c) => (c.header === '選擇' ? { ...c, role: 'choice' as const } : c));
    expect(suspectScoreColumns(table, cols)).toEqual([]);
  });
  it('0～10 預設量表但幾乎全是 1～5，只有零星 6 → 提示；確認過或真的 0～10 不提示', () => {
    const body = Array.from({ length: 40 }, (_, i) => `甲${i},乙,${(i % 5) + 1}`);
    body.push('甲x,乙,6');
    const table = tableFromCsv(['填寫者,被評者,表達', ...body].join('\n'));
    const cols = analyzeColumns(table).map((c) => (c.header === '表達' ? { ...c, role: 'score' as const } : c));
    const scale = detectScale(table, cols);
    expect(scale).toEqual({ min: 0, max: 10 });
    expect(scaleSuspect(table, cols, scale, false)).toEqual({ outliers: 1, total: 41 });
    expect(scaleSuspect(table, cols, scale, true)).toBeNull();
    const wide = tableFromCsv(['填寫者,被評者,表達', ...Array.from({ length: 20 }, (_, i) => `甲${i},乙,${(i % 10) + 1}`)].join('\n'));
    const wc = analyzeColumns(wide).map((c) => (c.header === '表達' ? { ...c, role: 'score' as const } : c));
    expect(scaleSuspect(wide, wc, detectScale(wide, wc), false)).toBeNull();
  });
});

describe('defaultLabel（Issue #164）', () => {
  it('去掉結尾的半形與全形冒號、空白；全是冒號時保留原樣', async () => {
    const { defaultLabel } = await import('./columns');
    expect(defaultLabel('簡報內容（充實度）：')).toBe('簡報內容（充實度）');
    expect(defaultLabel('優點: ')).toBe('優點');
    expect(defaultLabel('姓名')).toBe('姓名');
    expect(defaultLabel('：')).toBe('：');
  });
});

describe('內容猜題型：完整句子傾向開放題（#226）', () => {
  const guess = (header: string, answers: string[]) => {
    const table = tableFromCsv([`填寫者,${header}`, ...answers.map((a, i) => `甲${i},${a}`)].join('\n'));
    return analyzeColumns(table).find((c) => c.header === header);
  };
  it('只有 2 種答案的長句（案例 05 情形）→ 開放意見，且標「請確認」並在完成對應後仍保留', () => {
    const answers = Array.from({ length: 20 }, (_, i) => (i % 2 ? '希望多一些自主學習的機會。' : '時間不夠'));
    const col = guess('可以改進的地方', answers);
    expect(col?.role).toBe('comment');
    expect(col?.confirm).toBe(true);
    expect(col?.uncertain).toBe(true);
  });
  it('含標點的短句（如「時間不夠，作業太多」）也傾向開放題', () => {
    const col = guess('想說的話', Array.from({ length: 12 }, (_, i) => (i % 2 ? '時間不夠，作業太多' : '沒有')));
    expect(col?.role).toBe('comment');
  });
  it('短選項（是／否、同意）仍判為選擇題，且不標拿不準', () => {
    for (const opts of [['是', '否'], ['非常同意', '同意', '普通', '不同意']]) {
      const col = guess('選項題', Array.from({ length: 20 }, (_, i) => opts[i % opts.length] as string));
      expect(col?.role).toBe('choice');
      expect(col?.uncertain).toBeUndefined();
    }
  });
  it('含頓號的選項（國文、數學）不被當成句子', () => {
    const col = guess('科目', Array.from({ length: 20 }, (_, i) => (i % 2 ? '國文、數學' : '英文、自然')));
    expect(col?.role).toBe('choice');
  });
});

describe('「班級座號」合成一欄（Issue #357）', () => {
  it('欄名同時有班級與座號 → 合一欄角色；拆成班級與座號後名單對得上', () => {
    expect(suggestRoles(['班級座號', '姓名']).map((r) => r.role)).toEqual(['respondentClassSeat', 'respondentName']);
    expect(splitClassSeat('30105')).toEqual({ class: '301', seat: 5 });
    expect(splitClassSeat(30105)).toEqual({ class: '301', seat: 5 });
    expect(splitClassSeat('3105')).toEqual({ class: '31', seat: 5 });
    expect(splitClassSeat('王小明')).toBeNull();
    const table = tableFromCsv(['班級座號,姓名', '30105,王小明'].join('\n'));
    const cols = analyzeColumns(table);
    const refs = personRefs(table, cols, 'respondent');
    expect(refs[0]).toMatchObject({ class: '301', seat: 5, name: '王小明' });
    const c = compareRoster([{ class: '301', seat: 5, name: '王小明' }], [{ id: 0, person: refs[0]! }]);
    expect(c.results[0]!.match.status).toBe('ok');
  });
  it('另有單獨的班級欄時以單獨欄為準', () => {
    const table = tableFromCsv(['班級,班級座號,姓名', '302,30105,王小明'].join('\n'));
    expect(personRefs(table, analyzeColumns(table), 'respondent')[0]).toMatchObject({ class: '302', seat: 5 });
  });
});
