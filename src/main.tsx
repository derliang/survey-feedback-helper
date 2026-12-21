import { render } from 'preact';
import { registerAssetCache } from './fonts/register-sw';
import { App } from './ui/App';
import { onUpdateWaiting } from './app/update';
import { announceOfflineReady } from './app/offline';
import { watchUnhandledRejections } from './app/crash';
import { set } from './app/store';
import { extra } from './ui/strings-extra';
import '../docs/design/tokens.css';
import './ui/app.css';

const root = document.getElementById('app')!;
root.replaceChildren(); // 清掉 index.html 內的靜態載入畫面
render(<App />, root);

// 非同步例外：簡短提示剛才的動作沒完成（render 例外由 App 內的錯誤邊界處理，#350）
watchUnhandledRejections(window, () => set({ toast: extra().crash.async }));

// PWA：正式站才註冊 Service Worker（離線也能開；不快取問卷資料）
if (import.meta.env.PROD) void registerAssetCache(onUpdateWaiting, announceOfflineReady);
