// 從 CourseView.tsx 拆出（#337）。
import { useMemo, useState } from 'preact/hooks';
import { courseApplicants, courseSummary, personLabel } from '../../../app/course-app';
import { useApp } from '../../../app/store';
import { downloadBytes } from '../../../storage';
import { loadXlsx } from '../../../export';
import { courseXlsxName, oneCourseSheets } from '../../../app/course-out';
import { strings as S } from '../../strings';
import { Pager } from '../../parts/Pager';
import { pageSlice } from '../../paging';
import { C } from './common';

export interface RosterProps {
  name: string | null;
  onMove: (id: string) => void;
  onHandle: (e: PointerEvent, id: string) => void;
  dragId: string | null;
  desktop: boolean;
  exportable: boolean;
}

export function Roster(props: RosterProps) {
  const s = useApp().session!;
  const c = s.course;
  const { list, people } = useMemo(() => courseApplicants(s, c), [s, c]);
  const sum = courseSummary(s, c)!;
  const [q, setQ] = useState('');
  const all = (c.result ?? []).filter((a) => a.course === props.name);
  const qq = q.trim();
  const rows = qq === '' ? all : all.filter((a) => personLabel(people.get(a.id)).includes(qq));
  // 一門課或待安排超過 200 人時分頁（#338）；換課、改搜尋字回到第一頁
  const [at, setAt] = useState({ of: '', page: 0 });
  const listOf = `${props.name ?? ''}\n${qq}`;
  const pg = pageSlice(rows.length, at.of === listOf ? at.page : 0);
  const info = props.name === null ? null : sum.courses.find((x) => x.name === props.name);
  const lost = props.name === null ? 0 : info?.lostFirst ?? 0;
  const pri = new Set(c.priority);
  const [busy, setBusy] = useState(false);
  const exportOne = async () => {
    if (props.name === null) return;
    setBusy(true);
    try {
      const { buildXlsx } = await loadXlsx();
      const sheets = oneCourseSheets(s, props.name);
      downloadBytes(courseXlsxName(s, props.name), buildXlsx(sheets), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="roster-panel" data-testid="roster-panel">
      <div class="roster-head">
        <h3>
          {props.name ?? C().pending} <span class="hint">{props.name === null ? C().people(all.length) : `${all.length}${S.slash}${info?.capacity ?? 0}`}</span>
        </h3>
        {props.name !== null && info && (info.full || info.over > 0) && (
          <span class="tag warn">{info.over > 0 ? C().overTag(info.over) : C().fullTag}</span>
        )}
        {props.exportable && props.name !== null && (
          <button class="btn secondary small" type="button" disabled={busy || all.length === 0} onClick={() => void exportOne()}>
            {C().exportOne}
          </button>
        )}
      </div>
      {props.name === null ? (
        <p class="hint">{C().pendingLead}</p>
      ) : (
        <p class="hint">{lost > 0 && info ? C().fullLine(info.full, info.firstChoice, lost) : info ? C().firstCount(info.firstChoice) : ''}</p>
      )}
      {all.length > 0 && (
        <input class="input roster-search" type="search" aria-label={C().search} placeholder={C().search} value={q} onInput={(e) => setQ(e.currentTarget.value)} data-testid="roster-search" />
      )}
      <ul class="plain-ul srows">
        {rows.length === 0 && <li class="hint">{all.length === 0 ? C().emptyCourse : C().noMatch}</li>}
        {rows.slice(pg.from, pg.to).map((a) => {
          const reason = a.reason === 'noPrefs' ? C().reasonNone : C().reasonFull;
          return (
            <li key={a.id} class={`srow${props.dragId === a.id ? ' dragging' : ''}`} data-testid="srow" data-id={a.id}>
              {props.desktop && (
                <span class="handle" aria-hidden="true" title={C().dragHint} onPointerDown={(e) => props.onHandle(e as unknown as PointerEvent, a.id)}>
                  ⋮⋮
                </span>
              )}
              <span class="sr-name">{personLabel(people.get(a.id))}</span>
              <span class="sr-tags">
                {props.name === null ? (
                  <span class="tag warn">{reason}</span>
                ) : a.rank === null ? (
                  <span class="tag">{C().notChosen}</span>
                ) : (
                  <span class={`tag${a.rank === 1 ? ' accent' : ''}`}>{C().rankTag(a.rank)}</span>
                )}
                {pri.has(a.id) && <span class="tag ok">{C().priorityTag}</span>}
                {a.manual && <span class="tag warn">{C().manualTag}</span>}
              </span>
              <button class="btn secondary small" type="button" onClick={() => props.onMove(a.id)} aria-label={`${props.name === null ? C().putInBtn : C().moveBtn} ${personLabel(people.get(a.id))}`}>
                {props.name === null ? C().putInBtn : C().moveBtn}
              </button>
            </li>
          );
        })}
      </ul>
      <Pager pg={pg} total={rows.length} onPage={(page) => setAt({ of: listOf, page })} testId="course-pager" />
      {list.length > 0 && all.length > 30 && <p class="hint">{C().scrollAll(all.length)}</p>}
    </div>
  );
}

/* ───────── 結果 ───────── */
