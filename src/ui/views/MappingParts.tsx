import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  scaleChoices,
  type ColumnInfo,
  type Role,
  type Scale,
  type ScaleDoubt,
  ignoreAllPending,
  setAllPendingRole,
  pendingCols,
  pendingFacts,
  sortedCols,
  withPending,
  withRole,
} from '../../app/columns';
import { type Session, setSession } from '../../app/store';
import { strings as S } from '../strings';
import { extra } from '../strings-extra';
import { Icon, Notice, RadioGroup } from '../parts/parts';

const CHOICES: Role[] = ['choice', 'comment', 'score', 'ignore'];

/** 「待分類」集中清單（SUR-04）：看不出題型的欄放在列表最上面，一欄一組直接給籌碼；分類前「完成對應」停用。 */
export function PendingCard(props: {
  s: Session;
  setCols: (f: (cols: ColumnInfo[]) => ColumnInfo[]) => void;
  rename: (c: ColumnInfo) => ComponentChildren;
  onMore: (c: ColumnInfo) => void;
}) {
  const { s, setCols } = props;
  const M = S.mapping;
  const pending = pendingCols(s.cols);
  const sorted = sortedCols(s.cols);
  if (pending.length === 0 && sorted.length === 0) return null;
  const done = pending.length === 0;
  const roleName = (r: Role | null) => M.pendChoices[r ?? 'ignore'] ?? M.roles[r ?? 'ignore'] ?? '';
  return (
    <section class={`card pend-card${done ? ' is-done' : ''}`} aria-label={M.pendTitle(pending.length)} data-testid="pending-card">
      <div class="pc-head">
        <span class={`pc-ic ${done ? 'ok' : 'warn'}`}>
          <Icon name={done ? 'check' : 'warn'} />
        </span>
        <h3>{done ? M.pendDoneTitle(sorted.length) : M.pendTitle(pending.length)}</h3>
        {done && <span class="tag ok">{M.pendDoneTag}</span>}
      </div>
      {!done && (
        <>
          <p>{M.pendLead}</p>
          <p class="hint">{M.pendLegend}</p>
          {pending.map((c) => {
            const facts = pendingFacts(s.table, c.index);
            const name = `${c.label}`;
            return (
              <div key={c.index} class="pc-col" data-testid="pending-col">
                <div class="pc-id">
                  <div class="pc-name">
                    <strong>{name}</strong>
                    {props.rename(c)}
                  </div>
                  <p class="hint">{M.pendSamples(c.samples.slice(0, 5).join(extra().mapping.sep) || extra().mapping.noData)}</p>
                </div>
                <p class="hint pc-why">{M.pendWhy(facts.filled, facts.distinct)}</p>
                <RadioGroup keys="focus" class="chips" aria-label={M.pickTitle(name)}>
                  {CHOICES.map((r) => (
                    <button key={r} type="button" role="radio" aria-checked={false} class="chip" onClick={() => setCols((cols) => withRole(cols, c.index, r))}>
                      {M.pendChoices[r]}
                    </button>
                  ))}
                  <button type="button" class="btn ghost small" onClick={() => props.onMore(c)}>
                    {M.pendMore}
                  </button>
                </RadioGroup>
              </div>
            );
          })}
          {pending.length >= 2 && (
            <button type="button" class="btn secondary" onClick={() => setCols((cols) => setAllPendingRole(cols, 'choice'))} data-testid="pend-all-choice">
              {M.pendAllChoice(pending.length)}
            </button>
          )}
          {pending.length >= 2 && (
            <button type="button" class="btn secondary" onClick={() => setCols(ignoreAllPending)} data-testid="pend-all-ignore">
              {M.pendAllIgnore(pending.length)}
            </button>
          )}
        </>
      )}
      {sorted.length > 0 && (
        <div class="pc-done">
          <strong class="small">{M.pendDoneRows(sorted.length)}</strong>
          {sorted.map((c) => (
            <div key={c.index} class="pc-row">
              <Icon name="check" />
              <span class="pc-row-main">
                <strong>{c.label}</strong>
                <span class="hint">{M.pendDoneAs(roleName(c.role))}</span>
              </span>
              <button type="button" class="btn ghost small" onClick={() => setCols((cols) => withPending(cols, c.index))}>
                {M.pendBack}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** 量表上下限請確認（SUR-06）：附各分數筆數；不預選，只在建議那張標「建議」，老師點了才算確認。 */
export function ScaleCard(props: { s: Session; doubt: ScaleDoubt }) {
  const { s, doubt } = props;
  const M = S.mapping;
  const confirmed = s.scaleConfirmed;
  const opts = [
    { key: '1-5', min: 1, max: 5 },
    { key: '0-10', min: 0, max: 10 },
  ] as const;
  const picked = opts.find((o) => s.scale.min === o.min && s.scale.max === o.max);
  const pickedLabel = picked ? M.scaleOptions[picked.key] : '';
  const zeros = doubt.zeros;
  return (
    <section class={`card scale-card${confirmed ? ' is-done' : ''}`} aria-label={M.scaleTitle} data-testid="scale-card">
      <div class="pc-head">
        <span class={`pc-ic ${confirmed ? 'ok' : 'warn'}`}>
          <Icon name={confirmed ? 'check' : 'warn'} />
        </span>
        <h3>{M.scaleTitle}</h3>
        {confirmed && <span class="tag ok">{M.scaleConfirmedTag}</span>}
      </div>
      <div class="sc-grid">
        <div class="sc-left">
          <p>{M.scaleLead(doubt.cols, doubt.total, M.scaleOptions['1-5'], M.scaleOdd(zeros, 0))}</p>
          <div class="sc-hist">
            <strong class="small">{M.scaleHist}</strong>
            {doubt.hist.map((h) => (
              <div key={h.score} class="brow">
                <div class="h">
                  <span class="nm">
                    {M.scaleScore(h.score)}
                    {h.score === 0 && <span class="tag warn">{M.scaleSuspect}</span>}
                  </span>
                  <span class="v">{M.scaleCount(h.n, h.pct)}</span>
                </div>
                <div class="track">
                  <i class={h.score === 0 ? 'tie' : ''} style={{ width: `${Math.max(h.pct, 1)}%` }} />
                </div>
              </div>
            ))}
            {doubt.where.slice(0, 5).map((w) => (
              <p key={w.col} class="hint">
                {M.scaleWhere(w.col, w.n, 0)}
              </p>
            ))}
          </div>
        </div>
        <div class="sc-right">
          <strong class="small" id="scale-ask">
            {M.scaleAsk}
          </strong>
          <RadioGroup class="rcards" aria-labelledby="scale-ask">
            {opts.map((o) => {
              const on = confirmed && picked?.key === o.key;
              const suggest = doubt.suggested.min === o.min && doubt.suggested.max === o.max;
              return (
                <button
                  key={o.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  class={`rcard${on ? ' on' : ''}`}
                  data-testid={`scale-${o.key}`}
                  onClick={() => setSession({ scale: { min: o.min, max: o.max }, scaleConfirmed: true })}
                >
                  <span class="radio" aria-hidden="true" />
                  <span class="rc-main">
                    <strong>
                      {M.scaleOptions[o.key]}
                      {suggest && <span class="tag accent">{M.scaleSuggest}</span>}
                    </strong>
                    <span class="rc-sub">{o.key === '1-5' ? M.scaleOutOfRange(zeros, 0) : M.scaleLegal(zeros, 0)}</span>
                  </span>
                </button>
              );
            })}
          </RadioGroup>
          <p class="hint">{M.scaleNote}</p>
        </div>
      </div>
      {confirmed && <Notice kind="ok">{(picked?.key === '0-10' ? M.scaleDoneLegal : M.scaleDone)(pickedLabel, zeros, 0)}</Notice>}
    </section>
  );
}

/** 量表分段選擇＋「自訂」上下限（Issue #246）。兩欄都是整數、0～1000、最低小於最高才能套用。 */
export function ScaleField({ scale }: { scale: Scale }) {
  const M = S.mapping;
  const [custom, setCustom] = useState<{ min: string; max: string } | null>(null);
  const min = Number(custom?.min || NaN);
  const max = Number(custom?.max || NaN);
  const valid = Number.isInteger(min) && Number.isInteger(max) && min >= 0 && max <= 1000 && min < max;
  const apply = () => {
    if (!valid) return;
    setSession({ scale: { min, max }, scaleConfirmed: true });
    setCustom(null);
  };
  const box = (k: 'min' | 'max', label: string) => (
    <div class="field">
      <label class="label" for={`scale-${k}`}>
        {label}
      </label>
      <input
        id={`scale-${k}`}
        class="input"
        type="number"
        inputMode="numeric"
        min={0}
        max={1000}
        value={custom?.[k] ?? ''}
        onInput={(e) => setCustom((c) => c && { ...c, [k]: (e.target as HTMLInputElement).value })}
        onKeyDown={(e) => e.key === 'Enter' && apply()}
      />
    </div>
  );
  return (
    <div class="field">
      <span class="label" id="scale-l">
        {M.scale}
      </span>
      <RadioGroup class="seg scale-seg" aria-labelledby="scale-l">
        {scaleChoices(scale).map((c) => {
          const on = !custom && scale.min === c.min && scale.max === c.max;
          return (
            <button
              key={`${c.min}-${c.max}`}
              type="button"
              role="radio"
              aria-checked={on}
              class={on ? 'on' : ''}
              onClick={() => {
                setCustom(null);
                setSession({ scale: c, scaleConfirmed: true });
              }}
            >
              {M.scaleRange(c.min, c.max)}
            </button>
          );
        })}
        <button type="button" role="radio" aria-checked={!!custom} class={custom ? 'on' : ''} onClick={() => setCustom({ min: String(scale.min), max: String(scale.max) })}>
          {M.scaleCustom}
        </button>
      </RadioGroup>
      {custom && (
        <div class="scale-custom">
          {box('min', M.scaleMin)}
          {box('max', M.scaleMax)}
          <button type="button" class="btn" disabled={!valid} onClick={apply}>
            {M.scaleApply}
          </button>
          {!valid && (
            <p class="hint" role="alert">
              {M.scaleInvalid}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
