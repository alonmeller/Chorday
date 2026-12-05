// Dev helper: serve a folder, open a page in headless Chromium, run an optional script, save a screenshot.
// usage: node tools/shot.mjs <rootDir> <outPng> [--w 412] [--h 915] [--dpr 2] [--path /index.html] [--eval file.js] [--wait 500] [--full]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); }

const args = process.argv.slice(2);
const root = path.resolve(args[0]);
const out = args[1];
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const flag = (k) => args.includes('--' + k);
const W = +opt('w', 412), H = +opt('h', 915), DPR = +opt('dpr', 2);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR, hasTouch: true, isMobile: true, permissions: ['microphone', 'camera'] });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}\n${e.stack || ''}`));
await page.goto(`http://127.0.0.1:${port}${opt('path', '/index.html')}`, { waitUntil: 'load' });
await page.waitForTimeout(+opt('wait', 600));
const ev = opt('eval', null);
if (ev) {
  const code = fs.readFileSync(ev, 'utf8');
  const fn = new Function('page', 'out', 'require', `return (async()=>{${code}})()`);
  const r = await fn(page, out, require);
  if (r !== undefined) console.log('RESULT', typeof r === 'string' ? r : JSON.stringify(r));
}
if (out && out !== '-') await page.screenshot({ path: out, fullPage: flag('full') });
if (logs.length) console.log(logs.join('\n'));
await browser.close();
server.close();
