import type { ComponentProps } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { set } from '../../app/store';
import { extra } from '../strings-extra';
import type { GoogleConnectDialog as Dialog } from './GoogleConnect';

type Props = ComponentProps<typeof Dialog>;

let loaded: typeof Dialog | null = null;

/** 「連接 Google」對話框：按下才載入程式（首頁不必帶著它，#349）。載入失敗時關閉並提示再試一次。 */
export function LazyGoogleConnectDialog(props: Props) {
  const [D, setD] = useState<typeof Dialog | null>(() => loaded);
  useEffect(() => {
    if (loaded) return;
    let alive = true;
    import('./GoogleConnect').then(
      (m) => {
        loaded = m.GoogleConnectDialog;
        if (alive) setD(() => m.GoogleConnectDialog);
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
  }, []);
  return D ? <D {...props} /> : null;
}
