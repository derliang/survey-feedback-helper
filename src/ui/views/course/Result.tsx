// 從 CourseView.tsx 拆出（#337）。
import { useMemo, useState } from 'preact/hooks';
import { newSeed } from '../../../app/analysis';
import { courseApplicants, courseList, courseSummary, moveTo, personLabel, resultStale, runAllocation, stampTaipei } from '../../../app/course-app';
import { go, updateCourse, useApp } from '../../../app/store';
import { strings as S } from '../../strings';
import { ActBar, LiveStatus, Notice, Sheet, useWide } from '../../parts/parts';
import { useDesktopMouse, useMedia } from '../../parts/media';
import { extra } from '../../strings-extra';
import { changeGate } from '../../gate';
import { C, PENDING, Bar, type Snapshot } from './common';
import { PrioritySheet, MoveSheet } from './Sheets';
import { type RosterProps, Roster } from './Roster';

export function Result(props: { onRules: () => void }) {
  const st = useApp();
  const wide = useWide();
  const desktop = useDesktopMouse();
  // 手機順序（5.47 U12）：三個數字 → 課程清單 → 收合的抽籤編號、規則與紀錄
  const phone = useMedia('(max-width: 599px)');
  const s = st.session!;
  const c = s.course;
  const sum = courseSummary(s, c)!;
  const { list, people } = useMemo(() => courseApplicants(s, c), [s, c]);
  const courses = courseList(s, c);
  const [sel, setSel] = useState<string>(courses[0]?.name ?? PENDING);
  const [panel, setPanel] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [last, setLast] = useState<{ msg: string; prev: Snapshot } | null>(null);
  const [drag, setDrag] = useState<{ id: string; over: string | null } | null>(null);
  const [prioOpen, setPrioOpen] = useState(false);
  const stale = resultStale(s, c);
  const pendingRows = (c.result ?? []).filter((a) => a.course === null);
  const full = pendingRows.filter((a) => a.reason !== 'noPrefs').length;
  const none = pendingRows.length - full;
  const suggest = sum.courses.filter((x) => x.suggestClose);
  /** 有手動調整時，重新分配／重新抽籤前先確認（#427）；值是要換的抽籤編號。 */
  const [confirmRerun, setConfirmRerun] = useState<{ seed?: string } | null>(null);
  const manualN = (c.result ?? []).filter((a) => a.manual).length;
  const selName = sel === PENDING ? null : sel;

  const snapshot = (): Snapshot => ({ result: c.result, seed: c.seed, basis: c.basis, ranAt: c.ranAt });
  const askRerun = (seed?: string) => (manualN > 0 ? setConfirmRerun({ seed }) : rerun(seed));
  const rerun = (seed?: string) => {
    setConfirmRerun(null);
    const prev = snapshot();
    updateCourse((cur) => runAllocation(s, seed === undefined ? cur : { ...cur, seed }));
    setLast({ msg: seed === undefined ? C().reran : C().redrew, prev });
  };

  const doMove = (id: string, to: string | null) => {
    const from = (c.result ?? []).find((a) => a.id === id)?.course ?? null;
    if (from === to) return;
    const prev = snapshot();
    updateCourse((cur) => moveTo(s, cur, id, to));
    setLast({ msg: C().moved(personLabel(people.get(id)), from ?? C().pending, to ?? C().pending), prev });
    setMoving(null);
  };

  const undo = () => {
    if (!last) return;
    const { prev } = last;
    updateCourse((cur) => ({ ...cur, ...prev }));
    setLast(null);
  };

  const startDrag = (e: PointerEvent, id: string) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    e.preventDefault();
    const sx = e.clientX;
    const sy = e.clientY;
    let active = false;
    const overAt = (x: number, y: number): string | null => (document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')?.dataset.drop ?? null);
    // 所有監聽掛在同一個 AbortController 上，結束（放開、取消、Esc）時一次拿掉（#327）
    const ac = new AbortController();
    // 滑鼠停在同一個目標上不重設狀態，避免整頁一直重繪（#321）
    const overChanged = changeGate<string | null>();
    const stop = () => {
      ac.abort();
      setDrag(null);
    };
    const move = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      active = true;
      const over = overAt(ev.clientX, ev.clientY);
      if (overChanged(over)) setDrag({ id, over });
    };
    const up = (ev: PointerEvent) => {
      const over = active ? overAt(ev.clientX, ev.clientY) : null;
      stop();
      if (over !== null) doMove(id, over === PENDING ? null : over);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') stop();
    };
    window.addEventListener('pointermove', move, { signal: ac.signal });
    window.addEventListener('pointerup', up, { signal: ac.signal });
    window.addEventListener('pointercancel', stop, { signal: ac.signal });
    window.addEventListener('keydown', key, { signal: ac.signal });
  };

  const dropState = (name: string | null): { over: boolean; warn: boolean } => {
    const key = name ?? PENDING;
    if (!drag || drag.over !== key) return { over: false, warn: false };
    const x = name === null ? null : sum.courses.find((k) => k.name === name);
    const cur = (c.result ?? []).find((a) => a.id === drag.id)?.course ?? null;
    return { over: true, warn: !!x && cur !== name && x.filled >= x.capacity };
  };

  const rosterProps = (name: string | null): RosterProps => ({
    name,
    onMove: (id) => setMoving(id),
    onHandle: startDrag,
    dragId: drag?.id ?? null,
    desktop,
    exportable: wide,
  });

  const crow = (co: (typeof sum.courses)[number]) => {
    const ds = dropState(co.name);
    const bad = co.over > 0 || co.suggestClose;
    return (
      <li key={co.name}>
        <button
          type="button"
          class={`crow${sel === co.name ? ' on' : ''}${ds.over ? ' drop-on' : ''}`}
          data-testid="crow"
          data-drop={co.name}
          aria-current={sel === co.name ? 'true' : undefined}
          onClick={() => {
            setSel(co.name);
            if (!wide) setPanel(co.name);
          }}
        >
          <span class="cr-top">
            <strong>{co.name}</strong>
            <span class="cr-tags">
              {co.over > 0 ? <span class="tag warn">{C().overTag(co.over)}</span> : co.full ? <span class="tag">{C().fullTag}</span> : null}
              {co.suggestClose && <span class="tag warn">{C().closeTag(courses.find((k) => k.name === co.name)?.minSize ?? 0)}</span>}
              {ds.warn && <span class="tag warn">{C().dropOver}</span>}
            </span>
            <span class="cr-n">
              {co.filled}{S.slash}{co.capacity}
            </span>
          </span>
          <Bar value={co.filled} max={co.capacity} bad={bad} />
          <span class="rb-note">
            {C().firstCount(co.firstChoice)}
            {(courses.find((k) => k.name === co.name)?.minSize ?? 0) > 0 && ` · ${C().minLine(courses.find((k) => k.name === co.name)?.minSize ?? 0)}`}
          </span>
        </button>
      </li>
    );
  };

  const pendingRow = (
    <li key={PENDING}>
      <button
        type="button"
        class={`crow${sel === PENDING ? ' on' : ''}${dropState(null).over ? ' drop-on' : ''}`}
        data-testid="crow-pending"
        data-drop={PENDING}
        aria-current={sel === PENDING ? 'true' : undefined}
        onClick={() => {
          setSel(PENDING);
          if (!wide) setPanel(PENDING);
        }}
      >
        <span class="cr-top">
          <strong>{C().pending}</strong>
          <span class="cr-tags">
            <span class={`tag${pendingRows.length > 0 ? ' warn' : ''}`}>{C().people(pendingRows.length)}</span>
          </span>
        </span>
        <span class="rb-note">{C().pendingReasons(full, none)}</span>
      </button>
    </li>
  );

  const rate = Math.round(sum.firstRate * 100);

  const seedCard = (
    <div class="card seed-row">
      <div>
        <strong>{C().seed}</strong> <span class="tag" data-testid="seed-value">{c.seed}</span>
        <p class="hint">{C().seedHint}</p>
      </div>
      <div class="btn-row">
        <button class="btn secondary small" type="button" disabled={c.fixed} onClick={() => askRerun(newSeed())} data-testid="redraw">
          {C().redraw}
        </button>
        <button class="btn secondary small" type="button" aria-pressed={c.fixed} onClick={() => updateCourse((cur) => ({ ...cur, fixed: !cur.fixed }))}>
          {c.fixed ? C().unfix : C().fix}
        </button>
      </div>
    </div>
  );
  const ruleCards = (
    <>
      <div class="card">
        <h3>{C().rulesTitle}</h3>
        <p class="hint">{C().rulesSummary(sum.courses.reduce((a, x) => a + x.capacity, 0), list.length)}</p>
        <div class="side-btns">
          <button class="btn secondary small" type="button" onClick={() => setPrioOpen(true)}>
            {C().priority}{S.paren(c.priority.length)}
          </button>
          <button class="btn secondary small" type="button" onClick={props.onRules}>
            {C().editRules}
          </button>
        </div>
      </div>
      <div class="card" data-testid="record">
        <h3>{C().recordTitle}</h3>
        <p class="hint">{C().record(c.seed, sum.courses.reduce((a, x) => a + x.capacity, 0), stampTaipei(c.ranAt))}</p>
      </div>
    </>
  );

  return (
    <div class="course-body course-result">
      {confirmRerun && (
        <Sheet
          confirm
          title={confirmRerun.seed === undefined ? C().rerunConfirmTitle : C().redrawConfirmTitle}
          onClose={() => setConfirmRerun(null)}
          footer={
            <>
              <button class="btn secondary" type="button" onClick={() => setConfirmRerun(null)}>
                {C().cancel}
              </button>
              <button class="btn danger grow" type="button" onClick={() => rerun(confirmRerun.seed)} data-testid="rerun-yes">
                {confirmRerun.seed === undefined ? C().rerunConfirmYes : C().redrawConfirmYes}
              </button>
            </>
          }
        >
          <p>{confirmRerun.seed === undefined ? C().rerunConfirmBody(manualN) : C().redrawConfirmBody(manualN)}</p>
        </Sheet>
      )}
      {stale && (
        <Notice
          kind="warn"
          actions={
            <button class="btn secondary small" type="button" onClick={() => askRerun()}>
              {C().rerun}
            </button>
          }
        >
          {C().stale}
        </Notice>
      )}
      <div class="tiles course-tiles">
        <div class="tile" data-testid="tile-assigned">
          <span class="tile-l">{C().tileAssigned}</span>
          <span class="tile-n">
            {sum.assigned}{S.slash}{sum.total}
          </span>
        </div>
        <div class="tile" data-testid="tile-first">
          <span class="tile-l">{C().tileFirst}</span>
          <span class="tile-n">{rate}%</span>
        </div>
        <div class={`tile${sum.unassigned > 0 ? ' warn' : ''}`} data-testid="tile-pending">
          <span class="tile-l">{C().pending}</span>
          <span class="tile-n">{sum.unassigned}</span>
        </div>
      </div>

      {!phone && seedCard}

      {last && (
        <Notice
          kind="ok"
          actions={
            <button class="btn secondary small" type="button" onClick={undo} data-testid="undo">
              {C().undo}
            </button>
          }
        >
          <span data-testid="move-msg">{last.msg}</span>
        </Notice>
      )}

      <div class="wb crs">
        <nav class="wb-list" aria-label={C().listLabel}>
          <ul class="plain-ul">
            {sum.courses.map(crow)}
            {(!phone || pendingRows.length > 0) && pendingRow}
          </ul>
        </nav>
        {wide && (
          <section class="wb-main">
            <LiveStatus text={extra().nowShowing(selName ?? C().pending)} />
            <Roster {...rosterProps(selName)} />
          </section>
        )}
        {!phone && <aside class="wb-side">{ruleCards}</aside>}
      </div>

      {phone && (
        <details class="card crs-more" data-testid="course-more">
          <summary>
            <strong>{C().moreTitle}</strong>
            <span class="hint">{C().moreSummary(c.seed, sum.courses.reduce((a, x) => a + x.capacity, 0))}</span>
          </summary>
          <div class="stack">
            {seedCard}
            {ruleCards}
          </div>
        </details>
      )}

      {suggest.map((x) => (
        <Notice
          key={x.name}
          kind="warn"
          actions={
            <button
              class="btn secondary small"
              type="button"
              onClick={() => {
                setSel(x.name);
                if (!wide) setPanel(x.name);
              }}
            >
              {C().seeThese(x.filled)}
            </button>
          }
        >
          <span data-testid="close-note">{C().closeNote(x.name, x.filled, courses.find((k) => k.name === x.name)?.minSize ?? 0)}</span>
        </Notice>
      ))}
      {st.courseUnsaved && <p class="hint">{C().unsaved}</p>}

      <ActBar fixed>
        <button class="btn secondary" type="button" onClick={props.onRules}>
          {S.back}
        </button>
        <button class="btn primary grow" type="button" onClick={() => go('output')} data-testid="course-next">
          {C().toOutput}
        </button>
      </ActBar>

      {!wide && panel !== null && (
        <Sheet
          title={panel === PENDING ? C().pending : panel}
          onClose={() => setPanel(null)}
          footer={
            <button class="btn primary grow" type="button" onClick={() => setPanel(null)}>
              {C().done}
            </button>
          }
        >
          <Roster {...rosterProps(panel === PENDING ? null : panel)} />
        </Sheet>
      )}
      {moving !== null && <MoveSheet id={moving} onClose={() => setMoving(null)} onMove={(to) => doMove(moving, to)} />}
      {prioOpen && <PrioritySheet onClose={() => setPrioOpen(false)} />}
    </div>
  );
}

/* ───────── 步驟 3 ───────── */
