import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const require = createRequire(process.argv[2] + '/package.json');
const { chromium } = require('@playwright/test');
const b = await chromium.launch();
for (const [w, n] of [[1280, 'pv-d'], [390, 'pv-p']]) {
  const p = await b.newPage({ viewport: { width: w, height: 900 } });
  await p.goto(pathToFileURL(process.cwd() + '/site/pub/index.html').href);
  await p.evaluate(() => document.querySelectorAll('img').forEach((i) => (i.loading = 'eager')));
  await p.waitForLoadState('load'); await p.waitForTimeout(800);
  console.log(w, 'overflow', await p.evaluate((w) => document.documentElement.scrollWidth - w, w), 'broken', await p.evaluate(() => [...document.images].filter((i) => i.getAttribute('src') && !i.naturalWidth).length));
  await p.screenshot({ path: n + '.png', fullPage: true });
}
await b.close();
