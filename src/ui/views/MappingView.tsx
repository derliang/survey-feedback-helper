import { useState } from 'preact/hooks';
import {
  type ColumnInfo,
  type Role,
  countToConfirm,
  detectScale,
  detectScaleLabels,
  gridGroup,
  defaultLabel,
  isPending,
  mappingProblems,
  movePref,
  pendingCols,
  prefColumns,
  scaleDoubt,
  scoreSignature,
  withRank,
  withRole,
} from '../../app/columns';
import { go, saveSurvey, setSession, useApp } from '../../app/store';
import { strings as S } from '../strings';
import { ActBar, Icon, Notice, Sheet, RadioGroup } from '../parts/parts';
import { extra } from '../strings-extra';
import { PendingCard, ScaleCard, ScaleField } from './MappingParts';

function rolesFor(kind: string): Role[] {
  const base: Role[] = ['timestamp', 'respondentClass', 'respondentSeat', 'respondentClassSeat', 'respondentName', 'respondentEmail'];
  const target: Role[] = ['targetClass', 'targetSeat', 'targetClassSeat', 'targetName'];
  const rest: Role[] = kind === 'course' ? ['preference', 'comment', 'ignore'] : ['bookTitle', 'score', 'choice', 'comment', 'ignore'];
  return [...base, ...(kind === 'feedback' ? target : []), ...rest];
}

