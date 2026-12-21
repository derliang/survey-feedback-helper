// 2026-12-21 全面檢視（app 線）的修正測試：個別學生版本鍵、審稿指紋、設定接線等。全部是虛構資料。
import { describe, expect, it } from 'vitest';
import { defaultStatsOpts, runFeedback } from './analysis';
import { personalInputs } from './output';
import { emptyReview } from './review';
import { studentKey } from './student-key';
import { testSession } from './test-support';
import { tableFromCsv } from '../core';
import { QUICK_TEMPLATES, templateHeaders } from './quick-templates';
import { acceptRecognition, getState, openSurveyTable, restart, set } from './store';
import { emptyFolderData } from '../storage/folder-data';
import { emptyCourseState, parseCourse, serializeCourse } from './course-app';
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
