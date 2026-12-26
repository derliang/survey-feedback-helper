// 從 CourseView.tsx 拆出（#337）。
import { useMemo, useState } from 'preact/hooks';
import { type CourseState, cannotRun, courseApplicants, courseIssues, courseList, includedCount, outsideIds, mergeSuggestions, parseCount, capacityFromTable, type CapacityImport as CapacityImportResult } from '../../../app/course-app';
import { LoadError, sheetsFromFile } from '../../../app/load';
import { go, updateCourse, useApp } from '../../../app/store';
import { strings as S } from '../../strings';
import { ActBar, Notice, useWide } from '../../parts/parts';
import { C, NumInput } from './common';
import { PrioritySheet, SeedSheet } from './Sheets';

export function Rules(props: { onRun: () => void; onBack: () => void; hasResult: boolean }) {
  const st = useApp();
  const wide = useWide();
  const s = st.session!;
  const c = s.course;
  const [prioOpen, setPrioOpen] = useState(false);
  const [seedOpen, setSeedOpen] = useState(false);
  const issues = courseIssues(s, c);
  const why = cannotRun(issues);
  const courses = courseList(s, c);
  const { list } = useMemo(() => courseApplicants(s, c), [s, c]);
  const firstOf = (name: string) => list.filter((a) => a.prefs[0] === name).length;
  const merges = mergeSuggestions(s, c);
  const outside = outsideIds(s, c);
  const unknown = outside.size;
  const inclN = includedCount(s, c);
  const set = (patch: Partial<CourseState>) => updateCourse((cur) => ({ ...cur, ...patch }));
  const setCap = (name: string, v: string) => set({ capacity: { ...c.capacity, [name]: v } });
  const setMin = (name: string, v: string) => set({ minSize: { ...c.minSize, [name]: v } });
  const minBad = (name: string) => {
    const m = parseCount(c.minSize[name]);
    return m !== null && m > (parseCount(c.capacity[name]) ?? 0);
  };

  return (
    <div class="course-body course-rules">
      <h2>{C().title}</h2>
      <p class="hint">{C().lead}</p>

      {issues.noPrefCols && (
        <Notice
          kind="bad"
          title={C().noPrefTitle}
          actions={
            <button class="btn secondary small" type="button" onClick={() => go('prepare', 'mapping')}>
              {C().goMapping}
            </button>
          }
        >
          {C().noPrefBody}
        </Notice>
      )}
      {!issues.noPrefCols && issues.shortfall > 0 && issues.missing.length === 0 && <Notice kind="warn">{C().shortfall(issues.totalCap, issues.total, issues.shortfall)}</Notice>}
      {unknown > 0 && (
        <Notice
          kind="info"
          actions={
            <>
              <button class="btn secondary small" type="button" onClick={() => go('prepare', 'compare')}>
                {C().seeWho}
              </button>
              <button
                class="btn ghost small"
                type="button"
                data-testid="include-outside"
                onClick={() => set({ included: [...new Set([...c.included, ...outside])], result: null })}
              >
                {C().include}
              </button>
            </>
          }
        >
          {C().outsideRoster(unknown)}
        </Notice>
      )}
      {inclN > 0 && (
        <Notice
          kind="info"
          actions={
            <button class="btn ghost small" type="button" data-testid="undo-include" onClick={() => set({ included: [], result: null })}>
              {C().undoInclude}
            </button>
          }
        >
          {C().included(inclN)}
        </Notice>
      )}
      {merges.length > 0 && (
        <Notice kind="warn" title={C().mergeTitle(merges.length)}>
          <span class="merge-list">
            {merges.map((m) => (
              <span key={m.option} class="merge-row" data-testid="merge-row">
                <span>{C().mergeAsk(m.option, m.into)}</span>
                <span class="merge-btns">
                  <button class="btn secondary small" type="button" onClick={() => set({ merges: { ...c.merges, [m.option]: m.into }, result: null })}>
                    {C().merge}
                  </button>
                  <button class="btn ghost small" type="button" onClick={() => set({ declined: [...c.declined, m.option] })}>
                    {C().noMerge}
                  </button>
                </span>
              </span>
            ))}
          </span>
        </Notice>
      )}

      <CapacityImport names={courses.map((co) => co.name)} onImport={(r) => set({ capacity: { ...c.capacity, ...r.capacity }, minSize: { ...c.minSize, ...r.minSize } })} />

      {wide ? (
        <div class="table-wrap">
          <table class="roster-table course-table">
            <thead>
              <tr>
                <th>{C().colCourse}</th>
                <th>{C().colFirst}</th>
                <th>{C().capacity}</th>
                <th>{C().minSizeShort}</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((co, i) => (
                <tr key={co.name} class={minBad(co.name) ? 'flag' : ''}>
                  <td>{co.name}</td>
                  <td>{C().people(firstOf(co.name))}</td>
                  <td>
                    <NumInput value={c.capacity[co.name] ?? ''} label={`${co.name} ${C().capacity}`} testid={`cap-${i}`} onChange={(v) => setCap(co.name, v)} />
                  </td>
                  <td>
                    <NumInput
                      value={c.minSize[co.name] ?? ''}
                      label={`${co.name} ${C().minSize}`}
                      bad={minBad(co.name)}
                      testid={`min-${i}`}
                      describedBy={minBad(co.name) ? `minerr-${i}` : undefined}
                      onChange={(v) => setMin(co.name, v)}
                    />
                    {minBad(co.name) && (
                      <span id={`minerr-${i}`} class="field-err">
                        {C().minOver(parseCount(c.capacity[co.name]) ?? 0)}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul class="plain-ul">
          {courses.map((co, i) => (
            <li key={co.name} class="card rule-card">
              <div class="rule-head">
                <strong>{co.name}</strong>
                <span class="hint">{C().firstCount(firstOf(co.name))}</span>
              </div>
              <label class="field">
                <span class="label">{C().capacity}</span>
                <NumInput value={c.capacity[co.name] ?? ''} label={`${co.name} ${C().capacity}`} testid={`cap-${i}`} onChange={(v) => setCap(co.name, v)} />
              </label>
              <label class="field">
                <span class="label">{C().minSize}</span>
                <NumInput
                  value={c.minSize[co.name] ?? ''}
                  label={`${co.name} ${C().minSize}`}
                  bad={minBad(co.name)}
                  testid={`min-${i}`}
                  describedBy={minBad(co.name) ? `minerr-${i}` : undefined}
                  onChange={(v) => setMin(co.name, v)}
                />
                {minBad(co.name) && (
                  <span id={`minerr-${i}`} class="field-err">
                    {C().minOver(parseCount(c.capacity[co.name]) ?? 0)}
                  </span>
                )}
              </label>
            </li>
          ))}
        </ul>
      )}

      <button type="button" class="rowbtn" onClick={() => setPrioOpen(true)} data-testid="prio-open">
        <span class="rb-main">
          <strong>{C().priority}</strong>
          <span class="rb-note">{C().priorityHint}</span>
        </span>
        <span class="tag">{C().people(c.priority.length)}</span>
      </button>
      <button type="button" class="rowbtn" onClick={() => setSeedOpen(true)}>
        <span class="rb-main">
          <strong>{C().seed}</strong>
          <span class="rb-note">{C().seedHint}</span>
        </span>
        <span class="tag">{c.seed}</span>
      </button>
      <p class="hint">{C().minNote}</p>

      <ActBar fixed>
        <button class="btn secondary" type="button" onClick={props.onBack}>
          {S.back}
        </button>
        <button class="btn primary grow" type="button" disabled={why !== null} onClick={props.onRun} data-testid="course-start">
          {props.hasResult ? C().rerun : C().start}
        </button>
      </ActBar>
      {why && (
        <p class="hint" data-testid="course-why">
          {C().whyDisabled}
          {why}
        </p>
      )}

      {prioOpen && <PrioritySheet onClose={() => setPrioOpen(false)} />}
      {seedOpen && <SeedSheet onClose={() => setSeedOpen(false)} />}
    </div>
  );
}

/** 匯入名額檔（Issue #368）：xlsx／csv 兩欄或三欄，課程名稱比對表單選項，對不上的列出來。 */
function CapacityImport(props: { names: string[]; onImport: (r: CapacityImportResult) => void }) {
  const [msg, setMsg] = useState<{ kind: 'ok' | 'warn' | 'bad'; lines: string[] } | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { sheets } = await sheetsFromFile(file);
      const r = sheets.map((sh) => capacityFromTable(sh.table, props.names)).find((x) => x !== null) ?? null;
      if (!r) {
        setMsg({ kind: 'bad', lines: [C().importNone] });
        return;
      }
      props.onImport(r);
      const n = Object.keys(r.capacity).length;
      const lines = [
        C().importDone(n),
        ...(r.fuzzy.length ? [C().importFuzzy(r.fuzzy.map((f) => C().importPair(f.from, f.to)).join(S.listSep))] : []),
        ...(r.unmatched.length ? [C().importUnmatched(r.unmatched.join(S.listSep))] : []),
        ...(r.bad.length ? [C().importBad(r.bad.join(S.listSep))] : []),
        ...(r.repeated.length ? [C().importRepeated(r.repeated.join(S.listSep))] : []),
        ...(r.missing.length ? [C().importMissing(r.missing.join(S.listSep))] : []),
      ];
      setMsg({ kind: lines.length > 1 ? 'warn' : 'ok', lines });
    } catch (e) {
      // 和問卷匯入一樣說出真正原因；「沒有資料」的說法換成名額檔的（#441）
      const why = e instanceof LoadError ? e.reason : 'unreadable';
      setMsg({ kind: 'bad', lines: [why === 'empty' ? C().importEmpty : S.load[why]] });
    }
  };
  return (
    <div class="field" data-testid="cap-import">
      <label class="btn secondary small">
        {C().importCap}
        <input
          type="file"
          accept=".xlsx,.csv,.tsv"
          class="sr"
          data-testid="cap-import-input"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            void pick(f);
          }}
        />
      </label>
      <p class="hint">{C().importCapHint}</p>
      {msg && (
        <Notice kind={msg.kind}>
          <span class="merge-list">
            {msg.lines.map((l) => (
              <span key={l}>{l}</span>
            ))}
          </span>
        </Notice>
      )}
    </div>
  );
}
