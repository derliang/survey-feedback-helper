// 從 CourseView.tsx 拆出（#337）。
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cleanPrefs } from '../../../core';
import { newSeed } from '../../../app/analysis';
import { courseApplicants, courseList, courseSummary, personLabel } from '../../../app/course-app';
import { updateCourse, useApp } from '../../../app/store';
import { strings as S } from '../../strings';
import { Notice, Sheet, RadioGroup } from '../../parts/parts';
import { moveEnterConfirms } from '../../keys';
import { C, PENDING } from './common';

export function PrioritySheet({ onClose }: { onClose: () => void }) {
  const s = useApp().session!;
  const c = s.course;
  const [q, setQ] = useState('');
  const { list, people } = useMemo(() => courseApplicants(s, c), [s, c]);
  const shown = list.filter((a) => personLabel(people.get(a.id)).includes(q.trim()));
  const toggle = (id: string) =>
    updateCourse((cur) => ({ ...cur, priority: cur.priority.includes(id) ? cur.priority.filter((x) => x !== id) : [...cur.priority, id] }));
  return (
    <Sheet
      title={C().prioTitle(c.priority.length)}
      onClose={onClose}
      footer={
        <button class="btn primary grow" type="button" onClick={onClose}>
          {C().done}
        </button>
      }
    >
      <p class="hint">{C().prioNote}</p>
      <input class="input" type="search" aria-label={C().search} placeholder={C().search} value={q} onInput={(e) => setQ(e.currentTarget.value)} />
      {c.priority.length > 0 && (
        <p class="chosen" data-testid="prio-chosen">
          {C().chosen}
          {c.priority.map((id) => personLabel(people.get(id))).filter(Boolean).join(S.listSep)}
        </p>
      )}
      <ul class="plain-ul prio-list">
        {shown.map((a) => (
          <li key={a.id}>
            <label class="check row52">
              <input type="checkbox" checked={c.priority.includes(a.id)} onChange={() => toggle(a.id)} />
              {personLabel(people.get(a.id))}
            </label>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

export function SeedSheet({ onClose }: { onClose: () => void }) {
  const s = useApp().session!;
  const c = s.course;
  return (
    <Sheet
      title={C().seed}
      onClose={onClose}
      footer={
        <button class="btn primary grow" type="button" onClick={onClose}>
          {C().done}
        </button>
      }
    >
      <p class="hint">{C().seedHint}</p>
      <label class="field">
        <span class="label">{C().seed}</span>
        <input class="input" type="text" value={c.seed} onInput={(e) => updateCourse((cur) => ({ ...cur, seed: e.currentTarget.value }))} />
      </label>
      <button class="btn secondary" type="button" onClick={() => updateCourse((cur) => ({ ...cur, seed: newSeed() }))}>
        {C().newSeed}
      </button>
    </Sheet>
  );
}

/* ───────── 移到… ───────── */

export function MoveSheet(props: { id: string; onClose: () => void; onMove: (to: string | null) => void }) {
  const s = useApp().session!;
  const c = s.course;
  const courses = courseList(s, c);
  const { list, people } = useMemo(() => courseApplicants(s, c), [s, c]);
  const sum = courseSummary(s, c)!;
  const me = (c.result ?? []).find((a) => a.id === props.id);
  const prefs = cleanPrefs(list.find((a) => a.id === props.id)?.prefs ?? [], courses);
  const options: (string | null)[] = [...courses.map((x) => x.name), null];
  const current = me?.course ?? null;
  const [pick, setPick] = useState<string | null | undefined>(undefined);
  const cs = (name: string) => sum.courses.find((x) => x.name === name)!;

  // 監聽只掛一次；按鍵當下要用的值放在 ref（#318）
  const live = useRef({ pick, options, current, onMove: props.onMove });
  live.current = { pick, options, current, onMove: props.onMove };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { pick, options, current, onMove } = live.current;
      const idx = pick === undefined ? -1 : options.indexOf(pick);
      const down = e.key === 'ArrowDown' || e.key === 'ArrowRight';
      if (down || e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = down ? 1 : -1;
        let n = idx;
        for (let k = 0; k < options.length; k++) {
          n = (n + step + options.length) % options.length;
          if (options[n] !== current) break;
        }
        setPick(options[n] as string | null);
        requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-move-opt][aria-checked="true"]')?.focus());
      } else if (moveEnterConfirms(e.key, e.target as HTMLElement | null, pick !== undefined)) {
        // 只有焦點在選項列上才確認；✕、取消等按鈕照原本的作用
        e.preventDefault();
        onMove(pick as string | null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const label = personLabel(people.get(props.id));
  /** 選項列單行：人數／名額＋短標籤（已滿、第 N 志願、目前所在）；較長的超額說明在選取後以一行提示出現。 */
  const tags = (name: string | null): { text: string; kind?: string }[] => {
    if (name === null) return [];
    const x = cs(name);
    const r = prefs.indexOf(name);
    if (name === current) return [{ text: C().hereTag }];
    return [...(x.filled >= x.capacity ? [{ text: C().fullTag, kind: 'warn' }] : []), ...(r >= 0 ? [{ text: C().rankTag(r + 1) }] : [])];
  };
  const target = pick !== undefined && pick !== null ? cs(pick) : null;
  const overBy = target && pick !== current ? target.filled + 1 - target.capacity : 0;

  return (
    <Sheet
      title={current === null ? C().putIn(label) : C().moveTitle(label)}
      onClose={props.onClose}
      footer={
        <>
          <button class="btn secondary" type="button" onClick={props.onClose}>
            {C().cancel}
          </button>
          <button class="btn primary grow" type="button" disabled={pick === undefined} onClick={() => pick !== undefined && props.onMove(pick)} data-testid="move-confirm">
            {pick === undefined ? C().pickFirst : pick === null ? C().moveToPending : C().moveTo(pick)}
          </button>
        </>
      }
    >
      <p class="hint">{current === null ? C().nowPending : C().nowIn(current, me?.rank ?? null)}</p>
      <RadioGroup keys="none" aria-label={C().moveTitle(label)} class="opt-list">
        {options.map((name) => {
          const on = pick === name;
          const here = name === current;
          return (
            <button
              key={name ?? PENDING}
              type="button"
              role="radio"
              aria-checked={on}
              aria-disabled={here}
              disabled={here}
              data-move-opt=""
              class={`opt move-opt${on ? ' on' : ''}`}
              onClick={() => setPick(name)}
            >
              <span class="radio" aria-hidden="true" />
              <span class="mo-main">
                <strong>{name ?? C().pending}</strong>
                {name !== null && <span class="rb-note">{`${cs(name).filled}${S.slash}${cs(name).capacity}`}</span>}
                {tags(name).map((t) => (
                  <span key={t.text} class={`tag${t.kind ? ` ${t.kind}` : ''}`}>
                    {t.text}
                  </span>
                ))}
              </span>
            </button>
          );
        })}
      </RadioGroup>
      {overBy > 0 && target && pick !== null && pick !== undefined && <Notice kind="warn">{C().overNote(pick, target.filled + 1, target.capacity, overBy)}</Notice>}
    </Sheet>
  );
}

/* ───────── 名單 ───────── */
