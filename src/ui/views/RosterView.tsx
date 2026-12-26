import { useMemo, useRef, useState } from 'preact/hooks';
import { tableFromCsv, tableFromRows } from '../../core';
import { xlsxSource } from '../../core/xlsx';
import { type RosterRow, addRosterRow, appendRosterRows, isMixedClasses, parsePastedRoster, removeRosterRow, rosterClassValue, rosterFromRows, rosterRowsFromTable } from '../../app/roster-input';
import { decodeCsv, guessDelimiter } from '../../app/load';
import { go, saveSurvey, setSession, useApp } from '../../app/store';
import { strings as S } from '../strings';
import { ActBar, Notice, OptionGroup } from '../parts/parts';
import { extra } from '../strings-extra';
import { RowIds } from '../row-ids';
import { pageSlice } from '../paging';
import { Pager } from '../parts/Pager';

async function rowsFromFile(file: File): Promise<RosterRow[] | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let table;
  if (/\.xlsx$/i.test(file.name)) {
    const sheets = await xlsxSource(bytes).sheets();
    table = sheets.map((sh) => tableFromRows(sh.rows)).find((t) => t.headers.length > 0);
  } else {
    const text = decodeCsv(bytes);
    table = tableFromCsv(text, guessDelimiter(text));
  }
  return table ? rosterRowsFromTable(table.headers, table.rows) : null;
}

