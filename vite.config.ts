import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { APP_CSP, injectCsp } from './src/security/csp';

// 只在輸出時才用到的大型函式庫（PDF、Word、字型解壓與子集化）。這些區塊不預先快取，第一次用到時才由
// Service Worker 存進快取（#341 方案 a）：手機第一次造訪不必在背景多下載約 1.7 MB，又換不到離線輸出能力
// （字型與 wasm 本來就要在線上輸出過一次才會快取）。
const EXPORT_ONLY_LIBS = /node_modules\/(docx|woff2-encoder|pdf-lib|@pdf-lib\/[^/]+|tslib|pako|harfbuzzjs)\//;
const FIRST_SCREEN_LIBS = /node_modules\/(preact|fflate)\//;

/** 區塊是否只含輸出用的大型函式庫（不含任何專案原始碼）。 */
export function isExportOnlyChunk(moduleIds: readonly string[]): boolean {
  return (
    moduleIds.length > 0 &&
    moduleIds.every((id) => id.includes('/node_modules/')) &&
    moduleIds.some((id) => EXPORT_ONLY_LIBS.test(id)) &&
    !moduleIds.some((id) => FIRST_SCREEN_LIBS.test(id))
  );
}

const FONT_PATH = 'public/fonts/NotoSansTC-VF.woff2';
/** 字型檔內容的雜湊（8 碼）：字型換了，網址的 ?v= 與 Service Worker 的字型快取名稱都會跟著換（#341）。 */
const FONT_VERSION = createHash('sha256').update(readFileSync(FONT_PATH)).digest('hex').slice(0, 8);

// PWA 離線用：建置完成後
// - files.json：dist 裡全部的程式檔（發布時用來保留最近幾版的 assets，舊分頁才載得到延遲載入檔，#339）
// - precache.json：要預先快取的檔案＝files.json 扣掉只在輸出時用到的大型區塊（#341）
// - sw.js：BUILD 換成檔案清單的雜湊（內容一變，瀏覽器才會更新 Service Worker）；
//   ASSET_ID 換成字型雜湊與 wasm 檔名的雜湊（字型或 wasm 換版時，舊的字型快取會被刪掉，#341）
function precachePlugin(): Plugin {
  let outDir = 'dist';
  const exportOnly = new Set<string>();
  return {
    name: 'sfh-precache',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    generateBundle(_opts, bundle) {
      exportOnly.clear();
      for (const [file, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'chunk' && isExportOnlyChunk(chunk.moduleIds)) exportOnly.add(file);
        // WOFF2 解壓的 Worker 是另外打包的（在這裡是 asset），同樣只在輸出時用到
        if (/(^|\/)woff2\.worker-[^/]*\.js$/.test(file)) exportOnly.add(file);
      }
    },
    closeBundle() {
      const files: string[] = [];
      const wasm: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) {
            if (name !== 'fonts') walk(full);
          } else {
            const rel = relative(outDir, full).split('\\').join('/');
            if (rel.endsWith('.wasm')) wasm.push(rel);
            if (!/^(sw\.js|precache\.json|files\.json)$|\.(map|wasm|txt)$/.test(rel)) files.push(rel);
          }
        }
      };
      walk(outDir);
      files.sort();
      wasm.sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
      const id = hash.digest('hex').slice(0, 12);
      const assetId = createHash('sha256').update(FONT_VERSION).update(wasm.join('\n')).digest('hex').slice(0, 8);
      const precache = files.filter((f) => !exportOnly.has(f));
      if (precache.length === files.length) throw new Error('沒有找到輸出用的大型區塊，預先快取的範圍可能有誤（#341）');
      writeFileSync(join(outDir, 'files.json'), JSON.stringify([...files, ...wasm].sort()));
      writeFileSync(join(outDir, 'precache.json'), JSON.stringify(precache));
      const swPath = join(outDir, 'sw.js');
      const swSrc = readFileSync(swPath, 'utf8').split('__BUILD_ID__').join(id).split('__ASSET_ID__').join(assetId);
      if (swSrc.includes('__BUILD_ID__') || !swSrc.includes(`const BUILD = '${id}';`)) {
        throw new Error('sw.js 的 BUILD 常數沒有被換成建置雜湊（#221）');
      }
      if (swSrc.includes('__ASSET_ID__') || !swSrc.includes(`const ASSET_ID = '${assetId}';`)) {
        throw new Error('sw.js 的 ASSET_ID 常數沒有被換成字型與 wasm 的雜湊（#341）');
      }
      writeFileSync(swPath, swSrc);
    },
  };
}

// 內容安全政策（#347）：只在正式建置插入（開發伺服器的熱更新需要額外的連線與內嵌腳本）
function cspPlugin(): Plugin {
  return {
    name: 'sfh-csp',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: (html) => injectCsp(html, APP_CSP) },
  };
}

// 部署在 https://derliang.github.io/survey-feedback-helper/，所以正式建置要用子路徑
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

export default defineConfig(({ command }) => ({
  // 關於卡顯示的版本號（與發布的 version.json 同源：package.json）
  // 字型版本：載入字型時加在網址後（?v=），也當解壓後 TTF 快取的鍵（#341）
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __FONT_VERSION__: JSON.stringify(FONT_VERSION) },
  base: command === 'build' ? '/survey-feedback-helper/' : '/',
  plugins: [preact(), cspPlugin(), precachePlugin()],
  build: { target: 'es2022', sourcemap: false },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    environment: 'node',
  },
}));
