// 沿用上次的票選設定時，要重算票數才知道的檢查（DESIGN 5.50）。純函式；與 stats-memory.ts 分開，統計核心留到進統計頁才載入。
import type { VoteIssue, VoteIssueKind } from '../core';
import { runVote } from './analysis';
import { type StatsCarry, rowPrints } from './stats-memory';
import type { StatsOpts } from './stats-opts';
import type { Session } from './store';

/** 某一類可疑票的內容指紋；老師確認時記下，下次用來分辨有沒有新的可疑票。 */
export function guardPrints(s: Pick<Session, 'table'>, issues: readonly VoteIssue[], kind: VoteIssueKind): string[] {
  const rows = new Set(issues.filter((i) => i.kind === kind).flatMap((i) => i.ballotIds.map(Number)));
  return [...new Set(rowPrints(s.table, [...rows]))];
}

/**
 * 資料和上次不同時：某類防弊檢查出現上次沒看過的可疑票，就要重新確認；
 * 上次指定的當選人有任何一位已經不在同票名單，就不沿用那個職位的指定。
 */
export function checkCarry(s: Session, now: StatsOpts, carry: StatsCarry): { stats: StatsOpts; carry: StatsCarry } {
  const { guardDone, guardSeen, tieManual } = carry.applied;
  const v = runVote(s, { ...now, tieManual });
  const lost = { ...carry.lost, guard: [] as VoteIssueKind[], tie: [] as string[] };
  const kept = guardDone.filter((k) => {
    const seen = new Set(guardSeen?.[k]);
    const ok = guardPrints(s, v.issues, k).every((p) => seen.has(p));
    if (!ok) lost.guard.push(k);
    return ok;
  });
  const tie: StatsOpts['tieManual'] = {};
  for (const [i, names] of Object.entries(tieManual)) {
    const p = v.positions.find((x) => x.col.index === Number(i));
    const tied = p?.election.tied ?? [];
    // 同票改用抽籤時，指定名單只是留著備用，沒有套用，不算沒沿用
    if (now.voteRules.tie !== 'manual' || (names.every((n) => tied.includes(n)) && names.length > 0)) tie[Number(i)] = names;
    else lost.tie.push(p?.col.label ?? s.table.headers[Number(i)] ?? '');
  }
  const stats = { ...now, guardDone: kept, tieManual: tie };
  return { stats, carry: { ...carry, pending: false, applied: stats, lost } };
}
