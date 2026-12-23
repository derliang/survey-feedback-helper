import { strings } from '../strings';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { focusTarget, isTopLayer, popLayer, pushLayer } from './sheet-stack';
import { radioTabIndex, rovingNext } from '../keys';

type IconName = 'restart' | 'gear' | 'check' | 'pencil' | 'back' | 'upload' | 'folder' | 'info' | 'warn' | 'alert' | 'lock' | 'list' | 'chevron' | 'layout';

const PATHS: Record<IconName, string> = {
  restart: 'M4 12a8 8 0 1 0 3-6.2M4 4v4h4',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .5-1.5-1.3.3-2-3-1-1 1.8h-2L9 2.2 6 3.2l.3 2L4.8 6.5 2.8 6l-1 3 2 1v2l-2 1 1 3 2-.5 1.5 1.3-.3 2 3 1 1-1.8h2l1 1.8 3-1-.3-2 1.5-1.3 2 .5 1-3z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  pencil: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  back: 'M15 5l-7 7 7 7',
  upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  folder: 'M3 6h6l2 2h10v11H3z',
  info: 'M12 8v.01M12 11v6M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  warn: 'M12 9v5M12 17v.01M10.3 4l-8 14a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0z',
  alert: 'M12 8v5M12 16v.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  chevron: 'M6 9l6 6 6-6',
  layout: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7',
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg class="ic" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

type NoticeKind = 'info' | 'warn' | 'bad' | 'ok';
const NOTICE_ICON: Record<NoticeKind, IconName> = { info: 'info', warn: 'warn', bad: 'alert', ok: 'check' };

/** 提示：圖示加文字，不只靠顏色。 */
export function Notice(props: { kind?: NoticeKind; title?: string; children?: ComponentChildren; actions?: ComponentChildren; role?: string }) {
  const kind = props.kind ?? 'info';
  return (
    <div class={`notice notice-${kind}`} role={(props.role ?? (kind === 'bad' ? 'alert' : 'status')) as 'alert'}>
      <Icon name={NOTICE_ICON[kind]} />
      <div class="notice-body">
        {props.title && <strong>{props.title}</strong>}
        {props.children && <p>{props.children}</p>}
        {props.actions && <div class="notice-actions">{props.actions}</div>}
      </div>
    </div>
  );
}


/** 「這次先關掉」的頁頂橫幅：只記在這次開啟網站期間（不寫入任何儲存），重新整理後若問題還在會再出現。 */
const bannerClosed = new Set<string>();

/**
 * 頁頂細橫幅（DESIGN 5.33 D①，使用者 2026-11-14 裁示 G1）：儲存警示用，一行字加一個動作，可關閉本次。
 * 手機窄到放不下時文字折行，高度至少 44。`id` 用來記住「這次已關閉」。
 */
export function TopBanner(props: { id: string; children: ComponentChildren; action?: ComponentChildren }) {
  const [, bump] = useState(0);
  if (bannerClosed.has(props.id)) return null;
  return (
    <div class="top-banner" role="status" data-testid={`banner-${props.id}`}>
      <div class="top-banner-in">
        <Icon name="warn" />
        <span class="top-banner-text">{props.children}</span>
        {props.action}
        <button
          class="btn ghost small"
          type="button"
          aria-label={strings.close}
          onClick={() => {
            bannerClosed.add(props.id);
            bump((n) => n + 1);
          }}
        >
          {strings.close}
        </button>
      </div>
    </div>
  );
}

/** 彈出面板：手機由下往上、平板靠右、桌機置中；點遮罩關閉。疊兩層時只有最上層回應 Esc 與 Tab（#317）。 */
export function Sheet(props: { title: string; onClose: () => void; children: ComponentChildren; footer?: ComponentChildren; label?: string; wide?: boolean; confirm?: boolean; login?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // 父層傳入的 onClose 可能隨狀態改變：Esc 與 ✕ 都要呼叫最新的那一個
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const me = pushLayer();
    const node = ref.current;
    node?.focus();
    // 鍵盤：Esc 關閉；Tab 只在面板內循環（不跑到後面的頁面）
    const onKey = (e: KeyboardEvent) => {
      if (!isTopLayer(me)) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        return onClose.current();
      }
      if (e.key !== 'Tab' || !ref.current) return;
      // tabindex="-1" 的元件（單選群組裡沒選中的項目）按 Tab 走不到，不能當循環的頭尾
      const items = [...ref.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]')].filter((el) => el.getAttribute('tabindex') !== '-1');
      if (items.length === 0) return e.preventDefault();
      const first = items[0] as HTMLElement;
      const last = items[items.length - 1] as HTMLElement;
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === ref.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      popLayer(me);
      // 等這一輪畫面更新完成再還原焦點：開啟前的元素可能隨之被移除（例如學生已移到別班、「移到…」鈕不見了），
      // 那就改回下一層面板或主要內容，不讓焦點掉到 <body>
      setTimeout(() => {
        // 焦點已經被放到別處（例如接著開了另一個面板）就不搶回來；只在焦點遺失時還原
        const at = document.activeElement;
        if (at && at !== document.body && !(node && node.contains(at))) return;
        const to = focusTarget(prev, () => {
          const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter((d) => d !== node);
          const el = dialogs[dialogs.length - 1] ?? document.getElementById('main');
          if (el && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
          return el;
        });
        to?.focus?.();
      }, 0);
    };
  }, []);
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && onClose.current()}>
      <div class={props.wide ? 'sheet sheet-wide' : props.login ? 'sheet sheet-login' : props.confirm ? 'sheet sheet-confirm' : 'sheet'} role="dialog" aria-modal="true" aria-label={props.label ?? props.title} tabIndex={-1} ref={ref}>
        <div class="sheet-handle" aria-hidden="true" />
        <div class="sheet-head">
          <h2 class="sheet-title">{props.title}</h2>
          <button class="icbtn sheet-x" type="button" aria-label={strings.close} onClick={() => onClose.current()}>
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <div class="sheet-body">{props.children}</div>
        {props.footer && <div class="sheet-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

/**
 * 讀屏用的一行狀態（#319）：切換題目／子步驟時只播報「已切換到：名稱」，
 * 不把含大量內容與輸入框的容器設成 aria-live（那樣每次互動都會整區重唸）。
 */
export function LiveStatus({ text }: { text: string }) {
  return (
    <p class="sr" role="status" data-testid="live-status">
      {text}
    </p>
  );
}

/**
 * 媒體查詢的目前結果，視窗大小改變時跟著重繪（#326）。
 * 不要在 render 裡直接讀 `matchMedia(q).matches`：那只讀一次，拉寬視窗不會更新。
 */
export function useMedia(q: string): boolean {
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia(q);
    const f = () => setOn(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [q]);
  return on;
}

/**
 * 單選群組（role="radiogroup"）的方向鍵（#329，WAI-ARIA 單選群組模式）：←↑→↓ 移到上／下一項並選取，
 * Home／End 到第一／最後一項。掛在群組容器的 onKeyDown；各選項的 tabIndex 用 radioTabIndex 決定。
 */
export function onRadioKeys(e: KeyboardEvent): void {
  radioKeys(e, true);
}

const enabled = (r: Element): boolean => !r.hasAttribute('disabled') && r.getAttribute('aria-disabled') !== 'true';

function radioKeys(e: KeyboardEvent, select: boolean): void {
  const box = e.currentTarget as HTMLElement;
  const radios = [...box.querySelectorAll<HTMLElement>('[role="radio"]')].filter((r) => enabled(r) && r.closest('[role="radiogroup"]') === box);
  const i = radios.indexOf(document.activeElement as HTMLElement);
  if (i < 0) return;
  const n = rovingNext(e.key, i, radios.length);
  if (n === null) return;
  e.preventDefault();
  radios[n]?.focus();
  if (select) radios[n]?.click();
}

/**
 * 自製選項的單選群組（#329）：整組只有一個 Tab 停駐點（選中者，沒有就第一個可用的），方向鍵在組內移動。
 * `keys`：'select' 移到即選取；'focus' 只移焦點（選項一按就套用並消失時用）；'none' 呼叫端自己處理方向鍵。
 */
export function RadioGroup({ keys = 'select', children, ...rest }: { children: ComponentChildren; keys?: 'select' | 'focus' | 'none'; class?: string; 'aria-label'?: string; 'aria-labelledby'?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const radios = [...(ref.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
    const usable = radios.filter(enabled);
    const stop = usable.find((r) => r.getAttribute('aria-checked') === 'true') ?? usable[0];
    for (const r of radios) r.tabIndex = r === stop ? 0 : -1;
  });
  return (
    <div {...rest} ref={ref} role="radiogroup" onKeyDown={keys === 'none' ? undefined : (e) => radioKeys(e, keys === 'select')}>
      {children}
    </div>
  );
}

/** 圖表容器的方向鍵：在可聚焦的長條之間移動，只保留一個 Tab 停駐點（#328）。 */
export function onChartKeys(e: KeyboardEvent): void {
  const box = e.currentTarget as HTMLElement;
  const bars = [...box.querySelectorAll<SVGGElement>('.bar')];
  const i = bars.indexOf(document.activeElement as SVGGElement);
  if (i < 0) return;
  const n = rovingNext(e.key, i, bars.length);
  if (n === null) return;
  e.preventDefault();
  bars.forEach((b, k) => b.setAttribute('tabindex', k === n ? '0' : '-1'));
  bars[n]?.focus();
}

/** 視窗寬度 ≥ 600 時為 true（平板與桌機）。 */
export function useWide(): boolean {
  return useMedia('(min-width: 600px)');
}

/** fixed：桌機也固定在視窗底（5.33 D3）；預設桌機是頁內靠右的一排。 */
export function ActBar(props: { children: ComponentChildren; fixed?: boolean }) {
  return <div class={props.fixed ? 'actbar actbar-fixed' : 'actbar'}>{props.children}</div>;
}

/** Google 選帳號畫面的示意圖（自畫、虛構帳號；「選這個」用文字加底色，不只靠顏色）。登入前提示卡與教學共用。 */
/** ≥1024 寬（桌機版面）。 */
export function useDesktop(): boolean {
  return useMedia('(min-width: 1024px)');
}

/** 登入前示意圖（DESIGN 5.39 P8）：手機與平板收成一列、點開才展開；桌機直接展開。 */
export function ChooserFold() {
  const desktop = useDesktop();
  if (desktop) return <AccountChooser />;
  return (
    <details class="g-fold" data-testid="g-fold">
      <summary>{strings.google.foldLabel}</summary>
      <AccountChooser />
    </details>
  );
}

export function AccountChooser() {
  const G = strings.google;
  const row = (a: readonly string[], pick: boolean) => (
    <div class={`g-row${pick ? ' g-pick' : ''}`}>
      <strong>{a[0]}</strong>
      <span class="g-mail">{a[1]}</span>
      <span class="g-note">{a[2]}</span>
      {pick && <em>{G.pickThis}</em>}
    </div>
  );
  return (
    <figure class="g-chooser" role="group" aria-label={G.chooserLabel}>
      <strong class="g-title">{G.chooserTitle}</strong>
      {row(G.accountA, false)}
      {row(G.accountB, true)}
      <div class="g-row g-other">
        <strong>{G.other}</strong>
        <span class="g-note">{G.otherNote}</span>
        <span class="g-tag">{G.toVerify}</span>
      </div>
      <figcaption>{G.chooserNote}</figcaption>
    </figure>
  );
}

/** 粗估標籤寬度（以 16px 為單位）：中日韓字 1、其餘約 0.55。 */
const labelUnits = (t: string): number => [...t].reduce((n, ch) => n + (/[⺀-鿿＀-￯]/.test(ch) ? 1 : 0.55), 0);

/**
 * 單選選項（DESIGN 5.34 D）：2–4 項且每項標籤在窄欄（約 300px）下都能單行才用分段控制 `.seg`；
 * 否則改成單選選項卡 `.rcard` 直排。英文與長標籤因此不會折成四行。
 */
export function OptionGroup<T extends string | number>(props: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  const n = props.options.length;
  const fits = n >= 2 && n <= 4 && props.options.every((o) => labelUnits(o.label) * 15 + 24 <= 300 / n);
  const anyOn = props.options.some((o) => o.value === props.value);
  if (fits) {
    return (
      <div class="seg" role="radiogroup" aria-label={props.label} onKeyDown={onRadioKeys}>
        {props.options.map((o, i) => (
          <button key={String(o.value)} type="button" role="radio" aria-checked={props.value === o.value} tabIndex={radioTabIndex(props.value === o.value, i, anyOn)} class={props.value === o.value ? 'on' : ''} onClick={() => props.onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div class="rcards" role="radiogroup" aria-label={props.label} onKeyDown={onRadioKeys}>
      {props.options.map((o, i) => {
        const on = props.value === o.value;
        return (
          <button key={String(o.value)} type="button" role="radio" aria-checked={on} tabIndex={radioTabIndex(on, i, anyOn)} class={`rcard${on ? ' on' : ''}`} onClick={() => props.onChange(o.value)}>
            <span class="radio" aria-hidden="true" />
            <span class="rc-main">
              <strong>{o.label}</strong>
            </span>
          </button>
        );
      })}
    </div>
  );
}
