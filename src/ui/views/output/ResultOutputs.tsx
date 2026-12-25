// 從 OutputView.tsx 拆出（#337）。
import { isElection, multiElected, type Question, type VoteResult } from '../../../app/analysis';
import { go } from '../../../app/store';
import { strings as S } from '../../strings';
import { Notice } from '../../parts/parts';
import { vt } from '../../strings-vote';
import type { Fmt } from './common';
import { type ExportJob, ExportStatus } from './job';

/** 票選結果的輸出內容與下載欄。 */
export function VoteOutput(props: {
  vote: VoteResult;
  voteGate: number;
  job: ExportJob;
  report: (fmt: Fmt) => unknown;
}) {
  const { vote, voteGate, job, report } = props;
  const { dis, lbl } = job;
  return (
        <div class="out-cols" data-testid="vote-output">
          <div class="out-main">
            <section class="card">
              <h2>{S.output.voteContent}</h2>
              {voteGate > 0 && (
                <Notice
                  kind="warn"
                  title={vt().guard.gateTitle(voteGate)}
                  actions={
                    <button class="btn secondary small" type="button" onClick={() => go('stats')}>
                      {vt().guard.backToStats}
                    </button>
                  }
                >
                  {vt().guard.gateBody}
                </Notice>
              )}
              {voteGate === 0 && multiElected(vote.positions).length > 0 && (
                <Notice kind="warn">{vt().multiElected(multiElected(vote.positions).map((m) => `${m.name}${S.paren(m.positions.join(S.listSep))}`).join(S.clauseSep))}</Notice>
              )}
              <div class="table-wrap" hidden={voteGate > 0}>
                <table class="roster-table vote-sum">
                  <thead>
                    <tr>
                      {S.output.voteCols.map((c, i) => (
                        <th key={c}>{i === 1 ? [...new Set(vote.positions.map((p) => (isElection(p) ? c : vt().cand.most)))].join(S.slash) || c : c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {vote.positions.map((p) => {
                      const top = p.tally.rows.filter((r) => p.election.elected.includes(r.name));
                      return (
                        <tr key={p.col.index}>
                          <td>{p.col.label}</td>
                          <td>
                            <strong>{p.election.elected.join(S.listSep) || '—'}</strong>
                          </td>
                          <td>{top.map((r) => r.votes).join(S.listSep) || '—'}</td>
                          <td>{p.election.draw ? <span class="tag warn">{S.output.voteTied}</span> : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p class="hint">{S.output.voteFileNote}</p>
            </section>
          </div>
          <aside class="out-side">
            <section class="card out-dl" aria-busy={dis} aria-label={S.output.stepDownload}>
              <h2>{S.output.voteDownload}</h2>
              <ExportStatus job={job} />
              <div class="out-pers">
                <button class="btn primary out-main-btn" type="button" disabled={dis || voteGate > 0} onClick={() => void report('docx')}>
                  {lbl('report-docx', S.output.downloadWord)}
                </button>
                <button class="btn secondary" type="button" disabled={dis || voteGate > 0} onClick={() => void report('pdf')}>
                  {lbl('report-pdf', S.output.pdf)}
                </button>
                <button class="btn secondary" type="button" disabled={dis || voteGate > 0} onClick={() => void report('xlsx')}>
                  {lbl('report-xlsx', S.output.fmtShort.xlsx)}
                </button>
              </div>
            </section>
          </aside>
        </div>
  );
}

/** 意見調查的輸出內容與下載欄。 */
export function OpinionOutput(props: {
  qs: Question[];
  job: ExportJob;
  report: (fmt: Fmt) => unknown;
}) {
  const { qs, job, report } = props;
  const { dis, lbl } = job;
  return (
        <div class="out-cols" data-testid="opinion-output">
          <div class="out-main">
            <section class="card">
              <h2>{S.output.voteContent}</h2>
              <div class="table-wrap">
                <table class="roster-table vote-sum opinion-sum">
                  <thead>
                    <tr>
                      {S.output.opinionCols.map((c) => (
                        <th key={c}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {qs.map((q) => {
                      const answered = q.kind === 'score' ? q.stat.n : q.kind === 'choice' ? q.stat.answered : q.stat.answers.length;
                      const top = q.kind === 'choice' ? [...q.stat.counts].sort((x, y) => y.count - x.count)[0] : undefined;
                      const gist =
                        q.kind === 'score' ? (q.stat.mean === null ? '—' : S.output.opinionMean(q.stat.mean.toFixed(2))) : q.kind === 'choice' ? (top ? `${top.option}${S.paren(top.count)}` : '—') : '—';
                      return (
                        <tr key={q.col.index}>
                          <td>{q.col.label}</td>
                          <td>{S.output.opinionKinds[q.kind]}</td>
                          <td>{answered}</td>
                          <td>{gist}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p class="hint">{S.output.opinionFileNote}</p>
            </section>
          </div>
          <aside class="out-side">
            <section class="card out-dl" aria-busy={dis} aria-label={S.output.stepDownload}>
              <h2>{S.output.voteDownload}</h2>
              <ExportStatus job={job} />
              <div class="out-pers">
                <button class="btn primary out-main-btn" type="button" disabled={dis} onClick={() => void report('docx')}>
                  {lbl('report-docx', S.output.downloadWord)}
                </button>
                <button class="btn secondary" type="button" disabled={dis} onClick={() => void report('pdf')}>
                  {lbl('report-pdf', S.output.pdf)}
                </button>
                <button class="btn secondary" type="button" disabled={dis} onClick={() => void report('xlsx')}>
                  {lbl('report-xlsx', S.output.fmtShort.xlsx)}
                </button>
              </div>
            </section>
          </aside>
        </div>
  );
}
