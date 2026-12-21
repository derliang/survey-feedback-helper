// 2026-12-21 全面檢視（app 線）的修正測試：個別學生版本鍵、審稿指紋、設定接線等。全部是虛構資料。
import { describe, expect, it } from 'vitest';
import { defaultStatsOpts, runFeedback } from './analysis';
import { personalFileName, personalInputs } from './output';
import { adoptClean, commentState, commentTextAt, emptyReview, finalText, reviewCounts, setComment, stampReview, staleReviews, undoAdoptClean } from './review';
import { studentKey } from './student-key';
import { testSession } from './test-support';
import { tableFromCsv } from '../core';
import { QUICK_TEMPLATES, templateHeaders } from './quick-templates';
import { acceptRecognition, getState, openSurveyTable, restart, set } from './store';
import { emptyFolderData } from '../storage/folder-data';
import { courseApplicants, emptyCourseState, parseCourse, personLabel, reconcileCourse, runAllocation, serializeCourse, stampCourse, validPriority } from './course-app';
import { listSheets, pendingSheets } from './course-out';
import { roleLabelsOf } from './method';

const session = testSession;

const FB = ['填寫者,被評座號,被評者,內容,意見', '王大明,5,林雅婷,4,很好', '陳家豪,6,王小美,3,不錯'].join('\n');
const FB_ROLES = { 填寫者: 'respondentName', 被評座號: 'targetSeat', 被評者: 'targetName', 內容: 'score', 意見: 'comment' };

describe('輸出的個別學生版本鍵與編輯器一致（#268）', () => {
  it('表單沒有被評者班級欄、名單座號寫 05 時，輸出鍵等於編輯器鍵', () => {
    const rosterRows = [
      { class: '101', seat: '05', name: '林雅婷' },
      { class: '101', seat: '6', name: '王小美' },
    ];
    const s = session(FB, FB_ROLES, 'feedback', { rosterRows });
    const summary = runFeedback(s, defaultStatsOpts());
    const list = personalInputs(s, summary, emptyReview('s1'), 'teacher', []);
    expect(list.map((p) => p.overrideKey).sort()).toEqual(rosterRows.map(studentKey).sort());
  });
});

describe('快速範本建的表單第一次開啟（#282）', () => {
  it('不顯示「比上次多 N 筆」，名稱保留檔名', () => {
    restart();
    set({ data: emptyFolderData(), folder: { state: 'none' } });
    const t = QUICK_TEMPLATES[0]!;
    const headers = templateHeaders(t);
    const rows = Array.from({ length: 5 }, (_, i) => headers.map((h, j) => (j === 0 ? `2026/12/0${i + 1} 10:00:00` : /座號/.test(h) ? String(i + 1) : '3')).join(','));
    openSurveyTable(tableFromCsv([headers.join(','), ...rows].join('\n')), '某問卷');
    expect(getState().session?.recognition?.survey.id).toMatch(/^tpl-/);
    acceptRecognition();
    const s = getState().session!;
    expect(s.previousRows).toBeNull();
    expect(s.name).toBe('某問卷');
    expect(s.surveyId.startsWith('tpl-')).toBe(false);
  });
});

describe('選課檔 BOM 與統計方法的志願欄（#285）', () => {
  it('記事本加了 BOM 的選課檔照樣讀得到', () => {
    const text = '\ufeff' + serializeCourse({ ...emptyCourseState(), capacity: { 美術: '30' } });
    expect(parseCourse(text).capacity).toEqual({ 美術: '30' });
  });
  it('統計方法說明列出志願欄', () => {
    const s = session(['座號,姓名,第一志願,第二志願', '1,王大明,美術,音樂'].join('\n'), { 座號: 'respondentSeat', 姓名: 'respondentName', 第一志願: 'preference', 第二志願: 'preference' }, 'course');
    expect(roleLabelsOf(s).join('；')).toContain('志願（依序）＝第一志願、第二志願');
  });
});

