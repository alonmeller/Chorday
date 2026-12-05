// Dev helper: tile PNGs into one contact sheet. usage: node tools/sheet.mjs out.png cols a.png b.png ...
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let sharp;
try { sharp = require('sharp'); } catch { sharp = require('/opt/npm-tools/node_modules/sharp'); }
const [out, colsS, ...files] = process.argv.slice(2);
const cols = +colsS;
const metas = await Promise.all(files.map((f) => sharp(f).metadata()));
const cw = Math.max(...metas.map((m) => m.width));
const ch = Math.max(...metas.map((m) => m.height));
const rows = Math.ceil(files.length / cols);
const gap = 12;
const W = cols * cw + (cols + 1) * gap;
const H = rows * ch + (rows + 1) * gap;
const composite = files.map((f, i) => ({ input: f, left: gap + (i % cols) * (cw + gap), top: gap + Math.floor(i / cols) * (ch + gap) }));
await sharp({ create: { width: W, height: H, channels: 3, background: '#666' } }).composite(composite).png().toFile(out);
console.log(out, W, H);
