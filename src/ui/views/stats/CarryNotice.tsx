// 重開同一份問卷時，統計頁最上面的「沿用上次的統計設定」提示與明細（DESIGN 5.50）。
import { useLayoutEffect, useState } from 'preact/hooks';
import { type VoteResult, voteGuardPending } from '../../../app/analysis';
import { checkCarry } from '../../../app/stats-check';
import { type StatsCarry, hasLost } from '../../../app/stats-memory';
import { type Session, resetStats, set, settleStatsCarry, useAppSelector } from '../../../app/store';
import { DEFAULT_VOTE_RULES } from '../../../core/vote-rules';
import { strings as S } from '../../strings';
import { ct } from '../../strings-carry';
import { vt } from '../../strings-vote';
import { Notice, Sheet } from '../../parts/parts';

/** 資料和上次不同時，先重算票數核對防弊確認與指定當選人；畫面畫出來之前就做完。統計頁與輸出頁都要用。 */
export function useCarryCheck(s: Session | null): void {
  const carry = useAppSelector((a) => a.statsCarry);
  const stats = useAppSelector((a) => a.stats);
  useLayoutEffect(() => {
    if (s?.kind === 'vote' && carry?.pending) settleStatsCarry(checkCarry(s, stats, carry));
  }, [s, carry, stats]);
}

const n = (o: object | undefined): number => Object.keys(o ?? {}).length;

/** 沿用了哪些項目：短名（提示框用）與完整內容（明細用）。 */
function carryItems(s: Session, c: StatsCarry): { brief: string; name: string; detail: string }[] {
  const C = ct();
  const o = c.applied;
  const label = (i: string | number) => s.cols.find((x) => x.index === Number(i))?.label ?? s.table.headers[Number(i)] ?? '';
  const per = <T,>(m: Record<number, T>, text: (v: T) => string) => Object.entries(m).map(([i, v]) => `${label(i)}${S.colon}${text(v)}`).join(S.clauseSep);
  const out: { brief: string; name: string; detail: string }[] = [];
  const add = (on: boolean, name: string, detail: () => string, brief = name) => on && out.push({ brief, name, detail: detail() });
  if (s.kind !== 'vote') {
    const multi = Object.entries(o.multi);
    add(o.reversed.length > 0, C.items.reversed, () => o.reversed.map(label).join(S.listSep), C.brief.reversed(o.reversed.length));
    add(o.trim > 0, C.items.trim, () => S.stats.trimOne, C.brief.trim);
    add(multi.length > 0, C.items.multi, () => multi.map(([i, on]) => (on ? C.multiOn : C.multiOff)(label(i))).join(S.listSep), C.brief.multi(multi.length));
    return out;
  }
  const r = o.voteRules;
  const kinds = vt().guard.kinds;
  const values = Object.values(o.ballotOverrides);
  const [inc, exc] = [values.filter((x) => x).length, values.filter((x) => !x).length];
  add(n(o.seats) > 0, C.items.seats, () => per(o.seats, String));
  add(true, C.items.seed, () => o.seed);
  add(JSON.stringify({ ...DEFAULT_VOTE_RULES, ...r }) !== JSON.stringify(DEFAULT_VOTE_RULES), C.items.rules, () =>
    [
      `${kinds.multi[0]}${S.colon}${S.stats.ruleMultiOpts[r.multi]}`,
      `${kinds.self[0]}${S.colon}${S.stats.ruleSelfOpts[r.self]}`,
      `${kinds.time[0]}${S.colon}${S.stats.ruleTimeOpts[r.time]}`,
      ...(r.oneVote ? [] : [C.noOneVote]),
      ...(r.alternates > 0 ? [C.alternates(r.alternates)] : []),
      `${vt().rules.tie}${S.colon}${vt().rules.tieOpts[r.tie]}`,
    ].join(S.clauseSep),
  );
  add(o.guardDone.length > 0, C.items.guard, () => o.guardDone.map((k) => kinds[k][0]).join(S.listSep));
  add(values.length > 0, C.items.ballots, () => [...(exc ? [C.excluded(exc)] : []), ...(inc ? [C.included(inc)] : [])].join(S.listSep));
  add(n(o.candidates) > 0, C.items.candidates, () => per(o.candidates ?? {}, (x) => (x.mode === 'list' ? (x.list ?? []).join(S.listSep) : vt().cand.modes[x.mode][0])));
  add(r.tie === 'manual' && n(o.tieManual) > 0, C.items.tie, () => per(o.tieManual, (x) => x.join(S.listSep)));
  return out;
}

