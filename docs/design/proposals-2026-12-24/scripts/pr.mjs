import { createRequire } from 'node:module';
const require = createRequire(process.argv[2] + '/package.json');
const { chromium } = require('@playwright/test');
import { readFileSync } from 'node:fs';
const b = await chromium.launch(); const p = await b.newPage();
await p.setContent(readFileSync('now/out-fb-print.html','utf8'), { waitUntil: 'load' });
await p.pdf({ path: 'now/out-fb-print.pdf', preferCSSPageSize: true, printBackground: true });
await b.close();
