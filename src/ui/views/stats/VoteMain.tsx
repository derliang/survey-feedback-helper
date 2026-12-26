// 從 StatsView.tsx 拆出（#337）。
import { useState } from 'preact/hooks';
import { type PositionResult, type VoteResult, isElection, newSeed, voteGuardPending, multiElected } from '../../../app/analysis';
import { setStats, useAppSelector } from '../../../app/store';
import { countedBallots } from '../../../core';
import { barsSvg } from '../../chart-svg';
import { strings as S } from '../../strings';
import { Icon, Notice } from '../../parts/parts';
import { extra } from '../../strings-extra';
import { vt } from '../../strings-vote';
import { VoteGuard } from '../VoteGuard';
import { TallyProjector } from '../TallyProjector';
import { CandidatePick } from './CandidatePick';
import { ui } from './common';
import { ImageSave } from './ChartFigure';
import { Tile } from './Parts';

/** 當選名額小步進器：−、數字、＋（取代拉滿寬的輸入框）。 */
function SeatStepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const clamp = (n: number) => Math.min(20, Math.max(1, n));
  return (
    <div class="stepper-num" role="group" aria-label={S.stats.seats}>
      <span class="stepper-l">{S.stats.seats}</span>
      <button class="icbtn" type="button" aria-label={ui().seatsDec} disabled={value <= 1} onClick={() => onChange(clamp(value - 1))}>
        <span aria-hidden="true">−</span>
      </button>
      <output class="stepper-v" data-testid="seats-value" aria-live="polite">
        {value}
      </output>
      <button class="icbtn" type="button" aria-label={ui().seatsInc} disabled={value >= 20} onClick={() => onChange(clamp(value + 1))}>
        <span aria-hidden="true">＋</span>
      </button>
    </div>
  );
}

