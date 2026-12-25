import { SaveBanners } from './parts/SaveBanners';
import { useEffect } from 'preact/hooks';
import { CloudAlert, CloudGuardDialog } from './views/CloudBackup';
import { boot, go, set, useApp } from '../app/store';
import { strings as S } from './strings';
import { Notice } from './parts/parts';
import { TopBar } from './parts/Chrome';
import { lazyView, ScreenBoundary } from './lazy-view';
import { UpdateDialog } from './views/UpdateDialog';
import { Home } from './views/Home';
import { SheetPick } from './views/SheetPick';
import { FolderDialog, RestartDialog } from './views/Misc';
import { EditorRoute } from './editor/Loader';
import { GuideRoute } from './guide/Loader';
import { CourseRoute } from './views/CourseLoader';
import { extra } from './strings-extra';
import { hasUnsavedWork } from '../app/update';
import { getState, openSurveyFile } from '../app/store';
import { dropAction } from './drop';

const MethodView = lazyView(() => import('./views/MethodView').then((m) => m.MethodView));
const ReviewView = lazyView(() => import('./views/ReviewView').then((m) => m.ReviewView), { isolated: true });
const OutputView = lazyView(() => import('./views/OutputView').then((m) => m.OutputView), { isolated: true });
const StatsView = lazyView(() => import('./views/StatsView').then((m) => m.StatsView), { isolated: true });
const Prepare = lazyView(() => import('./views/Prepare').then((m) => m.Prepare));
const Settings = lazyView(() => import('./views/SettingsPage').then((m) => m.Settings));

/** 第一次載入畫面（D55／12e）：品牌、進度、骨架與「不含學生資料」說明；index.html 內有同樣的靜態版，JS 還沒載入時就看得到。 */
function Boot() {
  const B = extra().boot;
  return (
    <div class="boot" aria-busy="true" data-testid="boot">
      <div class="boot-brand">{B.title}</div>
      <div>{B.preparing}</div>
      <div class="boot-bar" aria-hidden="true">
        <i />
      </div>
      <div class="boot-skel" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <p class="hint">{B.note}</p>
    </div>
  );
}

/** 目前畫面是不是首頁（沒有載入問卷時「準備資料」也顯示首頁）。 */
function getRoute(): string {
  const st = getState();
  if (st.sheetPick) return 'sheet-pick';
  return st.route === 'home' || (st.route === 'prepare' && !st.session) ? 'home' : st.route;
}

export function App() {
  const st = useApp();
  useEffect(() => {
    void boot();
  }, []);
  // 離開前確認：有載入的資料或沒存的內容時，關閉分頁或重新整理前由瀏覽器問一次（自訂文字瀏覽器不允許）
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedWork()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  // 檔案拖到拖放框以外的地方：擋掉瀏覽器直接打開檔案；在首頁時整頁都能放（#316）
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (dropAction(e.dataTransfer?.types, 'home', e.defaultPrevented) === 'ignore') return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = getRoute() === 'home' ? 'copy' : 'none';
    };
    const drop = (e: DragEvent) => {
      const act = dropAction(e.dataTransfer?.types, getRoute(), e.defaultPrevented);
      if (act === 'ignore') return;
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (act === 'open' && file) void openSurveyFile(file);
      else if (act === 'block') set({ toast: extra().dropHomeOnly });
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);
  // 提示訊息 5 秒後自動收起（#334）：每出現一則都重新計時；雲端警示蓋住時先不計時，警示關掉後才開始算
  useEffect(() => {
    if (!st.toast || st.cloudAlert) return;
    const t = setTimeout(() => set({ toast: null }), 5000);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在出現新的一則時重新計時（toastSeq），不是內容改變時
  }, [st.toastSeq, st.cloudAlert]);

  /** 檔案讀不了時「重新選擇」：直接再開檔案挑選視窗（不在首頁就先回首頁）。 */
  const repick = () => {
    set({ error: null });
    const open = () => document.querySelector<HTMLInputElement>('[data-testid="file-input"]')?.click();
    if (document.querySelector('[data-testid="file-input"]')) open();
    else {
      go('home');
      setTimeout(open, 0);
    }
  };

  if (!st.ready) return <Boot />;

  return (
    <>
      <a class="skip" href="#main">
        {extra().skip}
      </a>
      <TopBar />
      <SaveBanners />
      {st.oldBrowser && (
        <div class="banner">
          <Notice kind="warn">{S.oldBrowser}</Notice>
        </div>
      )}
      {st.error && (
        <div class="banner" data-testid="error">
          <Notice
            kind="bad"
            actions={
              <>
                {st.error !== 'settings' && (
                  <>
                    <button class="btn primary small" type="button" data-testid="error-repick" onClick={repick}>
                      {extra().loadError.repick}
                    </button>
                    <button
                      class="btn secondary small"
                      type="button"
                      onClick={() => {
                        set({ error: null });
                        go('guide');
                      }}
                    >
                      {extra().loadError.howExport}
                    </button>
                  </>
                )}
                <button class="btn ghost small" type="button" onClick={() => set({ error: null })}>
                  {S.close}
                </button>
              </>
            }
          >
            {st.error === 'settings' ? S.load.settings : S.load[st.error]}
          </Notice>
        </div>
      )}
      {/* 畫面錯誤邊界（#350）：某個畫面 render 出錯時只換掉這一塊，頁首與資料都還在 */}
      <ScreenBoundary resetKey={`${st.route}|${st.sheetPick ? 1 : 0}`}>
        {st.sheetPick && <SheetPick />}
        {!st.sheetPick && st.route === 'home' && <Home />}
        {!st.sheetPick && st.route === 'prepare' && (st.session ? <Prepare /> : <Home />)}
        {!st.sheetPick && st.route === 'stats' && (st.session?.kind === 'course' ? <CourseRoute part="stats" /> : <StatsView />)}
        {!st.sheetPick && st.route === 'output' && (st.session?.kind === 'course' ? <CourseRoute part="output" /> : <OutputView />)}
        {!st.sheetPick && st.route === 'review' && (st.session ? <ReviewView /> : <Home />)}
        {st.route === 'method' && <MethodView />}
        {st.route === 'editor' && <EditorRoute />}
        {(st.route === 'guide' || st.route === 'templates') && <GuideRoute />}
        {st.route === 'settings' && <Settings />}
      </ScreenBoundary>
      <FolderDialog />
      <CloudAlert />
      <CloudGuardDialog />
      <RestartDialog />
      <UpdateDialog />
      {st.toast && !st.cloudAlert && (
        <div class="toast" role="status" data-testid="toast">
          {st.toast}
        </div>
      )}
    </>
  );
}
