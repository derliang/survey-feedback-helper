import { canGoStats } from '../../app/progress';
import { type Route, getState, downloadSettings, go, reauthorize, requestRestart, set, useApp } from '../../app/store';
import { strings as S } from '../strings';
import { Icon, Sheet } from './parts';
import { useWide } from './media';
import { useState } from 'preact/hooks';
import { isTouchDevice } from '../../storage';
import { extra } from '../strings-extra';

interface StepDef {
  route: Route;
  label: string;
}

const STEP_ROUTES: Route[] = ['home', 'prepare', 'stats', 'output'];

/** 步驟是否可點與是否完成（依實際狀態計算，R-037）。 */
function stepState(i: number, st: ReturnType<typeof getState>): { enabled: boolean; done: boolean } {
  const s = st.session;
  if (i === 0) return { enabled: true, done: s !== null };
  if (!s) return { enabled: false, done: false };
  if (i === 1) return { enabled: true, done: canGoStats(s) };
  return { enabled: canGoStats(s), done: false };
}

export function TopBar() {
  const st = useApp();
  const unsaved = st.dirty && st.folder.state !== 'ready';
  const pill = !useWide() && unsaved;
  const held = st.cloudGuard !== null;
  const settingsLabel = unsaved ? S.settingsUnsaved : held ? S.settingsCloudHeld : S.settings;
  const steps: StepDef[] = STEP_ROUTES.map((route, i) => ({ route, label: (i === 2 && st.session?.kind === 'course' ? extra().chrome.courseStep : extra().chrome.stepNames[i]) as string }));
  return (
    <header class="topbar">
      <div class={pill ? 'appbar has-pill' : 'appbar'}>
        <button class="brand" type="button" onClick={() => go('home')} aria-label={S.appName}>
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="var(--accent)" />
            <path d="M8 22V16M14 22V11M20 22V14" class="brand-mark" stroke-width="3" stroke-linecap="round" />
            <path d="M18 8l3 3 5-6" class="brand-mark" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span class="brand-name">{extra().chrome.brand}</span>
        </button>
        {st.session && <span class="file-name">{st.session.fileName}</span>}
        {st.session?.demo && (
          <span class="tag warn demo-tag" data-testid="demo-tag">
            {S.guide.demoTag}
          </span>
        )}
        <nav class="stepper" aria-label={extra().chrome.steps}>
          <StepList steps={steps} />
        </nav>
        <div class="bar-actions">
          {pill && <UnsavedPill />}
          <button class="btn ghost small" type="button" onClick={requestRestart} aria-label={extra().chrome.restart}>
            <Icon name="restart" />
            <span class="lbl">{extra().chrome.restart}</span>
          </button>
          <button class="btn ghost small" type="button" onClick={() => go('editor')} aria-label={extra().chrome.templateAria}>
            <Icon name="layout" />
            <span class="lbl">{extra().chrome.templateLabel}</span>
          </button>
          <button class="btn secondary small" type="button" onClick={() => go('settings')} aria-label={settingsLabel} title={unsaved || held ? settingsLabel : undefined}>
            <Icon name="gear" />
            <span class="lbl">{S.settings}</span>
            {((unsaved && !pill) || held) && <span class="dot-warn" data-testid="unsaved-dot" aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}

/** 手機的「尚未保存」鈕（DESIGN 5.44）：點開才出現選資料夾、重新授權、儲存到檔案。 */
function UnsavedPill() {
  const st = useApp();
  const [open, setOpen] = useState(false);
  const f = st.folder;
  const close = () => setOpen(false);
  return (
    <>
      <button class="btn small unsaved-pill" type="button" data-testid="unsaved-pill" onClick={() => setOpen(true)}>
        <span class="dot-warn" aria-hidden="true" />
        {S.folder.unsavedShort}
      </button>
      {open && (
        <Sheet title={S.folder.dirtyTitle} onClose={close}>
          {f.state === 'none' && (
            <button class="btn primary" type="button" data-testid="pill-pick-folder" onClick={() => { close(); set({ folderDialog: true }); }}>
              {S.folder.choose}
            </button>
          )}
          {f.state === 'needsPermission' && (
            <button class="btn primary" type="button" onClick={() => { close(); void reauthorize(); }}>
              {S.folder.reauthShort}
            </button>
          )}
          <button class="btn secondary" type="button" onClick={() => { close(); void downloadSettings(); }}>
            {isTouchDevice() ? S.folder.saveToFiles : S.folder.download}
          </button>
        </Sheet>
      )}
    </>
  );
}

function StepList({ steps }: { steps: StepDef[] }) {
  const st = useApp();
  return (
    <ol>
      {steps.map((step, i) => {
        const { enabled, done } = stepState(i, st);
        const current = st.route === step.route || (st.route === 'review' && step.route === 'stats');
        return (
          <li key={step.route}>
            <button
              type="button"
              class={`ds${current ? ' now' : ''}${done ? ' done' : ''}`}
              disabled={!enabled}
              aria-current={current ? 'step' : undefined}
              onClick={() => go(step.route)}
            >
              <span class="num">{done && !current ? <Icon name="check" /> : i + 1}</span>
              <span class="nm">{step.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
