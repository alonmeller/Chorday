// Run with: node tools/shot.mjs app/src/main/assets/www - --eval tools/tests/smoke.js
// Plays the instrument with synthetic touches and checks that sound comes out.
const S = '/home/claude/scratch/shots/';
await page.evaluate(() => {
  const cv = document.getElementById('face');
  window.__touch = (type, id, x, y) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: id === 1 }));
  window.__rms = () => {
    const { app } = window.chorday;
    const e = app.engine;
    if (!e.__an) { e.__an = e.ctx.createAnalyser(); e.__an.fftSize = 2048; e.limiter.connect(e.__an); }
    const b = new Float32Array(2048); e.__an.getFloatTimeDomainData(b);
    let s = 0; for (const v of b) s += v * v; return Math.sqrt(s / b.length);
  };
});
const L = await page.evaluate(() => JSON.parse(JSON.stringify(window.chorday.ui.L)));
const key = (d) => L.keys.find((k) => k.degree === d);
const t = (type, id, x, y) => page.evaluate(([a, b, c, d]) => window.__touch(a, b, c, d), [type, id, x, y]);
const state = () => page.evaluate(() => { const { app } = window.chorday; return { chord: app.context.chord.name, active: app.context.active, menu: app.menu, voices: app.engine.voices.size, roll: app.out.roll.length, ctx: app.engine.ctx && app.engine.ctx.state, melody: app.melody.map((n) => n.name).join(' ') }; });
const out = {};

// chord I, then the stick to the right (7th)
await t('pointerdown', 1, key(0).x, key(0).y);
await page.waitForTimeout(350);
out.afterDown = await state();
out.rmsChord = await page.evaluate(() => window.__rms());
await t('pointerdown', 2, L.stick.x, L.stick.y);
await t('pointermove', 2, L.stick.x + L.stick.travel, L.stick.y);
await page.waitForTimeout(200);
out.stickEast = await state();
await page.screenshot({ path: S + 'play-chord.png' });
await t('pointermove', 2, L.stick.x, L.stick.y - L.stick.travel);
await page.waitForTimeout(120);
out.stickNorth = await state();
await t('pointerup', 2, L.stick.x, L.stick.y);
// slide from I to IV (glide)
await t('pointermove', 1, key(3).x, key(3).y);
await page.waitForTimeout(250);
out.slid = await state();
// melody key 3 while holding
const mk = L.melody[3];
await t('pointerdown', 3, mk.x + mk.w / 2, mk.y + mk.h / 2);
await page.waitForTimeout(200);
out.rmsBoth = await page.evaluate(() => window.__rms());
await page.screenshot({ path: S + 'play-melody.png' });
await t('pointerup', 3, mk.x, mk.y);
await t('pointerup', 1, key(3).x, key(3).y);
await page.waitForTimeout(900);
out.released = await state();

// every menu page
for (const f of [...L.funcs, ...L.tops]) {
  await t('pointerdown', 9, f.x + f.w / 2, f.y + f.h / 2);
  await t('pointerup', 9, f.x + f.w / 2, f.y + f.h / 2);
  await page.waitForTimeout(150);
  await page.screenshot({ path: S + 'menu-' + f.id + '.png', clip: { x: L.bezel.x - 4, y: L.bezel.y - 4, width: L.bezel.w + 8, height: L.bezel.h + 8 } });
  out['menu_' + f.id] = (await state()).menu;
  await t('pointerdown', 9, f.x + f.w / 2, f.y + f.h / 2);
  await t('pointerup', 9, f.x + f.w / 2, f.y + f.h / 2);
}
return out;
