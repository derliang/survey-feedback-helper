// 把手拖曳排序：滑鼠按住移動超過 4px 才開始（5.26）；觸控要長按 350ms 才開始（避免和捲動打架）。每列另有上下移按鈕，不依賴手勢。
import { useRef, useState } from 'preact/hooks';

export interface DragInfo {
  id: string;
  target: string | null;
  before: boolean;
}

/** 把手元素需要的最小介面（測試用假元素也能用）。 */
export interface HandleEl {
  addEventListener(type: string, fn: (e: PointerEvent) => void, opts?: AddEventListenerOptions): void;
  setPointerCapture?(id: number): void;
}

/**
 * 按下把手後掛的暫時監聽（#327）：全部掛在同一個 AbortController 上，放開或取消時一次拿掉，
 * 不會每按一次就在把手上累積 pointermove／pointercancel 監聽。
 * - 滑鼠：移動超過 4px 才開始拖曳。
 * - 觸控：長按 350ms 才開始；還沒開始前移動超過 8px 就當作捲動，取消長按。
 * 回傳結束函式（放開、取消時也會自動呼叫）。
 */
export function armDrag(
  el: HandleEl,
  e: { pointerType: string; pointerId: number; clientX: number; clientY: number },
  cb: { start: () => void; moved: (x: number, y: number) => void; dragging: () => boolean; vibrate?: () => void },
): () => void {
  const ac = new AbortController();
  const o = { signal: ac.signal };
  const sx = e.clientX;
  const sy = e.clientY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const end = () => {
    clearTimeout(timer);
    ac.abort();
  };
  if (e.pointerType === 'mouse') {
    let armed = false;
    el.setPointerCapture?.(e.pointerId);
    el.addEventListener(
      'pointermove',
      (m) => {
        if (armed || Math.hypot(m.clientX - sx, m.clientY - sy) <= 4) return;
        armed = true;
        cb.start();
        cb.moved(m.clientX, m.clientY);
      },
      o,
    );
  } else {
    timer = setTimeout(() => {
      cb.start();
      cb.vibrate?.();
    }, 350);
    el.addEventListener(
      'pointermove',
      (m) => {
        if (!cb.dragging() && Math.hypot(m.clientX - sx, m.clientY - sy) > 8) clearTimeout(timer);
      },
      o,
    );
  }
  el.addEventListener('pointerup', end, o);
  el.addEventListener('pointercancel', end, o);
  return end;
}

export function useDragSort(onDrop: (id: string, target: string, before: boolean) => void) {
  const [drag, setDrag] = useState<DragInfo | null>(null);
  const ref = useRef<DragInfo | null>(null);

  const update = (d: DragInfo | null) => {
    const p = ref.current;
    // 目標與前後位置都沒變就不更新，避免每次滑鼠移動都重繪（#321）
    if (p && d && p.id === d.id && p.target === d.target && p.before === d.before) return;
    ref.current = d;
    setDrag(d);
  };
  const locate = (x: number, y: number, id: string) => {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-bid]');
    if (!el || el.dataset.bid === id) return { target: null, before: true };
    const r = el.getBoundingClientRect();
    return { target: el.dataset.bid ?? null, before: y < r.top + r.height / 2 };
  };

  const handleProps = (id: string) => ({
    onPointerDown: (e: PointerEvent) => {
      const el = e.currentTarget as HTMLElement;
      armDrag(el, e, {
        start: () => {
          el.setPointerCapture(e.pointerId);
          update({ id, target: null, before: true });
        },
        moved: (x, y) => update({ id, ...locate(x, y, id) }),
        dragging: () => ref.current !== null,
        vibrate: () => navigator.vibrate?.(15),
      });
    },
    onPointerMove: (e: PointerEvent) => {
      if (!ref.current) return;
      update({ id, ...locate(e.clientX, e.clientY, id) });
    },
    onPointerUp: () => {
      const d = ref.current;
      update(null);
      if (d?.target) onDrop(d.id, d.target, d.before);
    },
    onPointerCancel: () => update(null),
    onContextMenu: (e: Event) => e.preventDefault(),
  });
  return { drag, handleProps };
}
