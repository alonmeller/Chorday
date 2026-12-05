// lcd.js — the dot-matrix display: a 128x72 one-bit picture, redrawn every frame.
// Pages draw themselves and register touch regions in display pixels.
import { PRESETS, KITS, DRUM_TRACKS } from './audio.js';
import { BEATS } from './seq.js';
import { PLAY_AS, RATES } from './performer.js';
import { ROOT_NAMES, SCALES, stickLegend, chordFor } from './theory.js';

export const LCD_W = 128;
export const LCD_H = 72;

const FONTS = {
  S: { font: '8px Tiny5', cap: 5 },
  M: { font: '16px Tiny5', cap: 10 },
  L: { font: '27px Jersey15', cap: 16 },
};

export class Lcd {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = LCD_W;
    this.canvas.height = LCD_H;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.ctx.imageSmoothingEnabled = false;
    this.hits = [];
    this.ink = [28, 42, 36];
  }

  setInk(hex) {
    const n = parseInt(hex.slice(1), 16);
    this.ink = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  begin() {
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, LCD_W, LCD_H);
    c.fillStyle = '#000';
    c.textBaseline = 'alphabetic';
    this.hits = [];
  }

  // Snap to pure on/off pixels in the ink colour.
  end() {
    const img = this.ctx.getImageData(0, 0, LCD_W, LCD_H);
    const d = img.data;
    const [r, g, b] = this.ink;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] >= 110) {
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
        d[i + 3] = 255;
      } else d[i + 3] = 0;
    }
    this.ctx.putImageData(img, 0, 0);
  }

  textW(str, size = 'S') {
    this.ctx.font = FONTS[size].font;
    return Math.ceil(this.ctx.measureText(str).width) - 1;
  }

  // y is the top of the capital letters
  text(str, x, y, size = 'S', align = 'left', cut = false) {
    const c = this.ctx;
    const f = FONTS[size];
    c.font = f.font;
    let tx = Math.round(x);
    if (align !== 'left') {
      const w = this.textW(str, size);
      tx = Math.round(align === 'center' ? x - w / 2 : x - w);
    }
    if (cut) c.globalCompositeOperation = 'destination-out';
    c.fillText(str, tx, Math.round(y) + f.cap);
    if (cut) c.globalCompositeOperation = 'source-over';
  }

  // small text wrapped to a width, centred on x; returns the y after the last line
  lines(str, x, y, maxW) {
    let line = '';
    for (const word of String(str).split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && this.textW(next) > maxW) {
        this.text(line, x, y, 'S', 'center');
        y += 8;
        line = word;
      } else line = next;
    }
    if (line) {
      this.text(line, x, y, 'S', 'center');
      y += 8;
    }
    return y;
  }

  rect(x, y, w, h) {
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  clear(x, y, w, h) {
    this.ctx.clearRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  frame(x, y, w, h) {
    this.rect(x + 1, y, w - 2, 1);
    this.rect(x + 1, y + h - 1, w - 2, 1);
    this.rect(x, y + 1, 1, h - 2);
    this.rect(x + w - 1, y + 1, 1, h - 2);
  }

  // solid block with the corner pixels knocked off
  block(x, y, w, h) {
    this.rect(x, y + 1, w, h - 2);
    this.rect(x + 1, y, w - 2, 1);
    this.rect(x + 1, y + h - 1, w - 2, 1);
  }

  // arrow: dir -1 left, 1 right, pointing from a 5px tall base
  tri(x, y, dir) {
    for (let i = 0; i < 3; i++) {
      const cx = dir > 0 ? x + i : x + 2 - i;
      this.rect(cx, y + i, 1, 5 - 2 * i);
    }
  }

  hit(x, y, w, h, handlers) {
    this.hits.push({ x, y, w, h, ...handlers });
  }

  // A touchable cell with a centred label; filled when on.
  cell(x, y, w, h, label, on, onDown, size = 'S') {
    const cap = FONTS[size].cap;
    if (on) this.block(x, y, w, h);
    else this.frame(x, y, w, h);
    if (label) this.text(label, x + w / 2 + 0.5, y + Math.floor((h - cap) / 2), size, 'center', !!on);
    if (onDown) this.hit(x, y, w, h, { down: onDown });
  }

  bar(x, y, w, h, value) {
    this.frame(x, y, w, h);
    const fill = Math.round((w - 4) * Math.max(0, Math.min(1, value)));
    if (fill > 0) this.rect(x + 2, y + 2, fill, h - 4);
  }

  hitAt(px, py) {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      if (px >= h.x && px < h.x + h.w && py >= h.y && py < h.y + h.h) return h;
    }
    return null;
  }
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- pages ------------------------------------------------------------------

function status(lcd, app) {
  const s = app.state;
  lcd.text(app.key.label, 1, 1);
  const bpm = (app.transport.external ? 'ext ' : '') + (Number.isInteger(s.bpm) ? s.bpm : s.bpm.toFixed(1));
  lcd.text(bpm, 127, 1, 'S', 'right');
  // beat lamp: a small square that fills on each beat while the transport runs
  if (app.transport.running) {
    const beat = app.transport.beat;
    const phase = beat - Math.floor(beat);
    const w = lcd.textW(bpm);
    if (phase < 0.3) lcd.rect(127 - w - 6, 2, 3, 3);
    else lcd.frame(127 - w - 6, 2, 3, 3);
  }
  lcd.rect(0, 8, LCD_W, 1);
}

const ROLL_TOP = 10;
const ROLL_BOTTOM = 62;
const ROLL_LOW = 36;
const ROLL_SPEED = 26; // pixels per second

function home(lcd, app) {
  const now = app.now();
  const mid = PRESETS[app.state.preset].name;
  lcd.text(mid, 64, 1, 'S', 'center');

  // note roll: newest at the right edge
  for (const e of app.out.roll) {
    const x0 = LCD_W - (now - e.t0) * ROLL_SPEED;
    const x1 = e.t1 == null ? LCD_W : LCD_W - (now - e.t1) * ROLL_SPEED;
    if (x1 < 0 || x0 > LCD_W) continue;
    const y = Math.max(ROLL_TOP, ROLL_BOTTOM - 1 - (e.midi - ROLL_LOW));
    const a = Math.max(0, Math.round(x0));
    const b = Math.min(LCD_W, Math.max(a + 1, Math.round(x1)));
    lcd.rect(a, y, b - a, 1);
  }

  // before the first note: say what to do, where the notes will scroll
  if (!app.played) {
    lcd.text('hold a round key', 127, 34, 'S', 'right');
    lcd.text('tilt the stick while it rings', 127, 43, 'S', 'right');
    lcd.text('slide across keys to glide', 127, 52, 'S', 'right');
  }

  // chord name, large, over the roll
  const c = app.context.chord;
  const name = c.name;
  const big = lcd.textW(name, 'L') <= 100 ? 'L' : 'M';
  const w = lcd.textW(name, big);
  const h = big === 'L' ? 21 : 14; // capitals plus room for the tail of a j or 9
  lcd.clear(0, ROLL_TOP + 1, w + 6, h + 5);
  if (app.context.active) {
    lcd.block(1, ROLL_TOP + 2, w + 5, h + 3);
    lcd.text(name, 3, ROLL_TOP + 4, big, 'left', true);
  } else {
    lcd.text(name, 3, ROLL_TOP + 4, big);
  }
  const num = c.numeral;
  lcd.clear(w + 7, ROLL_TOP + 3, lcd.textW(num) + 3, 8);
  lcd.text(num, w + 9, ROLL_TOP + 4);

  // bottom line: how chords are played, loop state
  lcd.rect(0, 63, LCD_W, 1);
  const pa = PLAY_AS.find((p) => p.id === app.state.playAs);
  let left = pa.name;
  if (pa.id !== 'chord' && pa.id !== 'strum') left += ' ' + RATES[app.state.rate].name;
  if (app.state.hold) left += ' hold';
  lcd.text(left, 1, 66);
  const lp = app.looper;
  const st = lp.state;
  let right = '';
  if (st === 'armed') right = 'loop ready';
  else if (st === 'rec') right = 'loop rec';
  else if (st === 'overdub') right = 'loop dub';
  else if (st === 'play') right = 'loop ' + lp.layers.length;
  else if (st === 'stopped') right = 'loop held';
  if (app.midi && app.midi.connected) right = (right ? right + ' ' : '') + 'midi';
  if (right) lcd.text(right, 127, 66, 'S', 'right');
  const p = lp.progress();
  if (p >= 0) {
    lcd.clear(0, 63, LCD_W, 1);
    lcd.rect(0, 63, Math.max(1, Math.round(p * LCD_W)), 1);
  }
}

function keyPage(lcd, app) {
  for (let i = 0; i < 12; i++) {
    const col = i % 6;
    const rowI = Math.floor(i / 6);
    lcd.cell(1 + col * 21, 11 + rowI * 15, 20, 14, ROOT_NAMES[i], app.state.keyRoot === i, () => app.setKeyRoot(i));
  }
  const scale = SCALES.find((s) => s.id === app.state.scaleId);
  lcd.cell(1, 42, 20, 14, '', false, () => app.stepScale(-1));
  lcd.tri(9, 46, -1);
  lcd.cell(107, 42, 20, 14, '', false, () => app.stepScale(1));
  lcd.tri(116, 46, 1);
  lcd.text(scale.name, 64, 44, 'M', 'center');
  lcd.text('octave', 1, 62);
  const o = app.state.octave;
  lcd.cell(64, 58, 20, 13, '-', o === -1, () => app.setOctave(-1));
  lcd.cell(85, 58, 21, 13, '0', o === 0, () => app.setOctave(0));
  lcd.cell(107, 58, 20, 13, '+', o === 1, () => app.setOctave(1));
}

function slider(lcd, x, y, w, label, value, set) {
  const lw = lcd.textW(label) + 3;
  lcd.text(label, x, y + 3);
  lcd.bar(x + lw, y, w - lw, 11, value);
  const handle = (fx) => set(Math.max(0, Math.min(1, (fx * w - lw - 2) / (w - lw - 4))));
  lcd.hit(x, y - 1, w, 13, { down: handle, drag: handle });
}

function soundPage(lcd, app) {
  PRESETS.forEach((p, i) => {
    const col = i % 2;
    const rowI = Math.floor(i / 2);
    lcd.cell(1 + col * 64, 10 + rowI * 12, 62, 11, p.name, app.state.preset === i, () => app.setPreset(i));
  });
  slider(lcd, 1, 60, 62, 'tone', app.state.tone, (v) => app.setTone(v));
  slider(lcd, 65, 60, 62, 'room', app.state.space, (v) => app.setSpace(v));
}

function playPage(lcd, app) {
  PLAY_AS.forEach((p, i) => {
    const col = i % 2;
    const rowI = Math.floor(i / 2);
    lcd.cell(1 + col * 64, 10 + rowI * 12, 62, 11, p.name, app.state.playAs === p.id, () => app.setPlayAs(p.id));
  });
  RATES.forEach((r, i) => {
    lcd.cell(1 + i * 23, 59, 22, 12, r.name, app.state.rate === i, () => app.setRate(i));
  });
  lcd.cell(96, 59, 31, 12, 'hold', app.state.hold, () => app.toggleHold());
}

function drumPage(lcd, app, ui) {
  const tr = ui.drumTrack;
  DRUM_TRACKS.forEach((name, i) => {
    lcd.cell(1 + i * 25 + (i > 1 ? 1 : 0), 10, 24, 11, name, tr === i, () => { ui.drumTrack = i; });
  });
  const rowData = app.drums.rows[tr];
  const playing = app.transport.running ? app.drums.step : -1;
  for (let s = 0; s < 16; s++) {
    const x = (s % 8) * 16;
    const y = 23 + Math.floor(s / 8) * 17;
    const on = !!rowData[s];
    if (on) lcd.block(x + 1, y, 14, 15);
    else lcd.frame(x + 1, y, 14, 15);
    if (s % 4 === 0) {
      // mark the beats
      if (on) lcd.clear(x + 7, y + 12, 2, 1);
      else lcd.rect(x + 7, y + 12, 2, 1);
    }
    if (s === playing) {
      if (on) lcd.clear(x + 5, y + 5, 6, 5);
      else lcd.rect(x + 5, y + 5, 6, 5);
    }
    lcd.hit(x, y, 16, 16, { down: () => { app.wake(); const v = app.drums.toggle(tr, s); if (v && !app.transport.running) app.out.drum(DRUM_TRACKS[tr], app.now(), 0.9); app.haptic('tick'); } });
  }
  // beat preset, kit, and whether the drums sound at all
  lcd.cell(1, 58, 13, 13, '', false, () => app.loadBeat(app.drums.beatIndex - 1));
  lcd.tri(6, 62, -1);
  lcd.cell(58, 58, 13, 13, '', false, () => app.loadBeat(app.drums.beatIndex + 1));
  lcd.tri(63, 62, 1);
  lcd.text(BEATS[app.drums.beatIndex].name, 36, 62, 'S', 'center');
  lcd.cell(73, 58, 31, 13, KITS[app.state.kit].name, false, () => { app.setKit(app.state.kit + 1); app.wake(); app.out.drum('snare', app.now(), 0.9); });
  lcd.cell(106, 58, 21, 13, app.state.drumsOn ? 'on' : 'off', app.state.drumsOn, () => app.toggleDrums());
}

function tempoPage(lcd, app, ui) {
  const bpm = app.state.bpm;
  lcd.cell(1, 11, 26, 30, '', false, null);
  lcd.rect(10, 25, 8, 2);
  lcd.hit(1, 11, 26, 30, { down: () => ui.repeat(() => app.setBpm(Math.round(app.state.bpm) - 1)) });
  lcd.cell(101, 11, 26, 30, '', false, null);
  lcd.rect(110, 25, 8, 2);
  lcd.rect(113, 22, 2, 8);
  lcd.hit(101, 11, 26, 30, { down: () => ui.repeat(() => app.setBpm(Math.round(app.state.bpm) + 1)) });
  const label = Number.isInteger(bpm) ? String(bpm) : bpm.toFixed(1);
  lcd.text(label, 64, 14, 'L', 'center');
  lcd.text(app.transport.external ? 'following midi clock' : 'bpm', 64, 34, 'S', 'center');
  lcd.cell(1, 43, 126, 13, 'tap', false, () => app.tapTempo());
  lcd.text('swing', 1, 62);
  [0, 0.25, 0.5, 0.75].forEach((v, i) => {
    const on = Math.abs(app.state.swing - v) < 0.13;
    lcd.cell(28 + i * 25, 58, 24, 13, ['off', 'light', 'mid', 'deep'][i], on, () => app.setSwing(v));
  });
}

function loopPage(lcd, app) {
  const lp = app.looper;
  const st = lp.state;
  const bars = Math.round(lp.lengthBeats / 4);
  const msg = {
    empty: 'Empty',
    armed: lp.waitFirst ? 'Play to start' : 'Ready',
    rec: 'Recording',
    overdub: 'Adding',
    play: 'Playing',
    stopped: 'Paused',
  }[st];
  lcd.text(msg, 1, 11, 'M');
  const p = lp.progress();
  lcd.bar(1, 24, 126, 5, p < 0 ? 0 : p);
  lcd.text('bars', 1, 35);
  [1, 2, 4, 8].forEach((b, i) => {
    lcd.cell(27 + i * 25, 31, 24, 13, String(b), lp.bars === b, () => app.setLoopBars(b));
  });
  lcd.cell(1, 46, 30, 12, 'undo', false, () => { lp.undo(); app.haptic('tick'); });
  lcd.cell(33, 46, 30, 12, 'clear', false, () => { lp.clear(); app.haptic('tick'); });
  lcd.cell(65, 46, 30, 12, 'snap', lp.quant, () => app.toggleLoopQuant());
  lcd.cell(97, 46, 30, 12, 'click', lp.click, () => app.toggleLoopClick());
  const count = `${bars} bar${bars > 1 ? 's' : ''}, ${lp.layers.length} layer${lp.layers.length === 1 ? '' : 's'}`;
  const hint = st === 'empty' ? 'press the red button, then play'
    : st === 'armed' ? (lp.waitFirst ? 'the loop starts with your first note' : 'starts on the next bar')
      : st === 'rec' ? 'red button again ends the loop'
        : `${count} - red button adds one`;
  lcd.text(hint, 64, 63, 'S', 'center');
}

function button(lcd, label, x, y, w, onDown, on) {
  lcd.cell(x, y, w, 14, label, !!on, onDown);
}

function humPage(lcd, app) {
  const h = app.hum;
  if (!h) return;
  if (h.state === 'idle') {
    lcd.text('Hum a tune', 64, 12, 'M', 'center');
    lcd.text('and get chords that fit it', 64, 27, 'S', 'center');
    button(lcd, 'start listening', 24, 44, 80, () => h.start());
  } else if (h.state === 'listening') {
    // pitch trace
    const tr = h.trace;
    const n = tr.length;
    let lo = 127;
    let hi = 0;
    for (const v of tr) if (v > 0) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (hi <= lo) { lo = 55; hi = 67; }
    const span = Math.max(12, hi - lo + 4);
    for (let i = 0; i < n; i++) {
      const v = tr[i];
      if (v <= 0) continue;
      const x = LCD_W - (n - i);
      const y = 44 - Math.round(((v - lo + 2) / span) * 32);
      if (x >= 0) lcd.rect(x, Math.max(10, y), 1, 2);
    }
    lcd.bar(1, 48, 60, 5, h.level);
    lcd.text(h.note || '...', 125, 45, 'M', 'right');
    button(lcd, 'done', 44, 57, 40, () => h.stop(), true);
    lcd.text(`${Math.max(0, Math.ceil(h.remaining))}s`, 127, 62, 'S', 'right');
  } else if (h.state === 'thinking') {
    lcd.text('Working it out', 64, 28, 'M', 'center');
  } else if (h.state === 'result') {
    const r = h.result;
    lcd.text('Chords for your tune', 1, 12);
    lcd.text('tap to hear', 127, 12, 'S', 'right');
    const n = r.chords.length;
    const w = Math.floor(126 / Math.min(n, 4));
    r.chords.forEach((c, i) => {
      const x = 1 + (i % 4) * w;
      const y = 21 + Math.floor(i / 4) * 17;
      const label = chordFor(app.key, c.degree, null).name;
      lcd.cell(x, y, w - 1, 15, label, h.playing === i, () => h.audition(i), lcd.textW(label, 'M') <= w - 6 ? 'M' : 'S');
    });
    button(lcd, 'loop it', 1, 57, 40, () => h.loop());
    button(lcd, 'old key', 43, 57, 40, () => h.useKey());
    button(lcd, 'again', 85, 57, 42, () => h.start());
  } else {
    lcd.lines(h.error || 'No tune heard', 64, 16, 120);
    button(lcd, 'try again', 34, 44, 60, () => h.start());
  }
}

function earPage(lcd, app) {
  const e = app.ear;
  if (!e) return;
  if (e.state === 'idle') {
    lcd.text('Play along', 64, 12, 'M', 'center');
    lcd.text('finds the key of music in the room', 64, 27, 'S', 'center');
    button(lcd, 'listen', 39, 44, 50, () => e.start());
  } else if (e.state === 'listening' || e.state === 'result') {
    // twelve bars, one per pitch class
    let max = 1e-9;
    for (let i = 0; i < 12; i++) max = Math.max(max, e.chroma[i]);
    for (let i = 0; i < 12; i++) {
      const hgt = Math.round((e.chroma[i] / max) * 20);
      const x = 3 + i * 10;
      lcd.rect(x, 32 - hgt, 7, Math.max(1, hgt));
      lcd.text(ROOT_NAMES[i], x + 4, 34, 'S', 'center');
    }
    if (e.state === 'listening') {
      lcd.text(e.guess ? e.guess + '?' : 'listening', 1, 46);
      lcd.bar(70, 46, 57, 5, e.progress);
      button(lcd, 'stop', 44, 57, 40, () => e.stop(), true);
    } else {
      const r = e.result;
      lcd.text(r.label, 1, 43, 'M');
      button(lcd, 'set key', 1, 57, 40, () => e.apply(0), r.applied === 0);
      button(lcd, r.altLabel, 43, 57, 52, () => e.apply(1), r.applied === 1);
      button(lcd, 'again', 97, 57, 30, () => e.start());
    }
  } else {
    lcd.lines(e.error || 'Could not hear enough', 64, 16, 120);
    button(lcd, 'try again', 34, 44, 60, () => e.start());
  }
}

function airPage(lcd, app) {
  const a = app.air;
  if (!a) return;
  if (a.state === 'off') {
    lcd.text('Air control', 64, 12, 'M', 'center');
    lcd.text('a hand over the front camera', 64, 26, 'S', 'center');
    lcd.text('opens and closes the tone', 64, 34, 'S', 'center');
    lcd.text('best with the phone lying still', 64, 42, 'S', 'center');
    button(lcd, 'turn on', 39, 54, 50, () => a.start());
  } else if (a.state === 'starting') {
    lcd.text('Starting camera', 64, 28, 'M', 'center');
  } else if (a.state === 'on') {
    // what the camera sees, as a coarse picture, and where the hand is
    lcd.frame(1, 10, 62, 45);
    if (a.view) {
      const { cols, rows, cells } = a.view;
      const cw = 60 / cols;
      const ch = 43 / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (cells[r * cols + c]) lcd.rect(2 + Math.floor(c * cw), 11 + Math.floor(r * ch), Math.ceil(cw), Math.ceil(ch));
        }
      }
    }
    lcd.text(a.present ? 'hand' : 'no hand', 68, 12);
    lcd.text('open', 68, 27);
    lcd.bar(68, 34, 59, 7, a.present ? a.value : 0);
    lcd.text('higher = brighter', 68, 46);
    button(lcd, 'turn off', 1, 57, 50, () => a.stop(), true);
    button(lcd, 'reset', 53, 57, 36, () => a.calibrate());
  } else {
    lcd.lines(a.error || 'Camera not available', 64, 16, 120);
    button(lcd, 'try again', 34, 44, 60, () => a.start());
  }
}

