// 路由畫面延遲載入：首頁 bundle 只含首頁，其餘畫面進入時才載入（硬規則 9）。
// 載入中與載入失敗的外觀統一（DESIGN 5.34 C）：300ms 後仍未完成才顯示骨架；失敗給錯誤提示加「重新載入」「回上一步」。
import { Component, type ComponentChildren, type ComponentType } from 'preact';
import { useEffect, useErrorBoundary, useState } from 'preact/hooks';
import { go, useApp, type Route } from '../app/store';
import { Notice } from './parts/parts';
import { extra } from './strings-extra';

/** 延遲 ms 後才變成 true；重新計時用 key。 */
function useDelayed(ms: number): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return on;
}

/** 載入中：一開始是空白（快的網路不閃），300ms 後仍未完成才出現骨架與一行說明。 */
export function LoadingPage() {
  const show = useDelayed(300);
  return (
    <main class="page" id="main" aria-busy="true">
      {show && (
        <div class="skel" data-testid="loading">
          <p class="skel-text" role="status">
            {extra().loadState.loading}
          </p>
          <div class="skel-bar" />
          <div class="skel-card" />
          <div class="skel-card short" />
        </div>
      )}
    </main>
  );
}

/**
 * 載入失敗：錯誤提示（標題、原因、你的資料還在）＋「重新載入」（主要）與「回上一步」。
 * 重試過仍失敗（retried）時多一段「開新分頁」的說明（#450）：WebKit 在同一分頁記住失敗的動態匯入，
 * 「重新載入」與整頁重新整理都不會再發請求，只有新分頁會重抓。
 */
export function LoadFailedPage({ onRetry, retried = false }: { onRetry: () => void; retried?: boolean }) {
  const st = useApp();
  const L = extra().loadState;
  return (
    <main class="page" id="main">
      <Notice
        kind="bad"
        title={L.failTitle}
        actions={
          <>
            <button class="btn primary small" type="button" onClick={onRetry}>
              {L.retry}
            </button>
            <button class="btn secondary small" type="button" onClick={() => go(backRoute(st.route, st.session != null))}>
              {L.back}
            </button>
          </>
        }
      >
        {L.failBody}
        {retried && <p>{L.stillFail}</p>}
      </Notice>
    </main>
  );
}

/** 「回上一步」要去哪：有載入資料且不在準備頁就回準備頁，否則回首頁。 */
export function backRoute(route: Route, hasSession: boolean): Route {
  return hasSession && route !== 'prepare' && route !== 'home' ? 'prepare' : 'home';
}

/**
 * 畫面錯誤邊界（#350）：畫面在 render 時丟出例外，只把這個區塊換成錯誤提示，不讓整頁變空白；
 * 資料留在 store 裡，「回上一步」回到準備頁或首頁，「重新整理」交給瀏覽器（有資料時瀏覽器會先問一次）。
 * 換了畫面（resetKey 改變）就清掉錯誤重新顯示。只顯示在畫面上，不回報、不蒐集（規則 5）。
 */
export function ScreenBoundary({ resetKey, children }: { resetKey: string; children: ComponentChildren }) {
  const [error, reset] = useErrorBoundary();
  useEffect(() => {
    if (error) reset();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在換畫面時清掉錯誤；error 改變時清掉會讓錯誤頁一閃就消失
  }, [resetKey]);
  if (error) return <CrashPage onSameRoute={reset} />;
  return <>{children}</>;
}

function CrashPage({ onSameRoute }: { onSameRoute: () => void }) {
  const st = useApp();
  const C = extra().crash;
  const back = () => {
    const to = backRoute(st.route, st.session != null);
    if (to === st.route) onSameRoute();
    else go(to);
  };
  return (
    <main class="page" id="main" data-testid="crash">
      <Notice
        kind="bad"
        title={C.title}
        actions={
          <>
            <button class="btn primary small" type="button" onClick={back}>
              {C.back}
            </button>
            <button class="btn secondary small" type="button" onClick={() => location.reload()}>
              {C.reload}
            </button>
          </>
        }
      >
        {C.body}
      </Notice>
    </main>
  );
}

/** 載入一個畫面元件；key 變了（例如選課的 stats／output）就重新載入。 */
export function RouteLoader({ load, id }: { load: () => Promise<ComponentType>; id: string }) {
  const [View, setView] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setView(null);
    setFailed(false);
    load().then(
      (c) => alive && setView(() => c),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load 是固定的模組載入函式，重試由 attempt 觸發
  }, [id, attempt]);
  if (failed) return <LoadFailedPage retried={attempt > 0} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!View) return <LoadingPage />;
  return <View />;
}

/** 外層（App 訂閱整個狀態）重繪時不跟著重繪；畫面自己用 useAppSelector 決定何時更新（#322）。 */
class Isolated extends Component<{ view: ComponentType }> {
  shouldComponentUpdate(next: { view: ComponentType }) {
    return next.view !== this.props.view;
  }
  render() {
    const View = this.props.view;
    return <View />;
  }
}

/** `isolated`：只給沒有用 props、且所有用到的狀態都自己訂閱的畫面。 */
export function lazyView(load: () => Promise<ComponentType>, { isolated = false } = {}): ComponentType {
  let loaded: ComponentType | null = null;
  const start = () => load().then((c) => (loaded = c));
  return function LazyView() {
    const [View, setView] = useState<ComponentType | null>(() => loaded); // 要包成函式：loaded 本身是元件函式，直接傳會被 useState 當初始化函式呼叫
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
      if (loaded) return;
      setFailed(false);
      start().then((c) => setView(() => c), () => setFailed(true));
    }, [attempt]);
    if (failed) return <LoadFailedPage retried={attempt > 0} onRetry={() => setAttempt((n) => n + 1)} />;
    if (!View) return <LoadingPage />;
    return isolated ? <Isolated view={View} /> : <View />;
  };
}