export function VoteMain({ v, sel }: { v: VoteResult; sel: string; wide: boolean }) {
  const st = { stats: useAppSelector((a) => a.stats), dirty: useAppSelector((a) => a.dirty), demo: useAppSelector((a) => a.session?.demo ?? false) };
  const [tallying, setTallying] = useState(false);
  const p = v.positions.find((x) => String(x.col.index) === sel) ?? v.positions[0];
  if (!p) return <p class="hint">{S.stats.noData}</p>;
  const counts = { multi: 0, self: 0, time: 0, blank: 0 };
  for (const i of v.issues) counts[i.kind] += i.kind === 'multi' ? 1 : i.ballotIds.length;
  const any = counts.multi + counts.self + counts.time + counts.blank > 0;
  const pendingGuard = voteGuardPending(v, st.stats);
  const gated = pendingGuard.length > 0;
  const multi = multiElected(v.positions);
  const elected = new Set(p.election.elected);
  const tied = new Set(p.election.tied);
  const alts = new Set(p.election.alternates);
  const tiedVotes = p.tally.rows.find((r) => tied.has(r.name))?.votes ?? 0;
  // 當選者固定在前（同票時當選者排在落選者前面），避免第一列是落選者
  const rows = [...p.tally.rows].sort((a, b) => Number(elected.has(b.name)) - Number(elected.has(a.name)) || b.votes - a.votes);
  const total = rows.reduce((n, r) => n + r.votes, 0);
  const maxVotes = Math.max(1, ...rows.map((r) => r.votes));
  const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 100));
  // 唱票的候選人用姓名順序排，不用票數排，避免一開場就洩漏名次
  const tallyNames = p.tally.rows.filter((r) => r.votes > 0).map((r) => r.name).sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
  const electedText = p.election.elected.join(S.listSep) || '—';
  const imgSvg = barsSvg(
    rows.map((r) => ({ label: r.name, value: r.votes, note: S.stats.votes(r.votes), strong: elected.has(r.name) })),
    { title: p.col.label, w: 560, emphasis: true },
  );
  return (
    <>
      {any && <VoteGuard v={v} />}
      {!gated && multi.length > 0 && <Notice kind="warn">{vt().multiElected(multi.map((m) => `${m.name}${S.paren(m.positions.join(S.listSep))}`).join(S.clauseSep))}</Notice>}
      {gated ? (
        <section class="card guard-gate" data-testid="vote-gate">
          <Notice kind="warn" title={vt().guard.gateTitle(pendingGuard.length)}>
            {vt().guard.gateBody}
          </Notice>
        </section>
      ) : (
      <section class="card vote-result" data-testid="vote-result" aria-label={p.col.label}>
        <header class="vote-head">
          <h3>{p.col.label}</h3>
          <SeatStepper value={p.seats} onChange={(n) => setStats({ seats: { ...st.stats.seats, [p.col.index]: n } })} />
        </header>
        <CandidatePick key={p.col.index} p={p} hasRoster={v.hasRoster} />
        {p.mode === 'list' && p.tally.invalid > 0 && (
          <Notice kind="warn">{vt().cand.offList(p.tally.invalid, p.tally.offList.map((x) => vt().cand.offItem(x.name, x.votes)).join(S.listSep))}</Notice>
        )}
        <div class="tiles">
          <Tile label={extra().stats.ballots} value={String(countedBallots(p.tally))} />
          <div class="tile on-soft">
            <span class="tile-l">{isElection(p) ? S.stats.elected : vt().cand.most}</span>
            <span class={`tile-n${[...electedText].length > 7 ? ' long' : ''}`}>{electedText}</span>
          </div>
        </div>
        <div class="vote-bars" role="list">
          {rows.map((r) => {
            const isElected = elected.has(r.name);
            const isTied = tied.has(r.name);
            return (
              <div key={r.name} class="brow" role="listitem">
                <div class="h">
                  <span class="nm">
                    {r.name}
                    {isElected && isElection(p) && <span class="tag accent">{S.stats.elected}</span>}
                    {alts.has(r.name) && <span class="tag">{vt().rules.alternate}</span>}
                    {isTied && <span class="tag warn">{S.stats.tied}</span>}
                  </span>
                  <span class="v">{`${S.stats.votes(r.votes)} · ${pct(r.votes)}%`}</span>
                </div>
                <div class="track">
                  <i class={isElected ? 'win' : isTied ? 'tie' : ''} style={{ width: `${Math.max(2, Math.round((r.votes / maxVotes) * 100))}%` }} />
                </div>
              </div>
            );
          })}
        </div>
        {p.election.alternates.length > 0 && <p class="hint">{vt().rules.alternatesLine(p.election.alternates.join(S.listSep))}</p>}
        {p.election.tied.length > 0 && st.stats.voteRules.tie === 'manual' && <ManualTie p={p} />}
        {p.election.tied.length > 0 && p.election.draw && (
          <Notice
            kind="info"
            title={S.stats.tied}
            actions={
              <button class="btn secondary small" type="button" onClick={() => setStats({ seed: newSeed() })}>
                {S.stats.reseed}
              </button>
            }
          >
            {S.stats.drawn(p.election.tied.join(S.listSep), tiedVotes, p.election.tied.filter((n) => elected.has(n)).join(S.listSep))}
            <br />
            {st.demo ? S.stats.drawnNoteDemo : st.dirty ? S.stats.drawnNoteUnsaved : S.stats.drawnNote}
          </Notice>
        )}
        {p.multiPick > 0 && <p class="hint">{isElection(p) ? vt().rules.multiPick(p.multiPick) : vt().rules.multiPickItems(p.multiPick)}</p>}
        {p.mode !== 'list' && p.tally.invalid > 0 && <p class="hint">{S.stats.invalidVotes(p.tally.invalid)}</p>}
        {p.tally.abstain > 0 && <p class="hint">{S.stats.abstain(p.tally.abstain)}</p>}
        {v.inclusion.rowOrderBallots.length > 0 && (
          <p class="hint" data-testid="row-order-hint">
            <Icon name="info" />
            <span>{S.stats.rowOrder(v.inclusion.rowOrderBallots.length)}</span>
          </p>
        )}
        <ImageSave svg={imgSvg} note={S.stats.votes(total)} />
        <div class="tally-open" data-testid="tally-open">
          <button class="btn secondary" type="button" onClick={() => setTallying(true)}>
            {vt().tally.open}
          </button>
          <span class="hint">{vt().tally.openHelp}</span>
        </div>
      </section>
      )}
      {tallying && (
        <TallyProjector
          title={p.col.label}
          names={tallyNames}
          expected={tallyNames.map((n) => p.tally.rows.find((r) => r.name === n)?.votes ?? 0)}
          total={p.tally.validBallots}
          onClose={() => setTallying(false)}
        />
      )}
      {!any && (
        <p class="ok-line" data-testid="vote-no-issue">
          <Icon name="check" />
          <span>{S.stats.noIssue}</span>
        </p>
      )}
    </>
  );
}

function ManualTie({ p }: { p: PositionResult }) {
  const st = { stats: useAppSelector((a) => a.stats) };
  const R = vt().rules;
  const chosen = st.stats.tieManual[p.col.index] ?? [];
  const slots = p.seats - p.election.certain.length;
  const toggle = (name: string, on: boolean) => {
    const next = on ? [...chosen.filter((n) => n !== name), name] : chosen.filter((n) => n !== name);
    setStats({ tieManual: { ...st.stats.tieManual, [p.col.index]: next } });
  };
  return (
    <div class="manual-pick" data-testid="manual-tie">
      <strong>{R.manualTitle(Math.max(0, slots - chosen.length))}</strong>
      {p.election.tied.map((n) => (
        <label key={n} class="guard-toggle">
          <input type="checkbox" checked={chosen.includes(n)} disabled={!chosen.includes(n) && chosen.length >= slots} onChange={(e) => toggle(n, (e.target as HTMLInputElement).checked)} />
          {n}
        </label>
      ))}
      {p.election.pendingManual && <p class="hint">{R.manualPending}</p>}
    </div>
  );
}
