import { TEMPLATE_ID_PREFIX } from '../../app/quick-templates';
import { type PrepItem, canGoStats, doneCount, prepItems } from '../../app/progress';
import { type Sub, acceptRecognition, deferRecognition, go, rejectRecognition, requestSheetChange, useApp } from '../../app/store';
import { strings as S } from '../strings';
import { ActBar, Icon, LiveStatus, Notice, Sheet, useWide } from '../parts/parts';
import { CheckView } from './CheckView';
import { CompareView } from './CompareView';
import { MappingView } from './MappingView';
import { RosterView } from './RosterView';
import { TypeView } from './TypeView';
import { extra, sourceName } from '../strings-extra';

const SUB_OF: Record<PrepItem['key'], Sub> = { type: 'type', mapping: 'mapping', roster: 'roster', check: 'check' };
const ITEM_OF: Record<Sub, PrepItem['key']> = { type: 'type', mapping: 'mapping', roster: 'roster', compare: 'roster', check: 'check' };

function nextAction(items: PrepItem[]): { sub: Sub; label: string } | null {
  const open = items.find((i) => i.state === 'todo' || i.state === 'attention');
  if (open) return { sub: SUB_OF[open.key], label: `${S.prep.next}${S.colon}${S.prep.items[open.key].replace(extra().prep.optional, '')}` };
  return null;
}

export function Prepare() {
  const st = useApp();
  const wide = useWide();
  const s = st.session;
  if (!s) return null;
  const items = prepItems(s);
  const first = items.find((i) => i.state !== 'done' && i.state !== 'locked');
  const active: Sub | null = st.sub ?? (wide ? (first ? SUB_OF[first.key] : 'check') : null);
  const activeItem = active ? ITEM_OF[active] : null;
  const next = nextAction(items);
  const tplHit = s.recognition?.survey.id.startsWith(TEMPLATE_ID_PREFIX) ?? false;
  const ready = canGoStats(s);
  const more = s.previousRows !== null ? s.table.rows.length - s.previousRows : null;
  // 這個檔有 2 張以上有資料的工作表：顯示用哪一張，並可更換（桌機放在左欄四件事上方，其餘在頁頭）
  const pool = s.sheetPool;
  const sheetLine = pool && (
    <div class="sheet-line" data-testid="sheet-line">
      <p class="sl-text">
        <strong>{S.sheet.currentLine(pool.sheets[pool.index]?.name || S.sheet.unnamed)}</strong>
        <span class="hint">{S.sheet.count(pool.sheets.length)}</span>
      </p>
      <button class="btn secondary small" type="button" onClick={requestSheetChange} data-testid="sheet-change">
        {S.sheet.change}
      </button>
    </div>
  );

  return (
    <main class={`page prep${active ? ' has-sub' : ''}`} id="main">
      <header class="prep-head">
        <h1>{s.name}</h1>
        <p class="meta">
          {S.prep.sourceInfo(sourceName(s.sourceLabel), s.table.rows.length, s.table.headers.length)}
          {more !== null && more > 0 && <span class="tag accent">{S.prep.moreRows(more)}</span>}
        </p>
        {!wide && sheetLine}
        {s.recognition && s.recognitionDeferred && (
          <div class="sheet-line" data-testid="recognition-later">
            <p class="sl-text">{extra().prep.recognitionLater(s.recognition.survey.name)}</p>
            <button class="btn secondary small" type="button" onClick={rejectRecognition}>
              {extra().prep.recognitionNo}
            </button>
            <button class="btn primary small" type="button" onClick={acceptRecognition} data-testid="recognition-apply">
              {extra().prep.recognitionApply}
            </button>
          </div>
        )}
      </header>

      <div class="prep-grid">
        <nav class="rail" aria-label={S.prep.title}>
          {wide && sheetLine}
          <p class="rail-top">
            <strong data-testid="done-count">{S.prep.done(doneCount(items))}</strong> · {S.prep.leadIn}
          </p>
          <ol>
            {items.map((it, n) => {
              const locked = it.state === 'locked';
              return (
                <li key={it.key}>
                  <button
                    type="button"
                    class={`rowbtn st-${it.state}${activeItem === it.key ? ' on' : ''}`}
                    disabled={locked}
                    aria-disabled={locked}
                    aria-current={activeItem === it.key ? 'true' : undefined}
                    onClick={() => go('prepare', SUB_OF[it.key])}
                  >
                    <span class="rb-num">{it.state === 'done' ? <Icon name="check" /> : locked ? <Icon name="lock" /> : n + 1}</span>
                    <span class="rb-main">
                      <strong>{S.prep.items[it.key]}</strong>
                      {!locked && <span class="rb-note">{it.note}</span>}
                    </span>
                    <span class={`tag ${it.state === 'done' ? 'ok' : it.state === 'attention' || it.state === 'todo' ? 'warn' : ''}`}>
                      {S.prep.states[it.state]}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p class="hint rail-foot">{S.prep.footer}</p>
        </nav>

        <LiveStatus text={activeItem ? extra().nowShowing(S.prep.items[activeItem]) : ''} />
        <section class="panel">
          {active === 'type' && <TypeView />}
          {active === 'mapping' && <MappingView />}
          {active === 'roster' && <RosterView />}
          {active === 'compare' && <CompareView />}
          {active === 'check' && <CheckView />}
        </section>
      </div>

      {!active && (
        <ActBar fixed>
          <button class="btn secondary" type="button" onClick={() => go('home')}>
            {S.back}
          </button>
          {ready ? (
            <button class="btn primary grow" type="button" onClick={() => go('stats')}>
              {S.prep.toStats}
            </button>
          ) : (
            <button class="btn primary grow" type="button" disabled={!next} onClick={() => next && go('prepare', next.sub)}>
              {next?.label ?? S.prep.toStats}
            </button>
          )}
        </ActBar>
      )}

      {s.recognition && !s.recognitionDeferred && (
        <Sheet title={tplHit ? S.recognitionTpl.title(s.recognition.survey.name) : S.recognition.title(s.recognition.survey.name)} onClose={deferRecognition}
          footer={
            <>
              <button class="btn secondary" type="button" onClick={rejectRecognition}>
                {tplHit ? S.recognitionTpl.no : S.recognition.no}
              </button>
              <button class="btn primary grow" type="button" onClick={acceptRecognition}>
                {tplHit ? S.recognitionTpl.yes : S.recognition.yes}
              </button>
            </>
          }
        >
          <Notice kind="info">{(tplHit ? S.recognitionTpl.body : S.recognition.body)(Math.round(s.recognition.similarity * 100))}</Notice>
        </Sheet>
      )}
    </main>
  );
}