export function MappingView() {
  const s = useApp().session;
  const [editing, setEditing] = useState<ColumnInfo | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  if (!s) return null;

  const update = (index: number, patch: Partial<ColumnInfo>) =>
    setSession((cur) => ({ cols: cur.cols.map((c) => (c.index === index ? { ...c, ...patch } : c)) }));
  // 改了評分欄的組合就重新判斷量表（老師確認過的上下限只有在這時才作廢）
  const setCols = (f: (cols: ColumnInfo[]) => ColumnInfo[]) =>
    setSession((cur) => {
      const cols = f(cur.cols);
      if (scoreSignature(cols) === scoreSignature(cur.cols)) return { cols };
      return { cols, scaleConfirmed: false, scale: detectScale(cur.table, cols) };
    });
  const isCourse = s.kind === 'course';
  const prefs = prefColumns(s.cols);
  const grid = isCourse ? gridGroup(s.cols) : null;
  const used = s.cols.filter((c) => c.role !== 'ignore');
  const pending = pendingCols(s.cols);
  const unused = s.cols.filter((c) => c.role === 'ignore' && !isPending(c));
  const ordered = [...used.filter((c) => c.confirm), ...used.filter((c) => !c.confirm)];
  const problems = mappingProblems(s.kind, s.cols);
  const toConfirm = countToConfirm(s.cols);
  const hasScore = s.cols.some((c) => c.role === 'score');
  const doubt = hasScore ? scaleDoubt(s.table, s.cols) : null;
  const scaleOpen = doubt !== null && !s.scaleConfirmed;
  const gate = pending.length > 0 ? S.mapping.pendBlock(pending.length) : scaleOpen ? S.mapping.scaleBlock : '';

  const renameCtl = (c: ColumnInfo) =>
    renaming === c.index ? (
      <input
        class="input rename"
        aria-label={S.mapping.rename}
        autoFocus
        value={c.label}
        onInput={(e) => update(c.index, { label: e.currentTarget.value })}
        onBlur={() => {
          if (c.label.trim() === '') update(c.index, { label: defaultLabel(c.header) });
          setRenaming(null);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    ) : (
      <button type="button" class="icbtn" aria-label={`${S.mapping.rename}${S.colon}${c.label}`} onClick={() => setRenaming(c.index)}>
        <Icon name="pencil" />
      </button>
    );

  // 5.44 U2：要確認的欄攤在最上面的卡片，其餘收成一行；用途下拉直接改
  const needs = ordered.filter((c) => c.confirm);
  const sure = ordered.filter((c) => !c.confirm);
  const roles = rolesFor(s.kind);
  const quickRow = (c: ColumnInfo) => (
    <li key={c.index} class="map-row quick">
      <button type="button" class={`rowbtn${c.confirm ? ' needs' : ''}`} onClick={() => setEditing(c)} aria-label={`${c.label}${S.colon}${S.mapping.roles[c.role ?? 'ignore']}`}>
        <span class="rb-main">
          <strong>{c.label}</strong>
          <span class="rb-note">{c.samples.slice(0, c.role === 'preference' ? 1 : 3).join(extra().mapping.sep) || extra().mapping.noData}</span>
        </span>
        {c.role === 'preference' && <span class="tag">{S.mapping.rankTag(c.rank ?? 1)}</span>}
      </button>
      <select
        class="input map-role"
        aria-label={S.mapping.roleOf(c.label)}
        value={c.role ?? 'ignore'}
        onChange={(e) => {
          const role = e.currentTarget.value as Role;
          setCols((cols) => withRole(cols, c.index, role));
        }}
      >
        {roles.map((r) => (
          <option key={r} value={r}>
            {S.mapping.roles[r]}
          </option>
        ))}
      </select>
      {renameCtl(c)}
    </li>
  );

  const finish = () => {
    setSession((cur) => ({
      cols: cur.cols.map((c) => ({ ...c, confirm: c.uncertain === true })), // 拿不準的欄保留「請確認」（Issue #226）
      // 老師確認或手動選過的量表不重算
      scale: cur.scaleConfirmed ? cur.scale : detectScale(cur.table, cur.cols),
      // 評分欄用文字標籤作答（非常滿意…）時帶入那一組標籤；老師自訂過的不動（Issue #258）
      scaleLabels: cur.scaleLabels ?? detectScaleLabels(cur.table, cur.cols),
      mappingConfirmed: true,
    }));
    void saveSurvey();
    // 名單已決定（匯入或略過）時，從資料檢查回來改對應不必再走一次名單步驟（Issue #212）
    const rosterDecided = (s.rosterRows?.length ?? 0) > 0 || s.rosterSkipped;
    go('prepare', rosterDecided ? 'check' : 'roster');
  };

  return (
    <div class="view">
      <h2>{S.mapping.title}</h2>
      <p class="hint">{S.mapping.lead}</p>
      <PendingCard s={s} setCols={setCols} rename={renameCtl} onMore={setEditing} />
      {doubt && <ScaleCard s={s} doubt={doubt} />}
      {toConfirm === 0 && pending.length === 0 && problems.length === 0 && <Notice kind="ok">{S.mapping.allGood}</Notice>}
      {needs.length > 0 && (
        <section class="card map-check" aria-label={S.mapping.checkTitle(needs.length)} data-testid="map-check">
          <h3>{S.mapping.checkTitle(needs.length)}</h3>
          <p class="hint">{S.mapping.toConfirm(toConfirm)}</p>
          {hasScore && !doubt && <ScaleField scale={s.scale} />}
          <ul class="map-list">{needs.map(quickRow)}</ul>
          <button type="button" class="btn secondary" onClick={() => setSession((cur) => ({ cols: cur.cols.map((c) => (c.confirm && !isPending(c) ? { ...c, confirm: false } : c)) }))}>
            {S.mapping.checkOk(needs.length)}
          </button>
        </section>
      )}
      {sure.length > 0 && (
        <details class="card map-sure" data-testid="map-sure">
          <summary>
            <Icon name="check" />
            {S.mapping.sureTitle(sure.length)}
          </summary>
          <ul class="map-list">{sure.map(quickRow)}</ul>
        </details>
      )}
      {isCourse && (
        <button type="button" class="btn secondary" onClick={() => setAdding(true)} data-testid="add-pref">
          {S.mapping.addPref}
        </button>
      )}
      {isCourse && prefs.length > 1 && (
        <section class="card pref-order" aria-label={S.mapping.prefOrder}>
          <h3>{S.mapping.prefOrder}</h3>
          <ol class="plain-ul">
            {prefs.map((c, i) => (
              <li key={c.index} class="pref-row">
                <span class="tag accent">{S.mapping.rankTag(i + 1)}</span>
                <span class="pr-name">{c.label}</span>
                <button type="button" class="icbtn" disabled={i === 0} aria-label={`${S.mapping.moveUp}${S.colon}${c.label}`} onClick={() => setCols((cols) => movePref(cols, c.index, -1))}>
                  ↑
                </button>
                <button type="button" class="icbtn" disabled={i === prefs.length - 1} aria-label={`${S.mapping.moveDown}${S.colon}${c.label}`} onClick={() => setCols((cols) => movePref(cols, c.index, 1))}>
                  ↓
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      {grid && (
        <Notice kind="info" title={S.mapping.gridTitle(grid.members.length)}>
          {grid.question}{S.colon}{grid.members.map((m) => m.label).join(' → ')}{' '}
          <button class="btn ghost small" type="button" aria-expanded={showGrid} onClick={() => setShowGrid(!showGrid)}>
            {showGrid ? S.mapping.collapse : S.mapping.expand}
          </button>{' '}
          <span class="tag warn">{S.mapping.toVerify}</span>
        </Notice>
      )}
      {grid && showGrid && (
        <ul class="plain-ul grid-members">
          {grid.members.map((m) => (
            <li key={m.index}>
              {m.header} <span class="tag">{S.mapping.rankTag(m.rank ?? 1)}</span>
            </li>
          ))}
        </ul>
      )}
      {grid && grid.unmatched.length > 0 && (
        <Notice kind="warn" title={S.mapping.gridUnmatched(grid.unmatched.length)}>
          <span class="merge-list">
            {grid.unmatched.map((u) => (
              <span key={u.index} class="merge-row">
                <span>
                  {u.label} <span class="hint">{u.samples.slice(0, 2).join(S.listSep)}</span>
                </span>
                <span class="merge-btns">
                  {u.role === 'ignore' ? (
                    <span class="tag">{S.mapping.skipped}</span>
                  ) : (
                    <button class="btn secondary small" type="button" onClick={() => setCols((cols) => withRole(cols, u.index, 'ignore'))}>
                      {S.mapping.skip}
                    </button>
                  )}
                  <button class="btn ghost small" type="button" onClick={() => setCols((cols) => withRole(cols, u.index, 'preference'))}>
                    {S.mapping.putPref}
                  </button>
                </span>
              </span>
            ))}
          </span>
        </Notice>
      )}
      {hasScore && !doubt && needs.length === 0 && <ScaleField scale={s.scale} />}
      {unused.length > 0 && (
        <details class="unused">
          <summary>{S.mapping.unused(unused.length)}</summary>
          <ul class="map-list">{unused.map(quickRow)}</ul>
        </details>
      )}
      {problems.length > 0 && (
        <Notice kind="bad" title={S.mapping.problemsTitle}>
          {problems.join(' ')}
        </Notice>
      )}
      <ActBar fixed>
        {gate && (
          <p class="gate-why" role="status" data-testid="gate-why">
            <Icon name="lock" />
            <span>{gate}</span>
          </p>
        )}
        <button class="btn secondary" type="button" onClick={() => go('prepare', 'type')}>
          {S.back}
        </button>
        <button class="btn primary grow" type="button" disabled={problems.length > 0 || gate !== ''} onClick={finish}>
          {S.mapping.done}
        </button>
      </ActBar>

      {editing && (
        <Sheet
          title={S.mapping.pickTitle(editing.label)}
          onClose={() => setEditing(null)}
          footer={
            <button class="btn primary grow" type="button" onClick={() => setEditing(null)}>
              {S.apply}
            </button>
          }
        >
          <p class="hint">{S.mapping.samples(editing.samples.join(extra().mapping.sep) || extra().mapping.noData)}</p>
          <RadioGroup aria-label={S.mapping.pickTitle(editing.label)} class="opt-list">
            {rolesFor(s.kind).map((r) => {
              const cur = s.cols.find((c) => c.index === editing.index)?.role === r;
              return (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={cur}
                  class={`opt${cur ? ' on' : ''}`}
                  onClick={() => setCols((cols) => withRole(cols, editing.index, r))}
                >
                  <span class="radio" aria-hidden="true" />
                  <span class="mo-main">
                    {S.mapping.roles[r]}
                    {S.mapping.roleNotes[r] && <span class="rb-note">{S.mapping.roleNotes[r]}</span>}
                  </span>
                </button>
              );
            })}
          </RadioGroup>
          {s.cols.find((c) => c.index === editing.index)?.role === 'preference' && (
            <div class="field">
              <span class="label" id="rank-l">
                {S.mapping.rankPick}
              </span>
              <RadioGroup class="chips" aria-labelledby="rank-l">
                {Array.from({ length: Math.max(3, prefs.length) }, (_, i) => i + 1).map((n) => {
                  const mine = s.cols.find((c) => c.index === editing.index)?.rank === n;
                  const other = prefs.some((p) => p.rank === n && p.index !== editing.index);
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={mine}
                      disabled={other}
                      class={`chip${mine ? ' on' : ''}`}
                      onClick={() => setCols((cols) => withRank(cols, editing.index, n))}
                    >
                      {other ? `${n}${S.mapping.rankUsed}` : n}
                    </button>
                  );
                })}
              </RadioGroup>
            </div>
          )}
        </Sheet>
      )}
      {adding && (
        <Sheet
          title={S.mapping.addPrefTitle}
          onClose={() => setAdding(false)}
          footer={
            <button class="btn secondary grow" type="button" onClick={() => setAdding(false)}>
              {S.cancel}
            </button>
          }
        >
          <ul class="plain-ul">
            {s.cols
              .filter((c) => c.role !== 'preference')
              .map((c) => (
                <li key={c.index}>
                  <button
                    type="button"
                    class="rowbtn"
                    onClick={() => {
                      setCols((cols) => withRole(cols, c.index, 'preference'));
                      setAdding(false);
                    }}
                  >
                    <span class="rb-main">
                      <strong>{c.label}</strong>
                      <span class="rb-note">{c.samples.slice(0, c.role === 'preference' ? 1 : 3).join(extra().mapping.sep) || extra().mapping.noData}</span>
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        </Sheet>
      )}
    </div>
  );
}
