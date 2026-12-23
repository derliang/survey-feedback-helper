// 媒體查詢的 hook 只有這一份（#337）：各畫面的斷點都從這裡取。
import { useEffect, useState } from 'preact/hooks';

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

/** 視窗寬度 ≥ 600 時為 true（平板與桌機）。 */
export const useWide = (): boolean => useMedia('(min-width: 600px)');

/** ≥1024 寬（桌機版面）。 */
export const useDesktop = (): boolean => useMedia('(min-width: 1024px)');

/** 桌機而且有滑鼠：才開放拖曳；其餘一律用「移到…」。 */
export const useDesktopMouse = (): boolean => useMedia('(min-width: 1024px) and (pointer: fine)');

/** 觸控為主的裝置（手機、平板）。掛上時讀一次：裝置的指標類型不會中途改變（整頁截圖時瀏覽器會暫時回報 false）。 */
export function useTouch(): boolean {
  const [touch] = useState(() => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
  return touch;
}
