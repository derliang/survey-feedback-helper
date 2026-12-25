// 票選一題的候選人：目前模式的按鈕與三選一面板（DESIGN 5.48）。手機、平板用共用面板，桌機在原地展開。
import { useEffect, useRef, useState } from 'preact/hooks';
import { type CandidateMode, type PositionResult } from '../../../app/analysis';
import { setStats, useAppSelector } from '../../../app/store';
import { normalizeName } from '../../../core';
import { Icon, RadioGroup, Sheet, useDesktop } from '../../parts/parts';
import { strings as S } from '../../strings';
import { vt } from '../../strings-vote';

const MODES: readonly CandidateMode[] = ['roster', 'list', 'text'];

/** 呼叫端要用題目當 key：換題時面板關閉、草稿丟掉。 */
export function CandidatePick({ p, hasRoster }: { p: PositionResult; hasRoster: boolean }) {
  const C = vt().cand;
  const saved = useAppSelector((a) => a.stats.candidates);
  const desktop = useDesktop();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<CandidateMode>(p.mode);
  const [list, setList] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const items = useRef<HTMLUListElement>(null);
  const has = (l: readonly string[], name: string) => l.some((x) => normalizeName(x) === normalizeName(name));

  const start = () => {
    setMode(p.mode);
    setList(saved?.[p.col.index]?.list ?? p.answers.map((a) => a.name));
    setText('');
    setNote('');
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    if (desktop) btn.current?.focus();
  };
  const inline = open && desktop;
  useEffect(() => {
    if (inline) panel.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
  }, [inline]);

  const typed = text.trim();
  const add = () => {
    if (normalizeName(typed) === '') return;
    if (has(list, typed)) return setNote(C.dup(typed));
    setList([...list, typed]);
    setText('');
    setNote('');
  };
  // 打好字還沒按「加入」就按「套用」：一起算進清單，不悄悄丟掉
  const full = normalizeName(typed) !== '' && !has(list, typed) ? [...list, typed] : list;
  const blocked = mode === 'list' && full.length === 0;
  const apply = () => {
    const keep = mode === 'list' ? full : saved?.[p.col.index]?.list;
    setStats({ candidates: { ...saved, [p.col.index]: { mode, ...(keep ? { list: keep } : {}) } } });
    close();
  };
  const votes = new Map(p.answers.map((a) => [normalizeName(a.name), a.votes]));

  const body = (
    <>
      <RadioGroup class="rcards" aria-label={C.group}>
        {MODES.map((m) => {
          const off = m === 'roster' && !hasRoster;
          return (
            <button key={m} type="button" role="radio" aria-checked={mode === m} disabled={off} class={`rcard${mode === m ? ' on' : ''}`} onClick={() => setMode(m)}>
              <span class="radio" aria-hidden="true" />
              <span class="rc-main">
                <strong>{C.modes[m][0]}</strong>
                <span class="rc-sub">{off ? C.noRoster : C.modes[m][1]}</span>
              </span>
            </button>
          );
        })}
      </RadioGroup>
      {mode === 'list' && (
        <div class="cand-edit" data-testid="cand-edit">
          <p class="hint">{C.lead}</p>
          <ul class="plain-list cand-items" aria-label={C.items} tabIndex={-1} ref={items}>
            {list.map((name) => (
              <li key={name}>
                <strong>{name}</strong>
                <span class="hint">{S.stats.votes(votes.get(normalizeName(name)) ?? 0)}</span>
                <button
                  class="icbtn"
                  type="button"
                  aria-label={C.remove(name)}
                  onClick={() => {
                    setList(list.filter((x) => x !== name));
                    setNote('');
                    items.current?.focus();
                  }}
                >
                  <span aria-hidden="true">✕</span>
                </button>
              </li>
            ))}
          </ul>
          <div class="cand-add">
            <input
              class="input"
              type="text"
              aria-label={C.add}
              placeholder={C.add}
              value={text}
              onInput={(e) => {
                setText((e.target as HTMLInputElement).value);
                setNote('');
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.isComposing) return;
                e.preventDefault();
                add();
              }}
            />
            <button class="btn secondary" type="button" onClick={add}>
              {C.addBtn}
            </button>
          </div>
          <p class="hint" role="status">
            {note || (blocked ? C.empty : '')}
          </p>
        </div>
      )}
    </>
  );
  const foot = (
    <>
      <button class="btn secondary cand-cancel" type="button" onClick={close}>
        {C.cancel}
      </button>
      <button class="btn primary" type="button" disabled={blocked} onClick={apply}>
        {C.apply}
      </button>
    </>
  );
  const title = C.title(p.col.label);
  return (
    <>
      <div class="cand-row" data-testid="cand-row">
        <span class="hint">{C.label}</span>
        <button ref={btn} class="btn secondary cand-btn" type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${C.label}${S.colon}${C.modes[p.mode][0]}`} onClick={() => (open ? close() : start())}>
          {C.modes[p.mode][0]}
          <Icon name="chevron" />
        </button>
        {p.auto && p.mode === 'text' && <span class="hint">{C.auto}</span>}
      </div>
      {inline && (
        <div
          class="cand-pop"
          role="dialog"
          aria-label={title}
          ref={panel}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            close();
          }}
        >
          <h4>{title}</h4>
          {body}
          <div class="cand-foot">{foot}</div>
        </div>
      )}
      {open && !desktop && (
        <Sheet title={title} onClose={close} footer={foot}>
          {body}
        </Sheet>
      )}
    </>
  );
}
