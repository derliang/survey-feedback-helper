// 選課分組志願的輸出：分組名單、待安排名單、志願命中統計（xlsx 工作表資料，純函式）。
import { cleanPrefs } from '../core';
import { seatCell, type XCell, type XSheet } from '../export';
import { courseApplicants, courseList, courseSummary, stampTaipei } from './course-app';
import { reportDate } from './output';
import type { Session } from './store';

const H = (v: string) => ({ v, s: 'header' as const });
const pct = (x: number): string => `${Math.round(x * 100)}%`;

export const courseXlsxName = (s: Session, label: string): string => `${s.name} ${label}.xlsx`;

/** 分配紀錄：種子、規則、名額、時間。 */
export function recordSheet(s: Session): XSheet {
  const c = s.course;
  const cap = courseList(s, c).reduce((a, x) => a + x.capacity, 0);
  return {
    name: '分配紀錄',
    colWidths: [16, 60],
    rows: [
      [H('項目'), H('內容')],
      ['抽籤編號', c.seed],
      ['規則', '逐志願輪；同課超額時優先分配名單先取、其餘以抽籤編號可重現抽籤；沒分到的進下一志願'],
      ['名額合計', cap],
      ['填答人數', courseApplicants(s, c).list.length],
      ['分配時間（台北時間）', stampTaipei(c.ranAt)],
    ],
  };
}

function rows(s: Session) {
  const c = s.course;
  const { list, people } = courseApplicants(s, c);
  const courses = courseList(s, c);
  const byId = new Map((c.result ?? []).map((a) => [a.id, a]));
  const pri = new Set(c.priority);
  return list.map((a) => {
    const asg = byId.get(a.id);
    const p = people.get(a.id);
    return { a, asg, cls: p?.cls ?? '', seat: p?.seat ?? '', name: p?.name ?? '', prefs: cleanPrefs(a.prefs, courses), priority: pri.has(a.id) };
  });
}

type Row = ReturnType<typeof rows>[number];
/** 任一人有班級時，名單前面加「班級」欄（跨班選修，#274）。 */
function classCols(all: Row[]): { head: string[]; cell: (r: Row) => string[]; width: number[] } {
  const on = all.some((r) => r.cls !== '');
  return on ? { head: ['班級'], cell: (r) => [r.cls], width: [8] } : { head: [], cell: () => [], width: [] };
}

const rankText = (r: number | null): string => (r === null ? '（非志願）' : `第 ${r} 志願`);

/** 分組名單兩種工作表共用的版面（DESIGN 5.45 E）：A4 直式、標題列、表頭每頁重複、頁尾抽籤編號與頁次。 */
function printSheet(s: Session, date: Date, x: { name: string; heading: string; sub?: string; header: string[]; body: XCell[][]; colWidths: number[]; dataRowHeight?: number }): XSheet {
  const top: XCell[][] = [[{ v: `${s.name} · 分組名單`, s: 'title' }], [{ v: x.heading, s: 'h1' }], ...(x.sub ? [[{ v: x.sub, s: 'sub' as const }]] : [])];
  const head = top.length + 1;
  return {
    name: x.name,
    colWidths: x.colWidths,
    rows: [...top, x.header.map((v) => ({ v, s: 'headerLight' as const })), ...x.body],
    freezeRows: head,
    printTitleRows: [head, head],
    table: { head, rows: x.body.length },
    portrait: true,
    footerLeft: `抽籤編號 ${s.course.seed} · ${reportDate(date)}`,
    ...(x.dataRowHeight ? { dataRowHeight: x.dataRowHeight } : {}),
  };
}

/** 分組名單：總表加每課一張工作表，最後附分配紀錄。 */
export function listSheets(s: Session, date = new Date()): XSheet[] {
  const all = rows(s);
  const k = classCols(all);
  const total = printSheet(s, date, {
    name: '總表',
    heading: `總表（${all.length} 人）`,
    header: [...k.head, '座號', '姓名', '課程', '第幾志願', '備註'],
    body: all.map((r) => [...k.cell(r), seatCell(r.seat), r.name, r.asg?.course ?? '（待安排）', r.asg?.course ? rankText(r.asg.rank) : '', r.asg?.manual ? '手動調整' : r.priority ? '優先' : '']),
    colWidths: [...k.width, 8, 14, 22, 12, 10],
  });
  const per = courseList(s, s.course).map((co): XSheet => oneSheet(s, co.name, date));
  return [total, ...per, recordSheet(s)];
}

