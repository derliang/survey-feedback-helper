import { useState } from 'preact/hooks';
import { type CheckKey, applicableChecks, canGoStats, checkCounts, checkReport } from '../../app/progress';
import { go, setSession, useApp } from '../../app/store';
import { strings as S } from '../strings';
import { ActBar, Notice, RadioGroup } from '../parts/parts';
import { extra } from '../strings-extra';
import { vt } from '../strings-vote';
import { cellText, isBlankCell, isDayFirstColumn, parseTimestamp } from '../../core';
import type { DuplicateGroup } from '../../core';
import type { Session } from '../../app/store';

type DupChoice = 'last' | 'first' | 'none';

/** 同人多票：兩份（或更多份）並排，列出每份的時間與各投給誰，預設只算最後一份（DESIGN 5.14、D47）。 */
function VoteDup({ s, g, onApply, rowNo }: { s: Session; g: DuplicateGroup; onApply: (excludeIds: number[]) => void; rowNo: (id: number) => number }) {
  const V = vt().dup;
  const [choice, setChoice] = useState<DupChoice>('last');
  const ts = s.cols.find((c) => c.role === 'timestamp');
  const choiceCols = s.cols.filter((c) => c.role === 'choice');
  const timeOf = (id: number) => (ts ? s.table.rows[id]?.[ts.index] ?? null : null);
  // 先後：全部時間可解析才用時間，否則依資料列順序（與 decideInclusion 同一套）
  const ids = [...g.ids].sort((a, b) => a - b);
  const dayFirst = ts ? isDayFirstColumn(s.table.rows.map((r) => r[ts.index] ?? null)) : false;
  const times = ids.map((id) => parseTimestamp(timeOf(id), dayFirst));
  const sorted = times.every((x) => x !== null) ? [...ids].sort((a, b) => (times[ids.indexOf(a)] as number) - (times[ids.indexOf(b)] as number) || a - b) : ids;
  const keep = choice === 'last' ? sorted[sorted.length - 1] : choice === 'first' ? sorted[0] : undefined;
  const excludeIds = ids.filter((id) => id !== keep);
  const radios: [DupChoice, string][] = [['last', V.last], ['first', V.first], ['none', V.none]];
  return (
    <>
      <div class="dup-copies" data-testid="dup-copies">
        {sorted.map((id, i) => {
          const picks = choiceCols.map((c) => {
            const v = s.table.rows[id]?.[c.index] ?? null;
            return [c.label, isBlankCell(v) ? V.noPick : cellText(v)] as const;
          });
          const tv = timeOf(id);
          const on = keep === id;
          return (
            <div key={id} class={`dup-copy${on ? ' on' : ''}`}>
              <strong>
                {V.copy(i + 1)}
                {on && <span class="tag accent">{V.chosen}</span>}
              </strong>
              <span class="hint">
                {V.rowAt(rowNo(id))}・{isBlankCell(tv) ? V.noTime : V.time(cellText(tv))}
              </span>
              <ul class="plain-list">
                {picks.map(([label, who]) => (
                  <li key={label}>
                    {label}{S.colon}{who}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <RadioGroup aria-label={V.pickLegend(g.label)} class="dup-choices">
        {radios.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={choice === k} class={`dup-radio${choice === k ? ' on' : ''}`} onClick={() => setChoice(k)}>
            <span class="dot" aria-hidden="true" />
            {label}
          </button>
        ))}
      </RadioGroup>
      <p class="hint">{choice === 'none' ? V.whyNone : V.why}</p>
      <div class="btn-row">
        <button class="btn primary small" type="button" onClick={() => onApply(choice === 'none' ? ids : excludeIds)}>
          {V.apply}
        </button>
      </div>
    </>
  );
}

export function CheckView() {
  const s = useApp().session;
  const [showClean, setShowClean] = useState(false);
  if (!s) return null;
  const report = checkReport(s);
  const counts = checkCounts(report);
  const keys = applicableChecks(s);
  const found = keys.filter((k) => counts[k] > 0);
  const clean = keys.filter((k) => counts[k] === 0);

  const mark = (k: CheckKey) => setSession((cur) => ({ checkHandled: cur.checkHandled.includes(k) ? cur.checkHandled : [...cur.checkHandled, k] }));
  const exclude = (ids: number[]) => setSession((cur) => ({ excluded: [...new Set([...cur.excluded, ...ids])] }));
  const rowNo = (id: number) => id + 2;

  const detail = (k: CheckKey) => {
    if (k === 'duplicates') {
      return (
        <>
          <p class="hint">{S.check.leadDup}</p>
          <ul class="issue-list">
            {report.duplicates.map((g) => {
              const who = g.label;
              const sorted = [...g.ids].sort((a, b) => a - b);
              return (
                <li key={g.key} class="issue">
                  <strong>{S.check.dupDetail(who, g.ids.length)}</strong>
                  <span class="hint">{extra().check.rows(sorted.map(rowNo).join(extra().check.sep))}</span>
                  {g.seatConflict && <Notice kind="warn">{S.check.dupSeatNote}</Notice>}
                  {s.kind === 'vote' ? (
                    <VoteDup s={s} g={g} onApply={exclude} rowNo={rowNo} />
                  ) : (
                  <div class="btn-row">
                    <button class={`btn ${g.seatConflict ? 'secondary' : 'primary'} small`} type="button" onClick={() => exclude(sorted.slice(0, -1))}>
                      {S.check.keepLast}
                    </button>
                    <button class="btn secondary small" type="button" onClick={() => exclude(sorted.slice(1))}>
                      {S.check.keepFirst}
                    </button>
                    <button class="btn secondary small" type="button" onClick={() => exclude(sorted)}>
                      {S.check.excludeBoth}
                    </button>
                  </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      );
    }
    if (k === 'titles') {
      return (
        <ul class="issue-list">
          {report.titleClusters.map((cl) => (
            <li key={cl.canonical} class="issue">
              <strong>{cl.variants.map((v) => `${S.quote(v.text)}×${v.count}`).join(S.listSep)}</strong>
              <div class="btn-row">
                <button
                  class="btn primary small"
                  type="button"
                  onClick={() => setSession((cur) => ({ titleMerges: { ...cur.titleMerges, ...Object.fromEntries(cl.variants.map((v) => [v.text, cl.canonical])) } }))}
                >
                  {S.check.merge}{S.quote(cl.canonical)}
                </button>
              </div>
            </li>
          ))}
        </ul>
      );
    }
    if (k === 'targets') {
      return (
        <>
          <p class="hint">{S.check.leadTargets}</p>
          <ul class="plain-list">
            {report.singleTargets.map((t) => (
              <li key={t.id}>{S.check.targetLine(rowNo(t.id), t.name, t.similarTo)}</li>
            ))}
          </ul>
          <button class="btn secondary small" type="button" onClick={() => mark(k)}>
            {S.check.markHandled}
          </button>
        </>
      );
    }
    const lines =
      k === 'scores'
        ? report.invalidScores.map((i) => S.check.scoreLine(rowNo(i.id), i.value, i.kind))
        : k === 'blanks'
          ? report.blanks.map((b) => S.check.blankFields(rowNo(b.id), b.fields.length))
          : report.badTimestamps.map((id) => S.check.rowLine(rowNo(id)));
    return (
      <>
        <ul class="plain-list">
          {lines.slice(0, 50).map((l) => (
            <li key={l}>{l}</li>
          ))}
          {lines.length > 50 && <li>{extra().check.more(lines.length - 50)}</li>}
        </ul>
        <button class="btn secondary small" type="button" onClick={() => mark(k)}>
          {S.check.markHandled}
        </button>
      </>
    );
  };

  return (
    <div class="view">
      <h2>{S.check.title}</h2>
      {s.excluded.length > 0 && <Notice kind="info">{S.check.excludedN(s.excluded.length)}</Notice>}
      {s.table.dropped && s.table.dropped.length > 0 && <Notice kind="info">{S.check.droppedRows(s.table.dropped.join(S.listSep))}</Notice>}
      {/* 有發現的展開成卡片排在最上面，沒有發現的收成一張（5.47 U8） */}
      {found.map((k) => {
        const handled = s.checkHandled.includes(k);
        return (
          <section key={k} class={`card check-card${handled ? '' : ' attn'}`} data-testid="check-card">
            <div class="check-head">
              <span class={`tag ${handled ? 'ok' : 'warn'}`} data-testid={handled ? undefined : 'check-pending'}>
                {handled ? S.check.handled : `${S.check.pending} ${counts[k]}`}
              </span>
              <h3>{S.check.rows[k][0]}</h3>
            </div>
            <p class="rb-note">{S.check.rows[k][1]}</p>
            {detail(k)}
          </section>
        );
      })}
      {clean.length > 0 && (
        <section class="card check-card" data-testid="check-clean">
          <div class="check-head">
            <span class="tag ok" aria-hidden="true">✓</span>
            <h3>{found.length === 0 ? S.check.allClean(clean.length) : S.check.restClean(clean.length)}</h3>
            <button class="btn quiet" type="button" aria-expanded={showClean} onClick={() => setShowClean(!showClean)}>
              {S.check.showClean}
            </button>
          </div>
          {showClean ? (
            <ul class="check-list">
              {clean.map((k) => (
                <li key={k} class="check-row clean">
                  <div class="rowbtn">
                    <span class="rb-main">
                      <strong>{S.check.rows[k][0]}</strong>
                      <span class="rb-note">{S.check.noneFound}</span>
                    </span>
                    <span class="tag ok">{S.check.clean}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div class="chips">
              {clean.map((k) => (
                <span key={k} class="tag">
                  {S.check.rows[k][0]}
                </span>
              ))}
            </div>
          )}
        </section>
      )}
      <ActBar fixed>
        <button class="btn secondary" type="button" onClick={() => go('prepare')}>
          {S.check.back}
        </button>
        <button class="btn primary grow" type="button" disabled={!canGoStats(s)} onClick={() => go('stats')}>
          {S.prep.toStats}
        </button>
      </ActBar>
    </div>
  );
}
