// 從 StatsView.tsx 拆出（#337）。
import { type VoteResult, isElection, voteGuardPending } from '../../../app/analysis';
import { setStats, useAppSelector } from '../../../app/store';
import { strings as S } from '../../strings';
import { vt } from '../../strings-vote';

export function VoteRulesCard({ v }: { v: VoteResult }) {
  const st = { stats: useAppSelector((a) => a.stats) };
  const R = vt().rules;
  const r = st.stats.voteRules;
  const set1 = <K extends keyof typeof r>(k: K, val: (typeof r)[K]) => setStats({ voteRules: { ...r, [k]: val } });
  const sel = <K extends keyof typeof r>(label: string, k: K, opts: Record<string, string>) => (
    <label class="field">
      <span class="label">{label}</span>
      <select class="input" value={r[k] as string} onChange={(e) => set1(k, (e.target as HTMLSelectElement).value as (typeof r)[K])}>
        {Object.entries(opts).map(([val, n]) => (
          <option key={val} value={val}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section class="card">
      <h3>{S.stats.rules}</h3>
      <label class="guard-toggle">
        <input type="checkbox" checked={r.oneVote} onChange={(e) => set1('oneVote', (e.target as HTMLInputElement).checked)} />
        <span>
          {R.oneVote}
          <span class="hint"> {R.oneVoteHelp}</span>
        </span>
      </label>
      {sel(S.stats.ruleMulti, 'multi', S.stats.ruleMultiOpts)}
      {sel(S.stats.ruleSelf, 'self', S.stats.ruleSelfOpts)}
      {sel(S.stats.ruleTime, 'time', S.stats.ruleTimeOpts)}
      <label class="field">
        <span class="label">{R.alternates}</span>
        <select class="input" value={String(r.alternates)} onChange={(e) => set1('alternates', Number((e.target as HTMLSelectElement).value))}>
          {[0, 1, 2].map((n) => (
            <option key={n} value={String(n)}>
              {R.alternatesOpt(n)}
            </option>
          ))}
        </select>
      </label>
      <label class="field">
        <span class="label">{R.tie}</span>
        <select class="input" value={r.tie} onChange={(e) => set1('tie', (e.target as HTMLSelectElement).value as 'draw' | 'manual')}>
          {(['draw', 'manual'] as const).map((k) => (
            <option key={k} value={k}>
              {`${R.tieOpts[k]}${S.paren(R.tieHelp[k])}`}
            </option>
          ))}
        </select>
      </label>
      <div class="rule-preview" data-testid="rule-preview" aria-live="polite">
        <strong>{R.preview}</strong>
        <span class="hint">{R.previewHelp}</span>
        {voteGuardPending(v, st.stats).length > 0 ? null : (
          <ul class="plain-list">
            {v.positions.map((p) => (
              <li key={p.col.index}>
                {p.col.label}{S.colon}{isElection(p) ? R.previewElected : vt().cand.most} {p.election.elected.join(S.listSep) || R.none}
                {p.election.alternates.length > 0 && `${S.clauseSep}${R.previewAlt} ${p.election.alternates.join(S.listSep)}`}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