export function RosterView() {
  const st = useApp();
  const s = st.session;
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [classDraft, setClassDraft] = useState('');
  /** 剛清除的名單：可以「復原」（#332）。 */
  const [cleared, setCleared] = useState<RosterRow[] | null>(null);
  /** 開檔或選已存名單換掉前的那份：可以「復原」（#385）。 */
  const [replaced, setReplaced] = useState<RosterRow[] | null>(null);
  const rowIds = useRef(new RowIds()).current;
  const fileRef = useRef<HTMLInputElement>(null);
  const [page, setPage] = useState(0);
  // 名單驗證只在名單本身改變時重算（#338）；打其他欄位、toast 出現都不必重跑
  const parsed = useMemo(() => rosterFromRows(s?.rosterRows ?? []), [s?.rosterRows]);
  if (!s) return null;

  const rows = s.rosterRows ?? [];
  const { students, problems } = parsed;
  // 超過 200 列時分頁（每頁 100 列），避免一次畫上千個輸入框
  const pg = pageSlice(rows.length, page);
  const flagged = new Map<number, string>();
  for (const p of problems) for (const r of p.rows) flagged.set(r, S.roster.problem[p.kind]);
  const sameNames = problems.filter((p) => p.kind === 'duplicateName').length;
  const saved = st.data.rosters;
  const setRows = (next: RosterRow[] | null) => {
    setCleared(null);
    setReplaced(null);
    setSession({ rosterRows: next, rosterSkipped: false });
  };
  /** 整份名單換掉（讀檔、選已存名單、復原）：列的 key 重新配。 */
  const replaceRows = (next: RosterRow[]) => {
    const before = rows;
    rowIds.reset();
    setPage(0);
    setRows(next);
    setReplaced(before.length > 0 ? before : null);
  };
  const ids = rowIds.sync(rows.length);
  const className = rosterClassValue(rows, classDraft);
  const defaultClass = s.rosterMixed ? '' : className;
  // 貼上框即時解析，按底部的「加入 N 人」才真的加進名單（5.47 U8）
  const pending = paste.trim() === '' ? [] : parsePastedRoster(paste, s.rosterMixed, defaultClass, rows.map((r) => Number(r.seat)).filter((n) => Number.isInteger(n) && n > 0));
  const pendingDup = pending.length === 0 ? 0 : rosterFromRows([...rows, ...pending]).problems.filter((p) => p.kind === 'duplicateName').length;
  const addPending = () => {
    setRows(appendRosterRows(rows, pending));
    setSession({ rosterName: '' });
    setPaste('');
    setError('');
  };

  const edit = (i: number, patch: Partial<RosterRow>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));

  return (
    <div class="view">
      <h2>{S.roster.title}</h2>
      <p class="hint">{S.roster.lead}</p>

      <div class="roster-cols">
      <div class="stack">
      {/* 同一班／混班是單選，不是分頁（#329）：用單選群組，支援方向鍵 */}
      <OptionGroup
        label={S.roster.title}
        value={s.rosterMixed ? 'mixed' : 'same'}
        options={[
          { value: 'same', label: S.roster.sameClass },
          { value: 'mixed', label: S.roster.mixed },
        ]}
        onChange={(v) => setSession({ rosterMixed: v === 'mixed' })}
      />

      {!s.rosterMixed && (
        <label class="field">
          <span class="label">{S.roster.className}</span>
          <input
            class="input"
            value={className}
            onInput={(e) => {
              const v = e.currentTarget.value;
              setClassDraft(v);
              if (rows.length > 0) setRows(rows.map((r) => ({ ...r, class: v })));
            }}
          />
        </label>
      )}

      <div class="btn-row">
        <button class="btn primary" type="button" onClick={() => fileRef.current?.click()}>
          {S.roster.openFile}
        </button>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".xlsx,.csv,.tsv"
          data-testid="roster-input"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (!file) return;
            try {
              const r = await rowsFromFile(file);
              if (!r) setError(S.roster.noNameCol);
              else if (r.length === 0) setError(S.roster.noStudents); // 只有標題列：說清楚，也不要用空名單蓋掉目前的（#426）
              else {
                replaceRows(r);
                setSession({ rosterMixed: isMixedClasses(rosterFromRows(r).students), rosterName: file.name.replace(/\.[^.]+$/, '') });
                setError('');
              }
            } catch {
              setError(S.load.unreadable);
            }
          }}
        />
      </div>
      <p class="hint">{S.roster.openFileHint}</p>
      <label class="field">
        <span class="label">{S.roster.paste}</span>
        <textarea
          class="input area"
          rows={5}
          value={paste}
          onInput={(e) => setPaste(e.currentTarget.value)}
        />
        <span class="hint">{s.rosterMixed ? S.roster.pasteHintMixed : S.roster.pasteHintSame}</span>
      </label>
      {error && <Notice kind="bad">{error}</Notice>}
      {rows.length > 0 && paste.trim() === '' && s.rosterName && (
        <Notice kind="ok">
          {S.roster.fileAdded(s.rosterName, students.length)}
        </Notice>
      )}

      {replaced && rows.length > 0 && (
        <Notice
          kind="info"
          actions={
            <button
              class="btn secondary small"
              type="button"
              data-testid="roster-undo-replace"
              onClick={() => {
                replaceRows(replaced);
                setReplaced(null);
                setSession({ rosterMixed: isMixedClasses(rosterFromRows(replaced).students), rosterName: '' });
              }}
            >
              {extra().roster.undoClear}
            </button>
          }
        >
          {extra().roster.replaced(replaced.length)}
        </Notice>
      )}

      {saved.length > 0 && (
        <div class="saved-rosters">
          <span class="label">{S.roster.saved}</span>
          <div class="chips">
            {saved.map((r) => (
              <button
                key={r.id}
                class="chip"
                type="button"
                onClick={() => {
                  replaceRows(r.students.map((x) => ({ class: x.class, seat: String(x.seat), name: x.name })));
                  setSession({ rosterMixed: isMixedClasses(r.students), rosterName: r.name });
                }}
              >
                {r.name}{S.paren(r.students.length)}
              </button>
            ))}
          </div>
        </div>
      )}

      </div>
      <div class="stack" data-testid="roster-read">
      {pending.length > 0 ? (
        <>
          <h3 class="sub-h">{S.roster.readTitle}</h3>
          <div class="chips">
            <span class="tag ok">{S.roster.readCount(pending.length)}</span>
            <span class={`tag${pendingDup > 0 ? ' warn' : ''}`}>{S.roster.dupCount(pendingDup)}</span>
          </div>
          <ol class="read-list">
            {pending.slice(0, 6).map((r, n) => (
              <li key={n}>
                <span class="hint">{[r.class, r.seat].filter(Boolean).join(' ')}</span> <strong>{r.name}</strong>
              </li>
            ))}
          </ol>
          {pending.length > 6 && <p class="hint">{S.roster.rest(pending.length - 6)}</p>}
        </>
      ) : rows.length > 0 ? (
        <>
          <h3 class="sub-h">{S.roster.preview(students.length, sameNames)}</h3>
          <div class="table-wrap">
            <table class="roster-table">
              <thead>
                <tr>
                  {S.roster.cols.map((c) => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                  {/* .sr 放在 th 上會讓它脫離表格、把捲動範圍撐寬，所以放在裡面的 span（#425） */}
                  <th scope="col">
                    <span class="sr">{extra().roster.rowDelCol}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(pg.from, pg.to).map((r, k) => {
                  const i = pg.from + k;
                  return (
                    <tr key={ids[i]} class={flagged.has(i) ? 'flag' : ''}>
                      <td>
                        <input class={`cell${s.rosterMixed ? '' : ' faint'}`} aria-label={extra().roster.rowClass(i + 1)} value={r.class} onInput={(e) => edit(i, { class: e.currentTarget.value })} />
                      </td>
                      <td>
                        <input class="cell narrow" inputMode="numeric" aria-label={extra().roster.rowSeat(i + 1)} value={r.seat} onInput={(e) => edit(i, { seat: e.currentTarget.value })} />
                      </td>
                      <td>
                        <input class="cell" aria-label={extra().roster.rowName(i + 1)} value={r.name} onInput={(e) => edit(i, { name: e.currentTarget.value })} />
                        {/* 備註放在姓名下面：另開一欄會把姓名與座號擠到只剩一個字（#425） */}
                        {flagged.has(i) && <span class="tag warn row-note">{flagged.get(i)}</span>}
                      </td>
                      <td class="row-del">
                        <button
                          class="icbtn"
                          type="button"
                          aria-label={extra().roster.rowDel(i + 1)}
                          data-testid="roster-row-del"
                          onClick={() => {
                            rowIds.remove(i);
                            setRows(removeRosterRow(rows, i));
                          }}
                        >
                          <span aria-hidden="true">✕</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager pg={pg} total={rows.length} onPage={setPage} testId="roster-pager" />
          <div class="btn-row">
            <button
              class="btn secondary small"
              type="button"
              data-testid="roster-row-add"
              onClick={() => {
                rowIds.insert(rows.length);
                setRows(addRosterRow(rows, defaultClass));
                setPage(Number.MAX_SAFE_INTEGER); // 跳到最後一頁看到新加的列（pageSlice 會夾回範圍內）
              }}
            >
              {extra().roster.rowAdd}
            </button>
            <button
              class="btn ghost small"
              type="button"
              onClick={() => {
                const before = rows;
                rowIds.reset();
                setRows(null);
                setCleared(before);
              }}
            >
              {S.roster.clear}
            </button>
          </div>
        </>
      ) : (
        <>
          {cleared && (
            <Notice
              kind="info"
              actions={
                <button
                  class="btn secondary small"
                  type="button"
                  data-testid="roster-undo-clear"
                  onClick={() => {
                    replaceRows(cleared);
                  }}
                >
                  {extra().roster.undoClear}
                </button>
              }
            >
              {extra().roster.cleared(cleared.length)}
            </Notice>
          )}
          <p class="empty">{S.roster.empty}</p>
        </>
      )}

      </div>
      </div>

      <ActBar fixed>
        <button class="btn secondary" type="button" onClick={() => go('prepare')}>
          {S.back}
        </button>
        {students.length === 0 && (
          // 還沒有名單時，略過鈕放在固定操作列（不用捲到頁底；Issue #212）
          <button
            class="btn secondary"
            type="button"
            data-testid="roster-skip"
            onClick={() => {
              setSession({ rosterSkipped: true });
              go('prepare', 'check');
            }}
          >
            {S.roster.skip}
          </button>
        )}
        {pending.length > 0 || students.length === 0 ? (
          <button class="btn primary grow" type="button" data-testid="roster-add" disabled={pending.length === 0} onClick={addPending}>
            {S.roster.addN(pending.length)}
          </button>
        ) : (
          <button
            class="btn primary grow"
            type="button"
            onClick={() => {
              void saveSurvey();
              go('prepare', 'compare');
            }}
          >
            {S.roster.compare}
          </button>
        )}
      </ActBar>
    </div>
  );
}