function dateText(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? ct().date(y === new Date().getFullYear() ? null : y, m, d) : iso;
}

/** 兩種提示只出一個：有設定沒沿用時是警示，其餘是一般提示。 */
export function CarryNotice({ s, vote }: { s: Session; vote: VoteResult | null }) {
  const carry = useAppSelector((a) => a.statsCarry);
  const stats = useAppSelector((a) => a.stats);
  const [open, setOpen] = useState(false);
  if (!carry || carry.pending) return null;
  const C = ct();
  const L = C.lost;
  const { lost } = carry;
  const warn = hasLost(lost);
  const items = carryItems(s, carry);
  if (!warn && items.length === 0) return null;
  const date = dateText(carry.saved.savedAt);
  const names = items.map((x) => x.brief).join(S.listSep);
  const reset = () => {
    setOpen(false);
    resetStats();
    set({ toast: C.resetDone });
  };
  const recheck = () => {
    const card = document.querySelector<HTMLElement>('[data-testid="vote-guard"]');
    card?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    card?.querySelector<HTMLElement>('.guard-row .rowbtn:not([disabled])')?.focus({ preventScroll: true });
  };
  // 防弊還沒全部決定時不提抽籤，免得先透露有同票
  const drawn = vote !== null && voteGuardPending(vote, stats).length === 0 && vote.positions.some((p) => p.election.draw);
  const canRecheck = vote !== null && vote.issues.length > 0 && lost.ballots + lost.guard.length > 0;
  return (
    <div data-testid="stats-carry">
      <Notice
        kind={warn ? 'warn' : 'info'}
        title={warn ? C.warnTitle : C.title}
        actions={
          <>
            {canRecheck && (
              <button class="btn secondary small" type="button" onClick={recheck}>
                {C.recheck}
              </button>
            )}
            {items.length > 0 && (
              <button class="btn secondary small" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
                {C.see}
              </button>
            )}
            {!warn && (
              <button class="btn ghost small" type="button" onClick={reset}>
                {C.reset}
              </button>
            )}
          </>
        }
      >
        {warn ? (
          <>
            {lost.ballots > 0 && L.ballots(lost.ballots)}
            {lost.guard.length > 0 && L.guard(lost.guard.map((k) => vt().guard.kinds[k][0]).join(S.listSep))}
            {lost.tie.length > 0 && L.tie(lost.tie.join(S.listSep))}
            {lost.cols.length > 0 && L.cols(lost.cols.join(S.listSep))}
            {drawn && L.draw}
          </>
        ) : carry.touched ? (
          C.bodyTouched(names, date)
        ) : (
          C.body(names, date)
        )}
      </Notice>
      {open && (
        <Sheet
          title={C.sheetTitle}
          onClose={() => setOpen(false)}
          footer={
            <>
              <button class="btn secondary" type="button" onClick={reset}>
                {C.reset}
              </button>
              <button class="btn primary" type="button" onClick={() => setOpen(false)}>
                {C.ok}
              </button>
            </>
          }
        >
          <p class="meta">{C.sheetLead(date)}</p>
          <dl class="carry-dl">
            {items.map((x) => (
              <div key={x.name}>
                <dt>{x.name}</dt>
                <dd>{x.detail}</dd>
              </div>
            ))}
          </dl>
          <p class="hint">{C.sheetNote}</p>
        </Sheet>
      )}
    </div>
  );
}