function recPage(lcd, app) {
  const r = app.rec;
  if (!r) return;
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  if (r.state === 'idle') {
    lcd.text('Record a clip', 64, 11, 'M', 'center');
    lcd.text('an upright video of what you play', 64, 25, 'S', 'center');
    lcd.text('camera', 1, 39);
    lcd.cell(40, 35, 42, 13, 'off', !app.state.recCamera, () => r.setCamera(false));
    lcd.cell(84, 35, 43, 13, 'my face', app.state.recCamera, () => r.setCamera(true));
    button(lcd, 'start', 39, 54, 50, () => r.start());
  } else if (r.state === 'starting') {
    lcd.text('Getting ready', 64, 28, 'M', 'center');
  } else if (r.state === 'recording') {
    if (Math.floor(r.elapsed * 2) % 2 === 0) lcd.block(4, 15, 9, 9);
    lcd.text(mmss(r.elapsed), 18, 12, 'L');
    lcd.text('recording - play something', 64, 38, 'S', 'center');
    button(lcd, 'stop', 39, 52, 50, () => r.stop(), true);
  } else if (r.state === 'done') {
    lcd.text('Clip ready', 1, 11, 'M');
    lcd.text(mmss(r.elapsed), 127, 14, 'S', 'right');
    lcd.lines(r.note || '', 64, 27, 124);
    button(lcd, 'watch', 1, 40, 40, () => r.preview());
    button(lcd, 'save', 43, 40, 40, () => r.save(), r.saved);
    button(lcd, 'share', 85, 40, 42, () => r.share());
    button(lcd, 'throw away', 1, 57, 62, () => r.discard());
    button(lcd, 'new clip', 65, 57, 62, () => r.reset());
  } else {
    lcd.lines(r.error || 'Recording is not available', 64, 16, 120);
    button(lcd, 'ok', 44, 44, 40, () => r.reset());
  }
}

const PAGES = {
  key: keyPage,
  sound: soundPage,
  play: playPage,
  drums: drumPage,
  tempo: tempoPage,
  loop: loopPage,
  hum: humPage,
  ear: earPage,
  air: airPage,
  rec: recPage,
};

// While a menu is open the status line shows the chord being played instead of the sound name.
export function drawLcd(lcd, app, ui) {
  lcd.begin();
  status(lcd, app);
  const page = PAGES[app.menu];
  if (page) {
    if (app.context.active) lcd.text(app.context.chord.name, 64, 1, 'S', 'center');
    page(lcd, app, ui);
  } else home(lcd, app);
  lcd.end();
}

export { stickLegend, chordFor, cap };
