// main.js — boot: load fonts, build the instrument, wire the optional parts.
import { App } from './app.js';
import { UI, THEMES } from './ui.js';
import { Mic, Hum, Ear } from './listen.js';
import { Air } from './air.js';
import { Rec } from './rec.js';
import { Midi } from './midi.js';
import { Settings } from './settings.js';

async function boot() {
  const fonts = ['8px Tiny5', '13.5px Jersey15', '600 12px Brico', '700 16px Brico', '800 20px Brico'];
  try {
    await Promise.all(fonts.map((f) => document.fonts.load(f)));
  } catch (e) { /* fall back to system fonts */ }

  const app = new App();
  const ui = new UI(app, document.getElementById('face'));
  const mic = new Mic(app);
  app.hum = new Hum(app, mic);
  app.ear = new Ear(app, mic);
  app.air = new Air(app);
  app.rec = new Rec(app, ui);
  app.midi = new Midi(app);
  app.out.midi = app.midi;
  const settings = new Settings(app, ui);
  ui.onSettings = () => settings.show();

  const body = (THEMES[app.state.body] || THEMES.sky).body;
  document.body.style.background = body;
  if (app.native && app.native.setBodyColor) app.native.setBodyColor(body);
  if (app.state.midiOn) app.midi.enable(true);
  // build the sound engine now, so the first touch answers at once
  setTimeout(() => app.wake(), 400);

  // messages from the Android side
  window.chordayNative = (msg) => {
    if (!msg) return;
    if (msg.type === 'midiStatus') app.midi.onStatus(msg);
    else if (msg.type === 'clock') app.midi.onClock(msg);
    else if (msg.type === 'pause') app.pause();
    else if (msg.type === 'resume') app.resume();
  };
  // Android back button: close what is open; false lets the system handle it
  window.chordayBack = () => {
    const player = document.getElementById('player');
    if (!player.hidden) {
      player.hidden = true;
      player.innerHTML = '';
      return true;
    }
    if (settings.open) {
      settings.hide();
      return true;
    }
    if (app.menu) {
      ui.setMenu(app.menu);
      return true;
    }
    return false;
  };
  const leave = () => {
    if (app.rec.state === 'recording') app.rec.stop();
    app.hum.cancel();
    app.ear.cancel();
    if (app.air.state === 'on') app.air.stop();
    app.pause();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leave();
    else app.resume();
  });
  window.chorday = { app, ui, settings };

  // A line in the log describing where things are, so a test can press them.
  const describe = () => {
    const L = ui.L;
    const pad = app.native && app.native.insets ? app.native.insets().split(',').map(Number) : [0, 0];
    console.log('chorday-layout ' + JSON.stringify({
      w: ui.w, h: ui.h, dpr: window.devicePixelRatio * ui.zoom, pad,
      keys: L.keys, melody: L.melody, funcs: L.funcs, tops: L.tops, buttons: L.buttons, gear: L.gear, stick: L.stick, lcd: L.lcd,
    }));
  };
  setTimeout(describe, 1500);
  let resizeTimer = 0;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(describe, 700); });
  if (location.search.includes('selftest')) setTimeout(() => selfTest(app), 9000);
}

// Started only by the build's emulator run: checks what this WebView can do.
async function selfTest(app) {
  const out = { ua: navigator.userAgent, native: !!app.native, fonts: document.fonts.check('8px Tiny5') && document.fonts.check('700 16px Brico') };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    app.wake();
    await wait(600);
    const e = app.engine;
    out.audio = { state: e.ctx.state, rate: e.ctx.sampleRate, base: e.ctx.baseLatency, output: e.ctx.outputLatency };
    const an = e.ctx.createAnalyser();
    an.fftSize = 2048;
    e.limiter.connect(an);
    app.chordDown(0, 901);
    await wait(500);
    const buf = new Float32Array(2048);
    an.getFloatTimeDomainData(buf);
    out.audio.rms = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length);
    app.chordUp(901);
    out.recorder = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .filter((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
    for (const [name, c] of [['mic', { audio: true }], ['camera', { video: { facingMode: 'user' } }]]) {
      try {
        const s = await navigator.mediaDevices.getUserMedia(c);
        out[name] = s.getTracks().map((t) => t.kind + ':' + t.readyState).join(',');
        s.getTracks().forEach((t) => t.stop());
      } catch (err) {
        out[name] = 'error ' + err.name;
      }
    }
    await app.rec.start();
    app.chordDown(4, 902);
    await wait(2200);
    app.chordUp(902);
    app.rec.stop();
    await wait(1500);
    out.clip = app.rec.blob ? { type: app.rec.blob.type, bytes: app.rec.blob.size, state: app.rec.state } : { state: app.rec.state, error: app.rec.error };
    if (app.rec.blob && app.native) {
      await app.rec.save();
      out.clip.saved = app.rec.saved;
      out.clip.note = app.rec.note;
    }
    app.rec.discard();
    app.menu = null;
  } catch (err) {
    out.error = String(err && err.stack ? err.stack : err);
  }
  console.log('chorday-selftest ' + JSON.stringify(out));
}

window.addEventListener('error', (e) => console.log('js-error ' + e.message + ' ' + (e.filename || '') + ':' + (e.lineno || '')));
window.addEventListener('unhandledrejection', (e) => console.log('js-error unhandled ' + (e.reason && e.reason.stack ? e.reason.stack : e.reason)));

boot();
