import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const repo = process.argv[2];
const require = createRequire(repo + '/package.json');
const { chromium } = require('@playwright/test');
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 900, height: 900 } });
for (const [f, o] of [['輸出文件-個人回饋單學生版','mk-student'],['輸出文件-意見調查班級報告','mk-opinion']]) {
  await p.goto(pathToFileURL(`${repo}/docs/design/mockups/${f}.html`).href);
  await p.screenshot({ path: `now/${o}.png`, fullPage: true });
}
await b.close();