describe('審稿與選課名單以內容指紋確認（#271）', () => {
  const ROWS = ['填寫者,被評者,內容,意見', '測試,林雅婷,3,這是測試回覆', '王大明,林雅婷,4,講得很清楚', '陳家豪,林雅婷,5,圖表做得非常清楚很棒'];
  const ROLES = { 填寫者: 'respondentName', 被評者: 'targetName', 內容: 'score', 意見: 'comment' };
  it('刪掉第一筆回覆後，原本的採用與隱藏不會移到別則留言', () => {
    const before = session(ROWS.join('\n'), ROLES, 'feedback');
    let r = setComment(emptyReview('s1'), 'f0', 'hide');
    r = setComment(r, 'f1', 'adopt');
    r = stampReview(r, (k) => commentTextAt(before, k));
    expect(Object.keys(r.fp!)).toEqual(['f0', 'f1']);
    const after = session([ROWS[0], ROWS[2], ROWS[3]].join('\n'), ROLES, 'feedback');
    const summary = runFeedback(after, defaultStatsOpts());
    const student = personalInputs(after, summary, r, 'student', []);
    expect(student.flatMap((p) => p.comments)).toEqual([]);
    const items = summary.targets.flatMap((t) => t.comments.map((c) => ({ key: `f${c.recordId}`, text: c.text })));
    expect(commentState(r, 'f1', '圖表做得非常清楚很棒')).toBe('pending');
    expect(staleReviews(r, items)).toBe(2);
    // 老師重新審過：新的指紋取代舊的
    const again = stampReview(setComment(r, 'f1', 'adopt'), (k) => commentTextAt(after, k));
    expect(commentState(again, 'f1', '圖表做得非常清楚很棒')).toBe('adopt');
  });
  it('沒有指紋的舊審稿檔照舊採用', () => {
    const r = setComment(emptyReview('s1'), 'f1', 'adopt');
    expect(finalText(r, 'f1', '任何文字', 'student')).toBe('任何文字');
  });
  it('優先名單在資料列異動後對回原本那一位，找不到就拿掉', () => {
    const csv = ['座號,姓名,第一志願', '1,王大明,美術', '2,林雅婷,音樂', '3,陳家豪,美術'];
    const before = session(csv.join('\n'), { 座號: 'respondentSeat', 姓名: 'respondentName', 第一志願: 'preference' }, 'course');
    const c = stampCourse({ ...emptyCourseState(), priority: ['1'], included: ['2'] }, before);
    // 刪掉第一列：林雅婷變成第 0 列；陳家豪的列被改過內容
    const after = session([csv[0], csv[2], '3,陳家豪,音樂'].join('\n'), { 座號: 'respondentSeat', 姓名: 'respondentName', 第一志願: 'preference' }, 'course');
    expect(validPriority(after, c)).toEqual([]);
    const fixed = reconcileCourse(c, after);
    expect(fixed.priority).toEqual(['0']);
    expect(fixed.included).toEqual([]);
    expect(parseCourse(serializeCourse(fixed)).fp).toEqual(fixed.fp);
  });
});

describe('批次採用沒有提醒詞的留言（#286）', () => {
  const items = [
    { key: 'f0', text: '講得很清楚' },
    { key: 'f1', text: '你這個白痴' },
    { key: 'f2', text: '圖表很漂亮' },
  ];
  it('命中提醒詞的仍待審，其餘採用', () => {
    const { review, count, keys } = adoptClean(emptyReview('s1'), items);
    expect(count).toBe(2);
    expect(keys).toEqual(['f0', 'f2']);
    expect(commentState(review, 'f1', '你這個白痴')).toBe('pending');
    expect(reviewCounts(review, items).pending).toBe(1);
  });
  it('已隱藏或改寫的不動；復原只改回這次批次採用且之後沒再改的', () => {
    let r = setComment(emptyReview('s1'), 'f2', 'hide');
    const res = adoptClean(r, items);
    expect(res.keys).toEqual(['f0']);
    r = undoAdoptClean(setComment(res.review, 'f2', 'adopt'), res.keys);
    expect(commentState(r, 'f0')).toBe('pending');
    expect(commentState(r, 'f2')).toBe('adopt');
  });
});