/** 每課一張：簽到用，列比較高、最後一欄寬，「優先」「手動調整」預填在這欄。 */
function oneSheet(s: Session, course: string, date: Date): XSheet {
  const all = rows(s);
  const k = classCols(all);
  const mine = all.filter((r) => r.asg?.course === course);
  const capacity = courseList(s, s.course).find((c) => c.name === course)?.capacity ?? 0;
  return printSheet(s, date, {
    name: course,
    heading: `${course}（${mine.length}／${capacity} 人）`,
    sub: '指導老師：＿＿＿＿　上課地點：＿＿＿＿',
    header: [...k.head, '座號', '姓名', '第幾志願', '簽到／備註'],
    body: mine.map((r) => [...k.cell(r), seatCell(r.seat), r.name, rankText(r.asg?.rank ?? null), [r.priority ? '優先' : '', r.asg?.manual ? '手動調整' : ''].filter(Boolean).join('、')]),
    colWidths: [...k.width, 8, 16, 14, 40],
    dataRowHeight: 28,
  });
}

/** 單一課程的名單（桌機「匯出此課」）。 */
export function oneCourseSheets(s: Session, course: string, date = new Date()): XSheet[] {
  return [oneSheet(s, course, date)];
}

/** 待安排名單：沒分到的人與原因。 */
export function pendingSheets(s: Session): XSheet[] {
  const all = rows(s);
  const k = classCols(all);
  const pend = all.filter((r) => r.asg && r.asg.course === null);
  const n = Math.max(1, ...pend.map((r) => r.prefs.length));
  return [
    {
      name: '待安排',
      colWidths: [...k.width, 8, 14, 14, ...Array<number>(n).fill(16)],
      freezeRows: 1,
      rows: [
        [...k.head.map(H), H('座號'), H('姓名'), H('原因'), ...Array.from({ length: n }, (_, i) => H(`第 ${i + 1} 志願`))],
        ...pend.map((r) => [...k.cell(r), seatCell(r.seat), r.name, r.asg?.reason === 'noPrefs' ? '沒填志願' : '志願都滿了', ...Array.from({ length: n }, (_, i) => r.prefs[i] ?? '')]),
      ],
    },
  ];
}

/** 志願命中統計：第幾志願分到，以及各課報名人數與名額。 */
export function hitSheets(s: Session): XSheet[] {
  const sum = courseSummary(s, s.course);
  if (!sum) return [];
  const hit: XSheet = {
    name: '第幾志願分到',
    colWidths: [16, 10, 10],
    rows: [
      [H('結果'), H('人數'), H('比例')],
      ...sum.rankCounts.map((n, i) => [`第 ${i + 1} 志願`, n, sum.total === 0 ? '0%' : pct(n / sum.total)]),
      ['待安排', sum.unassigned, sum.total === 0 ? '0%' : pct(sum.unassigned / sum.total)],
      ['合計', sum.total, '100%'],
    ],
  };
  const courses = courseList(s, s.course);
  const per: XSheet = {
    name: '各課人數與名額',
    colWidths: [22, 14, 14, 8, 10, 10, 18],
    freezeRows: 1,
    rows: [
      [H('課程'), H('第 1 志願報名'), H('任一志願報名'), H('名額'), H('分到人數'), H('最少開班'), H('狀態')],
      ...sum.courses.map((x) => [
        x.name,
        x.firstChoice,
        x.anyChoice,
        x.capacity,
        x.filled,
        courses.find((k) => k.name === x.name)?.minSize ?? '',
        x.over > 0 ? `超額 ${x.over} 人` : x.suggestClose ? '建議停開' : x.full ? '已滿' : '',
      ]),
    ],
  };
  return [hit, per, recordSheet(s)];
}
