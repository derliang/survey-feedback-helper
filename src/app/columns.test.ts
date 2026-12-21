import { describe, expect, it } from 'vitest';
import { compareRoster, findDuplicates, splitClassSeat, suggestRoles, tableFromCsv } from '../core';
import { analyzeColumns, buildCheckRecords, detectScale, detectScaleLabels, inferKind, judgeScale, personRefs, scaleChoices, scaleDoubt, scoreStats, scaleSuspect, suspectScoreColumns } from './columns';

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
  it('短選項（是／否）仍判為選擇題，且不標拿不準', () => {
    const col = guess('選項題', Array.from({ length: 20 }, (_, i) => (i % 2 ? '是' : '否')));
    expect(col?.role).toBe('choice');
    expect(col?.uncertain).toBeUndefined();
  });
  it('同意度標籤（非常同意～不同意）判成評分、請確認（Issue #258）', () => {
    const opts = ['非常同意', '同意', '普通', '不同意'];
    const col = guess('選項題', Array.from({ length: 20 }, (_, i) => opts[i % opts.length] as string));
    expect(col).toMatchObject({ role: 'score', confirm: true });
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

describe('電子郵件欄（Issue #257）', () => {
  it('欄名或內容是信箱 → 當身分欄，不當開放意見', () => {
    const table = tableFromCsv(['電子郵件地址,姓名,想說的話', 'a01@example.com,甲,很好', 'b02@example.com,乙,不錯'].join('\n'));
    expect(analyzeColumns(table)[0]).toMatchObject({ role: 'respondentEmail', confirm: false });
    const noTitle = tableFromCsv(['欄一,姓名', 'a01@example.com,甲', 'b02@example.com,乙', 'c03@example.com,丙'].join('\n'));
    expect(analyzeColumns(noTitle)[0]).toMatchObject({ role: 'respondentEmail', confirm: true });
    expect(suggestRoles(['意見信箱'])[0]!.role).toBe('comment');
  });
  it('有信箱時，重複填答以信箱判斷（姓名寫法不同也抓得到）', () => {
    const table = tableFromCsv(['電子郵件地址,姓名,分數', 'A01@example.com,王小明,5', 'a01@example.com,王曉明,4', 'b02@example.com,李大華,3'].join('\n'));
    const cols = analyzeColumns(table);
    expect(personRefs(table, cols, 'respondent')[0]).toMatchObject({ email: 'A01@example.com', name: '王小明' });
    const dups = findDuplicates(buildCheckRecords(table, cols), false);
    expect(dups.map((d) => d.ids)).toEqual([[0, 1]]);
    expect(dups[0]!.label).toBe('王小明');
  });
});

describe('百分制與 1～7 分量表（Issue #246）', () => {
  it('85／90／78 判成評分（請確認）、量表 0～100', () => {
    const table = tableFromCsv(['填寫者,被評者,分數', '甲,丁,85', '乙,丁,90', '丙,丁,78'].join('\n'));
    const cols = analyzeColumns(table);
    expect(cols[2]).toMatchObject({ role: 'score', confirm: true, uncertain: true });
    expect(detectScale(table, cols)).toEqual({ min: 0, max: 100 });
  });
  it('1～7 分（至少 10 筆、最高剛好 7）判成 1～7；零星打錯的 11 仍是 0～10', () => {
    const seven = tableFromCsv(['填寫者,分數', ...Array.from({ length: 12 }, (_, i) => `甲${i},${(i % 7) + 1}`)].join('\n'));
    expect(detectScale(seven, analyzeColumns(seven))).toEqual({ min: 1, max: 7 });
    const typo = tableFromCsv(['填寫者,分數', ...Array.from({ length: 12 }, (_, i) => `甲${i},${i % 10}`), '乙,11'].join('\n'));
    expect(judgeScale(scoreStats(typo, analyzeColumns(typo))).scale).toEqual({ min: 0, max: 10 });
  });
  it('量表選項：三種常用的，加上目前的其他範圍', () => {
    expect(scaleChoices({ min: 0, max: 10 })).toHaveLength(3);
    expect(scaleChoices({ min: 1, max: 7 }).at(-1)).toEqual({ min: 1, max: 7 });
  });
});

describe('文字標籤量表的欄位判斷（Issue #258）', () => {
  it('滿意度標籤欄判成評分、量表 1～5，並帶入滿意度標籤', () => {
    const vals = ['非常滿意', '滿意', '普通', '滿意', '非常滿意', '不滿意'];
    const table = tableFromCsv(['填寫者,對課程的滿意度', ...vals.map((v, i) => `甲${i},${v}`)].join('\n'));
    const cols = analyzeColumns(table);
    expect(cols[1]).toMatchObject({ role: 'score', confirm: true });
    expect(detectScale(table, cols)).toEqual({ min: 1, max: 5 });
    expect(detectScaleLabels(table, cols)?.at(-1)?.label).toBe('非常滿意');
  });
});

describe('答案短又重複的開放題（Issue #363）', () => {
  const guess = (header: string, answers: string[]) => {
    const table = tableFromCsv([`填寫者,${header}`, ...answers.map((a, i) => `甲${i},${a}`)].join('\n'));
    return analyzeColumns(table).find((c) => c.header === header);
  };
  it('欄名像開放題（其他想說的話、補充說明、想對老師說）→ 開放意見', () => {
    const short = Array.from({ length: 20 }, (_, i) => ['沒有', '謝謝老師', '很好玩'][i % 3] as string);
    for (const h of ['其他想說的話', '補充說明', '想對老師說']) expect(guess(h, short)?.role).toBe('comment');
  });
  it('不同答案超過 15 種的短文字不當選擇題', () => {
    const col = guess('欄一', Array.from({ length: 80 }, (_, i) => `答案第${i % 20}種`));
    expect(col?.role).not.toBe('choice');
  });
  it('人名欄（票選）不同答案很多仍可當選擇題', () => {
    const names = Array.from({ length: 80 }, (_, i) => `王${'一二三四五六七八九十'[i % 10]}${'甲乙'[i % 2]}`);
    expect(guess('1. 班長', names)?.role).toBe('choice');
  });
});

describe('選項含全形逗號的選擇題（Issue #360）', () => {
  const guess = (header: string, answers: string[]) => {
    const table = tableFromCsv([`填寫者,${header}`, ...answers.map((a, i) => `甲${i},"${a}"`)].join('\n'));
    return analyzeColumns(table).find((c) => c.header === header);
  };
  it('單選只有三種答案、其中一種含全形逗號 → 選擇題', () => {
    const opts = ['每天都用', '有，但一週不到三次', '幾乎不用'];
    const col = guess('使用頻率', Array.from({ length: 30 }, (_, i) => opts[i % 3] as string));
    expect(col?.role).toBe('choice');
  });
  it('Google 表單複選（半形逗號串接、選項含全形逗號）→ 選擇題', () => {
    const opts = ['閱讀討論', '寫作練習', '影音賞析', '實作，動手做', '校外教學'];
    const answers = Array.from({ length: 40 }, (_, i) => {
      const picks = opts.filter((_, k) => (i + k) % 3 === 0 || k === i % 5);
      return picks.join(', ');
    });
    const col = guess('希望增加的活動', answers);
    expect(col?.role).toBe('choice');
  });
  it('不重複的全形逗號短句仍當開放意見', () => {
    const col = guess('感想', Array.from({ length: 12 }, (_, i) => `第${i}次上課，很有收穫`));
    expect(col?.role).toBe('comment');
  });
});
describe('短選項複選含全形逗號（Issue #360）', () => {
  it('串接後仍短、組合多 → 選擇題', () => {
    const opts = ['讀書', '實作，動手', '唱歌', '跑步'];
    const answers = Array.from({ length: 40 }, (_, i) => opts.filter((_, k) => (i >> k) & 1).join(', ') || '讀書');
    const table = tableFromCsv(['填寫者,活動', ...answers.map((a, i) => `甲${i},"${a}"`)].join('\n'));
    expect(analyzeColumns(table)[1]?.role).toBe('choice');
  });
});

describe('欄名有「回饋／建議」但內容是分數（Issue #361）', () => {
  const guess = (header: string, answers: string[]) => {
    const table = tableFromCsv([`填寫者,${header}`, ...answers.map((a, i) => `甲${i},${a}`)].join('\n'));
    return analyzeColumns(table).find((c) => c.header === header);
  };
  it('作業回饋及時、老師給的建議有幫助：答案全是 1～5 → 評分題（請確認）', () => {
    const nums = Array.from({ length: 20 }, (_, i) => String((i % 5) + 1));
    for (const h of ['4. 作業回饋及時', '老師給的建議有幫助']) expect(guess(h, nums)).toMatchObject({ role: 'score', confirm: true });
  });
  it('答案是文字量表標籤也判成評分題', () => {
    const opts = ['非常同意', '同意', '普通'];
    expect(guess('回饋及時', Array.from({ length: 12 }, (_, i) => opts[i % 3] as string))?.role).toBe('score');
  });
  it('答案是文字句子時仍照欄名當開放意見', () => {
    expect(guess('給老師的建議', ['希望多一點討論', '很好', '作業少一點'])?.role).toBe('comment');
  });
});

describe('「推薦」不一定是票選（Issue #362）', () => {
  const kindOf = (headers: string[], rows: string[][]) => {
    const table = tableFromCsv([headers.join(','), ...rows.map((r) => r.join(','))].join('\n'));
    return inferKind(analyzeColumns(table)).kind;
  };
  it('量表題「我會推薦學弟妹參加這個社團」不把整份判成票選', () => {
    const rows = Array.from({ length: 12 }, (_, i) => [`30${i}`, String((i % 5) + 1), String(((i + 2) % 5) + 1)]);
    expect(kindOf(['班級', '1. 社團活動有趣', '2. 我會推薦學弟妹參加這個社團'], rows)).toBe('opinion');
  });
  it('單選題「你會推薦這門課嗎」（是／否）不算票選', () => {
    const rows = Array.from({ length: 12 }, (_, i) => [String((i % 5) + 1), i % 2 ? '會' : '不會']);
    expect(kindOf(['課程有趣', '你會推薦這門課嗎'], rows)).toBe('opinion');
  });
  it('答案是人名或欄名寫推薦人選 → 票選', () => {
    const names = ['王小明', '李大華', '陳美玲', '林志強'];
    const rows = Array.from({ length: 12 }, (_, i) => [names[i % 4] as string]);
    expect(kindOf(['推薦一位同學'], rows)).toBe('vote');
    expect(kindOf(['推薦班長人選'], rows)).toBe('vote');
  });
});
describe('推薦程度的選項不是人名（Issue #362）', () => {
  it('「推薦程度」答案是非常推薦／推薦／不推薦 → 不是票選', () => {
    const opts = ['非常推薦', '推薦', '不推薦'];
    const table = tableFromCsv(['推薦程度', ...Array.from({ length: 12 }, (_, i) => opts[i % 3])].join('\n'));
    expect(inferKind(analyzeColumns(table)).kind).toBe('opinion');
  });
});

describe('百分制容錯（Issue #364）', () => {
  it('60 筆 0～100 分中有一格誤填 105 → 仍判 0～100，105 交給資料檢查', () => {
    const vals = Array.from({ length: 60 }, (_, i) => String(70 + (i % 30)));
    vals[3] = '105';
    const table = tableFromCsv(['填寫者,被評者,內容', ...vals.map((v, i) => `甲${i},乙,${v}`)].join('\n'));
    const cols = analyzeColumns(table);
    expect(cols[2]?.role).toBe('score');
    expect(detectScale(table, cols)).toEqual({ min: 0, max: 100 });
  });
  it('超出 100 的不只零星（超過 5%）→ 不判 0～100', () => {
    const st = { max: 150, min: 50, total: 20, zeros: 0, counts: new Map([[80, 15], [150, 5]]), zeroByCol: [], scoreCols: 1 };
    expect(judgeScale(st).scale).not.toEqual({ min: 0, max: 100 });
  });
});

describe('1～4、1～6 分與欄名寫明的範圍（Issue #246）', () => {
  const tableOf = (header: string, vals: number[]) => tableFromCsv([`填寫者,${header}`, ...vals.map((v, i) => `甲${i},${v}`)].join('\n'));
  const scaleOf = (header: string, vals: number[]) => {
    const t = tableOf(header, vals);
    const cols = analyzeColumns(t).map((c) => (c.header === header ? { ...c, role: 'score' as const } : c));
    return detectScale(t, cols);
  };
  it('20 筆以上、最高剛好 4 或 6、沒有 0 分 → 1～4、1～6', () => {
    expect(scaleOf('分數', Array.from({ length: 24 }, (_, i) => (i % 4) + 1))).toEqual({ min: 1, max: 4 });
    expect(scaleOf('分數', Array.from({ length: 24 }, (_, i) => (i % 6) + 1))).toEqual({ min: 1, max: 6 });
  });
  it('筆數少時最高 4 仍當 1～5（可能只是沒人給 5 分）', () => {
    expect(scaleOf('分數', [1, 2, 3, 4, 4, 3])).toEqual({ min: 1, max: 5 });
  });
  it('欄名寫明範圍（0~100分、1～4 分）時照欄名', () => {
    expect(scaleOf('內容（0~100分）', [8, 9, 10, 7, 9])).toEqual({ min: 0, max: 100 });
    expect(scaleOf('表達（1～4 分）', [1, 2, 3])).toEqual({ min: 1, max: 4 });
  });
  it('欄名寫明範圍時不再提示量表疑慮', () => {
    const t = tableOf('表達（0-10分）', [0, 1, 2, 3, 4, 5, 3, 4, 5, 2, 3, 4, 5, 1, 2, 3, 4, 5, 2, 3]);
    const cols = analyzeColumns(t).map((c) => (c.index === 1 ? { ...c, role: 'score' as const } : c));
    expect(scaleDoubt(t, cols)).toBeNull();
    expect(detectScale(t, cols)).toEqual({ min: 0, max: 10 });
  });
});