describe('設定頁的檔名規則接到個人回饋單（#273）', () => {
  const CSV3 = ['班級,填寫者,被評者,被評座號,內容,意見', '101,王大明,林雅婷,3,4,很好', '101,林雅婷,王大明,12,5,很棒'].join('\n');
  const ROLES3 = { 班級: 'respondentClass', 填寫者: 'respondentName', 被評者: 'targetName', 被評座號: 'targetSeat', 內容: 'score', 意見: 'comment' };
  it('規則 {座號}_{姓名}', () => {
    const s = session(CSV3, ROLES3, 'feedback');
    const sum = runFeedback(s, defaultStatsOpts());
    const names = personalInputs(s, sum, emptyReview('s1'), 'teacher', [], { fileNameRule: '{座號}_{姓名}' }).map((p) => p.fileName);
    expect(names).toEqual(['03_林雅婷', '12_王大明']);
  });
  it('沒設定時與舊版相同（座號補兩位＋空格＋姓名）', () => {
    const s = session(CSV3, ROLES3, 'feedback');
    const sum = runFeedback(s, defaultStatsOpts());
    expect(personalInputs(s, sum, emptyReview('s1'), 'teacher', []).map((p) => p.fileName)).toEqual(['03 林雅婷', '12 王大明']);
  });
  it('空的變數不留多餘分隔；不能當檔名的字元換掉', () => {
    expect(personalFileName('{班級}_{座號}_{姓名}_回饋單', { 班級: '', 座號: '', 姓名: '林雅婷', 事項: '報告' })).toBe('林雅婷_回饋單');
    expect(personalFileName('{事項}/{姓名}', { 班級: '', 座號: '5', 姓名: '王大明', 事項: 'A:B' })).toBe('A_B_王大明');
    expect(personalFileName('{班級}', { 班級: '', 座號: '', 姓名: '王大明', 事項: '' })).toBe('王大明');
  });
});

describe('跨班選修的名單帶班級（#274）', () => {
  const CSVC = ['班級,座號,姓名,第一志願', '102,1,林雅婷,美術', '101,1,王大明,美術', '102,2,陳家豪,音樂', '101,2,張小華,音樂'].join('\n');
  const ROLESC = { 班級: 'respondentClass', 座號: 'respondentSeat', 姓名: 'respondentName', 第一志願: 'preference' };
  it('依班級→座號排序；標籤與總表帶班級', () => {
    const s = session(CSVC, ROLESC, 'course');
    const c = { ...emptyCourseState(), capacity: { 美術: '5', 音樂: '5' } };
    const s2 = { ...s, course: runAllocation(s, c) };
    const { list, people } = courseApplicants(s2, s2.course);
    expect(list.map((a) => personLabel(people.get(a.id)))).toEqual(['101-01 王大明', '101-02 張小華', '102-01 林雅婷', '102-02 陳家豪']);
    const total = listSheets(s2)[0]!;
    expect(total.rows[0]!.slice(0, 3).map((h) => (h as { v: string }).v)).toEqual(['班級', '座號', '姓名']);
    expect(total.rows[1]![0]).toBe('101');
    expect(pendingSheets(s2)[0]!.rows[0]![0]).toMatchObject({ v: '班級' });
  });
  it('沒有班級欄時與原本相同', () => {
    const s = session(CSVC.split('\n').map((l) => l.split(',').slice(1).join(',')).join('\n'), { 座號: 'respondentSeat', 姓名: 'respondentName', 第一志願: 'preference' }, 'course');
    const { list, people } = courseApplicants(s, s.course);
    expect(personLabel(people.get(list[0]!.id))).toMatch(/^01 (林雅婷|王大明)$/);
    expect((listSheets(s)[0]!.rows[0]![0] as { v: string }).v).toBe('座號');
  });
});

describe('自評留言只進教師版（Issue #261）', () => {
  it('教師版個人回饋單輸入帶自評留言，學生版與家長版不帶', () => {
    const csv = ['填寫者,被評者,內容,意見', '林雅婷,林雅婷,5,我覺得自己準備不足', '王大明,林雅婷,4,很好'].join('\n');
    const s = session(csv, { 填寫者: 'respondentName', 被評者: 'targetName', 內容: 'score', 意見: 'comment' }, 'feedback');
    const summary = runFeedback(s, defaultStatsOpts());
    expect(personalInputs(s, summary, emptyReview('s1'), 'teacher', [])[0]?.input.selfComment).toBe('我覺得自己準備不足');
    for (const a of ['student', 'parent'] as const) expect(personalInputs(s, summary, emptyReview('s1'), a, [])[0]?.input.selfComment).toBeUndefined();
  });
});
