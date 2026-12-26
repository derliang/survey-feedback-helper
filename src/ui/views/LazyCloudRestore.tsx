import { useEffect, useState } from 'preact/hooks';
import { set } from '../../app/store';
import { extra } from '../strings-extra';
import type { CloudRestoreDialog as Dialog } from './CloudRestore';

let loaded: typeof Dialog | null = null;

/** 「從 Google 雲端硬碟讀回」對話框：按下才載入（首頁不必帶著它）。 */
export function LazyCloudRestoreDialog(props: { onClose: () => void }) {
  const [D, setD] = useState<typeof Dialog | null>(() => loaded);
  useEffect(() => {
    if (loaded) return;
    let alive = true;
    import('./CloudRestore').then(
      (m) => {
        loaded = m.CloudRestoreDialog;
        if (alive) setD(() => m.CloudRestoreDialog);
      },
      () => {
        if (!alive) return;
        set({ toast: extra().crash.async });
        props.onClose();
      },
    );
    return () => {
      alive = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在掛上時載入一次
  }, []);
  return D ? <D {...props} /> : null;
}
