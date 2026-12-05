// ui.js — draws the instrument on one canvas and turns touches into playing.
import { Lcd, LCD_W, LCD_H, drawLcd } from './lcd.js';
import { stickLegend, chordFor, STICK_MODS } from './theory.js';

// One colour per chord of the key: tint fills a pressed key, deep is for small type on white.
export const HUES = [
  { tint: '#FF8A7A', deep: '#D8463A' },
  { tint: '#B5E061', deep: '#5C9612' },
  { tint: '#63D7A0', deep: '#1B9762' },
  { tint: '#55CEE3', deep: '#0D87A0' },
  { tint: '#82ABFF', deep: '#2E61D8' },
  { tint: '#B897FF', deep: '#7144D6' },
  { tint: '#FF93C9', deep: '#CF3A8A' },
];

export const THEMES = {
  sky: {
    name: 'Sky', body: '#C9DCF0', bodyTop: '#D8E6F6', well: '#B0C8E2', wellEdge: '#9DB9D8', pill: '#B6CDE7', pillText: '#17223B',
    ink: '#17223B', inkSoft: '#56678A', key: '#FCFDFF', keyShade: '#E4ECF6', keyText: '#17223B', keySub: 'deep',
    shadow: 'rgba(23,34,59,0.30)', bezel: '#17223B', lcd: '#C9D6C3', lcdInk: '#1C2A24', rec: '#E5484D',
  },
  cobalt: {
    name: 'Cobalt', body: '#2B45C9', bodyTop: '#3854DB', well: '#2136A6', wellEdge: '#1A2C8F', pill: '#2136A6', pillText: '#EAF0FF',
    ink: '#F4F7FF', inkSoft: '#B5C3F7', key: '#FBFCFF', keyShade: '#DFE6FB', keyText: '#17223B', keySub: 'deep',
    shadow: 'rgba(6,12,60,0.50)', bezel: '#0E1850', lcd: '#C9D6C3', lcdInk: '#1C2A24', rec: '#FF5A5F',
  },
  night: {
    name: 'Night', body: '#161A26', bodyTop: '#1D2231', well: '#0E111A', wellEdge: '#090B12', pill: '#262D40', pillText: '#DCE4F5',
    ink: '#E8EDF8', inkSoft: '#8591AC', key: '#2D354B', keyShade: '#242B3E', keyText: '#F2F5FB', keySub: 'tint',
    shadow: 'rgba(0,0,0,0.55)', bezel: '#07090E', lcd: '#B7C6B2', lcdInk: '#16201A', rec: '#FF5A5F',
  },
};

const FUNCS = [
  { id: 'key', label: 'key' },
  { id: 'sound', label: 'sound' },
  { id: 'play', label: 'play as' },
  { id: 'drums', label: 'drums' },
  { id: 'loop', label: 'loop' },
  { id: 'tempo', label: 'tempo' },
];
const TOPS = [
  { id: 'hum', label: 'hum' },
  { id: 'ear', label: 'ear' },
  { id: 'air', label: 'air' },
  { id: 'rec', label: 'rec' },
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FONT = 'Brico, "Bricolage Grotesque", system-ui, sans-serif';

function rr(c, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function disc(c, x, y, r) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
}

export class UI {
  constructor(app, canvas) {
    this.app = app;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.staticCanvas = document.createElement('canvas');
    this.lcdOverlay = document.createElement('canvas');
    this.lcd = new Lcd();
    this.drumTrack = 0;
    this.pointers = new Map();
    this.stick = { x: 0, y: 0, pid: null };
    this.dirty = true;
    this.staticKey = '';
    this.flash = new Map();
    this.repeatTimer = 0;
    this.onSettings = null;
    this.lastNotes = 0;
    this.frame = this.frame.bind(this);

    app.on(() => { this.dirty = true; });
    const opts = { passive: false };
    canvas.addEventListener('pointerdown', (e) => this.onDown(e), opts);
    canvas.addEventListener('pointermove', (e) => this.onMove(e), opts);
    canvas.addEventListener('pointerup', (e) => this.onUp(e), opts);
    canvas.addEventListener('pointercancel', (e) => this.onUp(e), opts);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame(this.frame);
  }

  get theme() {
    return THEMES[this.app.state.body] || THEMES.sky;
  }

  // ---- geometry -----------------------------------------------------------------

  resize() {
    const real = Math.min(window.devicePixelRatio || 1, 3);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (!w || !h) return;
    // On a tablet the instrument is drawn larger rather than left small in the middle.
    this.zoom = w > 540 ? Math.max(1, Math.min(w / 430, h / 880, 2)) : 1;
    this.dpr = real * this.zoom;
    this.w = w / this.zoom;
    this.h = h / this.zoom;
    for (const cv of [this.canvas, this.staticCanvas]) {
      cv.width = Math.round(w * real);
      cv.height = Math.round(h * real);
    }
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.layout();
    this.staticKey = '';
    this.dirty = true;
  }

  layout() {
    const { w: W, h: H, dpr } = this;
    const colW = Math.min(W, 500);
    const ox = (W - colW) / 2;
    const m = clamp(colW * 0.036, 10, 18);
    const innerW = colW - 2 * m;
    const tight = H < 720;
    const L = {};
    let y = tight ? 6 : 12;
    const topH = tight ? 30 : 36;
    L.top = { x: ox + m, y, w: innerW, h: topH };
    y += topH + (tight ? 5 : 9);

    const pad = tight ? 6 : 9;
    const funcH = tight ? 30 : 38;
    const melMin = tight ? 44 : 56;
    let g1 = tight ? 7 : 11;
    let g2 = tight ? 8 : 13;
    let g3 = tight ? 10 : 16;
    let bottom = tight ? 8 : 14;

    // Lower block: a honeycomb of nine cells — the seven chord keys, the stick
    // and the transport buttons. Its size comes from the width; the display
    // gives up dots if the screen is too short for both.
    const hexH = (dd) => dd + 1.732 * dd * 1.085;
    const dW = clamp(innerW / 3.7125, 50, 116);
    let d = dW;
    let rest = 0;
    let px = Math.floor(((innerW - 2 * pad) * dpr) / LCD_W);
    for (; px > 3; px--) {
      const dispH = (LCD_H * px) / dpr + 2 * pad;
      rest = H - (y + dispH + g1 + funcH + g2 + g3 + bottom);
      if (rest >= melMin + hexH(dW)) { d = dW; break; }
      const dFit = (rest - melMin) / 2.88;
      if (dFit >= dW * 0.84) { d = dFit; break; }
    }
    const lcdW = (LCD_W * px) / dpr;
    const lcdH = (LCD_H * px) / dpr;
    const lcdX = Math.round((ox + (colW - lcdW) / 2) * dpr) / dpr;
    const lcdY = Math.round((y + pad) * dpr) / dpr;
    L.lcd = { x: lcdX, y: lcdY, w: lcdW, h: lcdH, px: px / dpr, pxDev: px };
    L.bezel = { x: lcdX - pad, y: lcdY - pad, w: lcdW + 2 * pad, h: lcdH + 2 * pad, r: pad + 6 };
    y = L.bezel.y + L.bezel.h + g1;

    // spare height: taller melody keys first, then air around the blocks
    const flowerH = hexH(d);
    let free = Math.max(0, rest - flowerH - melMin);
    const melH = melMin + Math.min(free * 0.5, tight ? 20 : 44);
    free = Math.max(0, rest - flowerH - melH);
    g2 += free * 0.14;
    g3 += free * 0.42;
    bottom += free * 0.44;

    // function pills
    const fg = 5;
    const fw = (innerW - fg * (FUNCS.length - 1)) / FUNCS.length;
    L.funcs = FUNCS.map((f, i) => ({ ...f, x: ox + m + i * (fw + fg), y, w: fw, h: funcH }));
    y += funcH + g2;

    // melody keys
    const mg = 5;
    const mw = (innerW - mg * 7) / 8;
    L.melody = [];
    for (let i = 0; i < 8; i++) L.melody.push({ i, x: ox + m + i * (mw + mg), y, w: mw, h: melH });
    L.melodyRow = { x: ox + m, y, w: innerW, h: melH };
    y += melH + g3;

    const g = d * 0.085;
    const pitch = d + g;
    const rowH = 0.866 * pitch;
    const blockW = 3.5 * d + 2.5 * g;
    const left = ox + m + (innerW - blockW) / 2;
    const lefty = this.app.state.lefty;
    const mx = (x) => (lefty ? 2 * ox + colW - x : x);
    const cxI = left + d / 2 + pitch;
    const cy = y + d / 2 + rowH;
    const spots = [
      [0, 0], [-0.5, -1], [0.5, -1], [1, 0], [0.5, 1], [-0.5, 1], [-1, 0],
    ];
    L.keys = spots.map(([ix, iy], degree) => ({ degree, x: mx(cxI + ix * pitch), y: cy + iy * rowH, r: d / 2 }));
    const ax = mx(cxI + 1.5 * pitch);
    const ay = cy - rowH;
    const br = d * 0.215;
    L.buttons = [
      { id: 'transport', x: ax - br - 3.5, y: ay - d * 0.15, r: br },
      { id: 'looprec', x: ax + br + 3.5, y: ay - d * 0.15, r: br },
    ];
    const hw = d * 0.86;
    L.hold = { id: 'hold', label: 'hold', x: ax - hw / 2, y: ay + d * 0.16, w: hw, h: d * 0.27 };
    const R = d / 2;
    L.stick = { x: mx(cxI + 1.5 * pitch), y: cy + rowH, R, travel: R * 0.5, knob: R * 0.5 };

    // top strip: wordmark left, pills right
    const ph = topH - 4;
    const gear = { id: 'settings', x: ox + m + innerW - ph, y: L.top.y + 2, w: ph, h: ph };
    const pw = clamp((innerW - 128 - ph - 6 * 4) / 4, 34, 50);
    L.tops = TOPS.map((t, i) => ({ ...t, x: gear.x - (4 - i) * (pw + 5), y: L.top.y + 2, w: pw, h: ph }));
    L.gear = gear;
    L.m = m;
    L.ox = ox;
    L.d = d;
    this.L = L;
    this.buildLcdOverlay();
    // tell Android where keys meet the screen edges, so a slide across them is
    // not taken for the system's "back" swipe
    const n = this.app.native;
    if (n && n.setEdgeZone) {
      const edgeKey = L.keys[6];
      const [a, b] = lefty ? [L.stick, edgeKey] : [edgeKey, L.stick];
      n.setEdgeZone(a.y - 100, a.y + 100, b.y - 100, b.y + 100);
    }
  }

  buildLcdOverlay() {
    const { pxDev } = this.L.lcd;
    const cv = this.lcdOverlay;
    cv.width = LCD_W * pxDev;
    cv.height = LCD_H * pxDev;
    const c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height);
    // gaps between the dots
    c.fillStyle = this.theme.lcd;
    c.globalAlpha = pxDev >= 6 ? 0.34 : 0.22;
    for (let i = 1; i < LCD_W; i++) c.fillRect(i * pxDev, 0, 1, cv.height);
    for (let j = 1; j < LCD_H; j++) c.fillRect(0, j * pxDev, cv.width, 1);
    c.globalAlpha = 1;
    // a little depth at the top edge of the glass
    const g = c.createLinearGradient(0, 0, 0, pxDev * 5);
    g.addColorStop(0, 'rgba(0,0,0,0.07)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, cv.width, pxDev * 5);
  }

  // ---- text ---------------------------------------------------------------------

  label(c, str, x, y, size, opts = {}) {
    const weight = opts.weight || 700;
    c.font = `${weight} ${size}px ${FONT}`;
    c.textAlign = opts.align || 'center';
    c.textBaseline = 'middle';
    if ('fontStretch' in c) c.fontStretch = 'normal';
    let w = c.measureText(str).width;
    if (opts.maxW && w > opts.maxW) {
      if ('fontStretch' in c) {
        c.fontStretch = 'condensed';
        w = c.measureText(str).width;
      }
      if (w > opts.maxW) {
        size *= opts.maxW / w;
        c.font = `${weight} ${size}px ${FONT}`;
      }
    }
    c.fillStyle = opts.color || this.theme.ink;
    c.fillText(str, x, y);
    if ('fontStretch' in c) c.fontStretch = 'normal';
  }

  // ---- static layer -------------------------------------------------------------

  buildStatic() {
    const c = this.staticCanvas.getContext('2d');
    const { dpr, w: W, h: H, L } = this;
    const t = this.theme;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, t.bodyTop);
    bg.addColorStop(0.5, t.body);
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    // wordmark: the seven-key flower and the name
    const fy = L.top.y + L.top.h / 2;
    const fr = L.top.h * 0.115;
    const fxm = L.top.x + fr * 3.2;
    c.fillStyle = HUES[0].tint;
    disc(c, fxm, fy, fr);
    c.fill();
    for (let k = 0; k < 6; k++) {
      const a = ((-120 + k * 60) * Math.PI) / 180;
      c.fillStyle = HUES[k + 1].tint;
      disc(c, fxm + Math.cos(a) * fr * 2.25, fy + Math.sin(a) * fr * 2.25, fr);
      c.fill();
    }
    this.label(c, 'chorday', fxm + fr * 4.6, fy + 0.5, L.top.h * 0.6, { weight: 800, align: 'left' });

    // display
    c.save();
    c.shadowColor = t.shadow;
    c.shadowBlur = 10;
    c.shadowOffsetY = 3;
    c.fillStyle = t.bezel;
    rr(c, L.bezel.x, L.bezel.y, L.bezel.w, L.bezel.h, L.bezel.r);
    c.fill();
    c.restore();
    c.fillStyle = t.lcd;
    c.fillRect(L.lcd.x, L.lcd.y, L.lcd.w, L.lcd.h);

    // melody keys
    for (const k of L.melody) this.cap(c, k.x, k.y, k.w, k.h, 10, false);

    // chord keys
    for (const k of L.keys) this.keyCap(c, k, null);

    // stick well
    const s = L.stick;
    c.fillStyle = t.well;
    disc(c, s.x, s.y, s.R);
    c.fill();
    const rg = c.createRadialGradient(s.x, s.y + s.R * 0.25, s.R * 0.55, s.x, s.y, s.R);
    rg.addColorStop(0, 'rgba(0,0,0,0)');
    rg.addColorStop(1, 'rgba(0,0,0,0.16)');
    c.fillStyle = rg;
    disc(c, s.x, s.y, s.R);
    c.fill();
    c.strokeStyle = t.wellEdge;
    c.lineWidth = 1;
    disc(c, s.x, s.y, s.R - 0.5);
    c.stroke();

    // round buttons
    for (const b of L.buttons) {
      c.save();
      c.shadowColor = t.shadow;
      c.shadowBlur = 6;
      c.shadowOffsetY = 2.5;
      c.fillStyle = t.key;
      disc(c, b.x, b.y, b.r);
      c.fill();
      c.restore();
    }
  }

  // a raised rounded key
  cap(c, x, y, w, h, r, pressed, fill) {
    const t = this.theme;
    c.save();
    if (!pressed) {
      c.shadowColor = t.shadow;
      c.shadowBlur = 5;
      c.shadowOffsetY = 2.5;
    }
    const oy = pressed ? 1.5 : 0;
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, fill || t.key);
    g.addColorStop(1, fill || t.keyShade);
    c.fillStyle = g;
    rr(c, x, y + oy, w, h, r);
    c.fill();
    c.restore();
  }

  // a chord key; `live` = { name, mode } when pressed or lit
  keyCap(c, k, live) {
    const t = this.theme;
    const hue = HUES[k.degree];
    const chord = chordFor(this.app.key, k.degree, null);
    const pressed = live && live.mode !== 'loop';
    const oy = pressed ? 1.5 : 0;
    c.save();
    if (!pressed) {
      c.shadowColor = t.shadow;
      c.shadowBlur = 7;
      c.shadowOffsetY = 3;
    }
    if (pressed) {
      c.fillStyle = hue.tint;
    } else {
      const g = c.createLinearGradient(0, k.y - k.r, 0, k.y + k.r);
      g.addColorStop(0, t.key);
      g.addColorStop(1, t.keyShade);
      c.fillStyle = g;
    }
    disc(c, k.x, k.y + oy, pressed ? k.r - 1 : k.r);
    c.fill();
    c.restore();
    if (live && live.mode === 'loop') {
      c.fillStyle = hue.tint;
      c.globalAlpha = 0.55;
      disc(c, k.x, k.y, k.r);
      c.fill();
      c.globalAlpha = 1;
    }
    const name = live ? live.name : chord.name;
    const d = k.r * 2;
    const dark = pressed || (live && live.mode === 'loop');
    this.label(c, name, k.x, k.y - d * 0.07 + oy, d * 0.31, { maxW: d * 0.8, color: dark ? '#17223B' : t.keyText });
    const numeral = live && live.numeral ? live.numeral : chord.numeral;
    this.label(c, numeral, k.x, k.y + d * 0.22 + oy, d * 0.165, {
      weight: 600,
      color: dark ? 'rgba(23,34,59,0.7)' : hue[t.keySub],
    });
  }

  // ---- frame --------------------------------------------------------------------

  frame() {
    requestAnimationFrame(this.frame);
    if (!this.L) return;
    if (!this.dirty && !this.animating()) return;
    this.dirty = false;
    this.draw();
  }

  animating() {
    const app = this.app;
    if (this.stick.pid == null && (Math.abs(this.stick.x) > 0.3 || Math.abs(this.stick.y) > 0.3)) return true;
    if (this.flash.size) return true;
    if (!app.started) return false;
    if (app.transport.running || app.looper.armed) return true;
    if (app.menu === 'hum' || app.menu === 'ear' || app.menu === 'air' || (app.rec && app.rec.state === 'recording')) return true;
    const now = app.now();
    const roll = app.out.roll;
    if (roll.length) {
      const last = roll[roll.length - 1];
      if (last.t1 == null || now - last.t1 < 5.5) return true;
      for (let i = roll.length - 1; i >= Math.max(0, roll.length - 12); i--) if (roll[i].t1 == null) return true;
    }
    return false;
  }

  draw() {
    const { ctx: c, dpr, L, app } = this;
    const t = this.theme;
    const key = `${app.key.label}|${app.state.body}|${app.state.lefty}|${this.w}x${this.h}`;
    if (key !== this.staticKey) {
      this.staticKey = key;
      this.lcd.setInk(t.lcdInk);
      this.buildLcdOverlay();
      this.buildStatic();
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.staticCanvas, 0, 0);

    // display
    drawLcd(this.lcd, app, this);
    c.imageSmoothingEnabled = false;
    const lx = Math.round(L.lcd.x * dpr);
    const ly = Math.round(L.lcd.y * dpr);
    c.drawImage(this.lcd.canvas, lx, ly, LCD_W * L.lcd.pxDev, LCD_H * L.lcd.pxDev);
    c.drawImage(this.lcdOverlay, lx, ly);
    c.imageSmoothingEnabled = true;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);

    const nowMs = performance.now();
    for (const [id, until] of this.flash) if (until < nowMs) this.flash.delete(id);

    // top strip
    for (const p of L.tops) {
      let on = app.menu === p.id;
      let label = p.label;
      let fill = null;
      if (p.id === 'air' && app.air && app.air.state === 'on') on = true;
      if (p.id === 'rec' && app.rec && app.rec.state === 'recording') {
        fill = t.rec;
        const s = Math.floor(app.rec.elapsed);
        label = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      }
      this.pill(c, p, label, on, fill, p.id === 'rec' && !fill ? t.rec : null);
    }
    this.gearIcon(c, L.gear);

    // function pills
    for (const f of L.funcs) this.pill(c, f, f.label, app.menu === f.id);
    this.pill(c, L.hold, 'hold', app.state.hold);

    // melody keys
    const lit = app.litMelody();
    const tint = HUES[app.context.chord.degree].tint;
    for (const k of L.melody) {
      const n = app.melody[k.i];
      const down = lit.has(k.i);
      if (down) {
        c.fillStyle = t.body;
        c.fillRect(k.x - 1, k.y - 1, k.w + 2, k.h + 6);
        this.cap(c, k.x, k.y, k.w, k.h, 10, true, tint);
      }
      if (!n) continue;
      const oy = down ? 1.5 : 0;
      this.label(c, n.name, k.x + k.w / 2, k.y + k.h * 0.44 + oy, Math.min(k.h * 0.34, k.w * 0.46), {
        maxW: k.w - 6,
        color: down ? '#17223B' : t.keyText,
      });
      if (n.chordTone) {
        c.fillStyle = down ? '#17223B' : HUES[app.context.chord.degree][t.keySub];
        disc(c, k.x + k.w / 2, k.y + k.h * 0.76 + oy, 2.4);
        c.fill();
      }
    }

    // chord keys that are sounding
    const litKeys = app.litKeys();
    if (app.latched != null && app.live.active) litKeys.set(app.live.spec.degree, 'live');
    for (const k of L.keys) {
      const mode = litKeys.get(k.degree);
      if (!mode) continue;
      let name = null;
      let numeral = null;
      for (const [id, v] of app.sounding) {
        if (v.spec.degree === k.degree && (mode === 'live') === (id === 'live')) {
          name = v.chord.name;
          numeral = v.chord.numeral;
        }
      }
      if (mode === 'live') {
        c.fillStyle = t.body;
        disc(c, k.x, k.y + 2, k.r + 7);
        c.fill();
      }
      this.keyCap(c, k, { name: name || chordFor(app.key, k.degree, null).name, numeral, mode });
    }

    this.drawStick(c);
    this.drawButtons(c);
  }

  pill(c, p, label, on, fill, dot) {
    const t = this.theme;
    const flashing = this.flash.has(p.id);
    c.fillStyle = fill || (on ? t.ink : t.pill);
    if (flashing && !on && !fill) c.fillStyle = t.inkSoft;
    rr(c, p.x, p.y, p.w, p.h, p.h / 2);
    c.fill();
    const color = fill ? '#FFFFFF' : on ? t.body : t.pillText;
    const size = clamp(p.h * 0.42, 11, 15);
    if (dot) {
      const tw = (c.font = `600 ${size}px ${FONT}`, c.measureText(label).width);
      const total = tw + 9;
      c.fillStyle = dot;
      disc(c, p.x + p.w / 2 - total / 2 + 3, p.y + p.h / 2, 3);
      c.fill();
      this.label(c, label, p.x + p.w / 2 - total / 2 + 9, p.y + p.h / 2 + 0.5, size, { weight: 600, color, align: 'left' });
    } else {
      this.label(c, label, p.x + p.w / 2, p.y + p.h / 2 + 0.5, size, { weight: 600, color, maxW: p.w - 8 });
    }
  }

  gearIcon(c, g) {
    const t = this.theme;
    c.fillStyle = this.flash.has('settings') ? t.inkSoft : t.pill;
    rr(c, g.x, g.y, g.w, g.h, g.h / 2);
    c.fill();
    // three sliders
    c.strokeStyle = t.pillText;
    c.fillStyle = t.pillText;
    c.lineWidth = 1.6;
    c.lineCap = 'round';
    const cx = g.x + g.w / 2;
    const cy = g.y + g.h / 2;
    const half = g.w * 0.24;
    [-1, 0, 1].forEach((row, i) => {
      const y = cy + row * g.h * 0.17;
      c.beginPath();
      c.moveTo(cx - half, y);
      c.lineTo(cx + half, y);
      c.stroke();
      disc(c, cx + [-0.35, 0.4, -0.05][i] * half * 1.4, y, 2.3);
      c.fill();
    });
  }

  drawStick(c) {
    const { L, app } = this;
    const t = this.theme;
    const s = L.stick;
    // ease the knob home when let go
    if (this.stick.pid == null) {
      this.stick.x *= 0.62;
      this.stick.y *= 0.62;
      if (Math.abs(this.stick.x) < 0.3) this.stick.x = 0;
      if (Math.abs(this.stick.y) < 0.3) this.stick.y = 0;
    }
    const degree = app.context.spec.degree;
    const size = clamp(s.R * 0.2, 9, 12.5);
    for (let dir = 0; dir < 8; dir++) {
      const a = (dir * 45 * Math.PI) / 180;
      const lx = s.x + Math.sin(a) * s.R * 0.8;
      const ly = s.y - Math.cos(a) * s.R * 0.8;
      const active = app.stickDir === dir;
      if (dir % 2 === 0) {
        const text = dir === 4 ? 'sus' : stickLegend(app.key, degree, dir).replace('maj7', 'M7').replace('maj9', 'M9').replace('m7b5', 'ø7').replace('dim7', '°7');
        this.label(c, text, lx, ly, active ? size + 1.5 : size, { weight: active ? 800 : 600, color: active ? t.ink : t.inkSoft });
      } else {
        c.fillStyle = active ? t.ink : t.inkSoft;
        disc(c, lx, ly, active ? 3 : 1.6);
        c.fill();
      }
    }
    const kx = s.x + this.stick.x;
    const ky = s.y + this.stick.y;
    c.save();
    c.shadowColor = t.shadow;
    c.shadowBlur = 9;
    c.shadowOffsetY = 4;
    const g = c.createLinearGradient(0, ky - s.knob, 0, ky + s.knob);
    g.addColorStop(0, t.key);
    g.addColorStop(1, t.keyShade);
    c.fillStyle = g;
    disc(c, kx, ky, s.knob);
    c.fill();
    c.restore();
    c.strokeStyle = t.keySub === 'tint' ? 'rgba(255,255,255,0.12)' : 'rgba(23,34,59,0.10)';
    c.lineWidth = 1.2;
    disc(c, kx, ky, s.knob * 0.55);
    c.stroke();
    if (app.stickDir != null && app.live.active) {
      c.fillStyle = HUES[app.live.spec.degree].tint;
      disc(c, kx, ky, s.knob * 0.22);
      c.fill();
    }
  }

  drawButtons(c) {
    const { L, app } = this;
    const t = this.theme;
    const [tb, lb] = L.buttons;
    const dark = t.keyText;
    // transport: play / stop
    c.fillStyle = dark;
    const u = tb.r * 0.36;
    if (app.transport.running) {
      rr(c, tb.x - u, tb.y - u, u * 2, u * 2, 2);
      c.fill();
    } else {
      c.beginPath();
      c.moveTo(tb.x - u * 0.75, tb.y - u * 1.1);
      c.lineTo(tb.x + u * 1.15, tb.y);
      c.lineTo(tb.x - u * 0.75, tb.y + u * 1.1);
      c.closePath();
      c.fill();
    }
    // loop: the red button
    const st = app.looper.state;
    const blink = Math.floor(performance.now() / 260) % 2 === 0;
    if (st === 'rec' || st === 'overdub') {
      c.fillStyle = t.rec;
      disc(c, lb.x, lb.y, lb.r - 1);
      c.fill();
      c.fillStyle = '#FFFFFF';
      disc(c, lb.x, lb.y, lb.r * 0.32);
      c.fill();
    } else if (st === 'armed') {
      c.strokeStyle = t.rec;
      c.lineWidth = 3;
      disc(c, lb.x, lb.y, lb.r - 3);
      if (blink) c.stroke();
      c.fillStyle = t.rec;
      disc(c, lb.x, lb.y, lb.r * 0.32);
      c.fill();
    } else {
      c.fillStyle = t.rec;
      disc(c, lb.x, lb.y, lb.r * 0.32);
      if (st === 'empty') {
        c.strokeStyle = t.rec;
        c.lineWidth = 2.2;
        disc(c, lb.x, lb.y, lb.r * 0.3);
        c.stroke();
      } else c.fill();
    }
    const p = app.looper.progress();
    if (p >= 0 && st !== 'empty') {
      c.strokeStyle = st === 'rec' || st === 'overdub' ? '#FFFFFF' : t.rec;
      c.lineWidth = 2.5;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(lb.x, lb.y, lb.r - 4.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.01, p));
      c.stroke();
    }
  }

  // ---- touch --------------------------------------------------------------------

  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / this.zoom, y: (e.clientY - r.top) / this.zoom };
  }

  chordAt(p, slack = 1) {
    let best = null;
    let bd = Infinity;
    for (const k of this.L.keys) {
      const dist = Math.hypot(p.x - k.x, p.y - k.y);
      if (dist < k.r * slack && dist < bd) {
        bd = dist;
        best = k;
      }
    }
    return best;
  }

  melodyAt(p, loose) {
    const r = this.L.melodyRow;
    if (!loose && (p.y < r.y - 4 || p.y > r.y + r.h + 6 || p.x < r.x - 6 || p.x > r.x + r.w + 6)) return -1;
    return clamp(Math.floor(((p.x - r.x) / r.w) * 8), 0, 7);
  }

  lcdPoint(p) {
    const l = this.L.lcd;
    return { x: Math.floor((p.x - l.x) / l.px), y: Math.floor((p.y - l.y) / l.px) };
  }

  repeat(fn) {
    fn();
    clearTimeout(this.repeatTimer);
    let n = 0;
    const again = () => {
      fn();
      this.dirty = true;
      this.repeatTimer = setTimeout(again, ++n > 8 ? 45 : 110);
    };
    this.repeatTimer = setTimeout(again, 420);
  }

  setMenu(id) {
    const app = this.app;
    const next = app.menu === id ? null : id;
    if (app.menu === 'hum' && app.hum) app.hum.cancel();
    if (app.menu === 'ear' && app.ear) app.ear.cancel();
    app.menu = next;
    this.dirty = true;
  }

  onDown(e) {
    e.preventDefault();
    const app = this.app;
    const { L } = this;
    app.wake();
    const p = this.pos(e);
    const pid = e.pointerId;
    this.dirty = true;

    const b = L.bezel;
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      const q = this.lcdPoint(p);
      const hit = this.lcd.hitAt(q.x, q.y);
      if (hit) {
        this.pointers.set(pid, { kind: 'lcd', hit });
        app.haptic('tick');
        if (hit.down) hit.down((q.x - hit.x) / hit.w, (q.y - hit.y) / hit.h);
      }
      return;
    }
    const k = this.chordAt(p);
    if (k) {
      this.pointers.set(pid, { kind: 'chord' });
      app.chordDown(k.degree, pid);
      return;
    }
    const mi = this.melodyAt(p, false);
    if (mi >= 0) {
      this.pointers.set(pid, { kind: 'lead' });
      app.leadDown(mi, pid);
      return;
    }
    const s = L.stick;
    if (Math.hypot(p.x - s.x, p.y - s.y) < s.R * 1.15 && this.stick.pid == null) {
      this.pointers.set(pid, { kind: 'stick' });
      this.stick.pid = pid;
      this.moveStick(p);
      return;
    }
    for (const btn of L.buttons) {
      if (Math.hypot(p.x - btn.x, p.y - btn.y) < btn.r + 6) {
        if (btn.id === 'transport') app.toggleTransport();
        else app.loopPress();
        return;
      }
    }
    const inRect = (r, pad = 4) => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;
    if (inRect(L.hold)) {
      app.haptic('tick');
      app.toggleHold();
      return;
    }
    for (const f of [...L.funcs, ...L.tops]) {
      if (inRect(f, 3)) {
        app.haptic('tick');
        this.flash.set(f.id, performance.now() + 120);
        // the rec pill is the stop button while a clip is being filmed
        if (f.id === 'rec' && app.rec && app.rec.state === 'recording') app.rec.stop();
        else this.setMenu(f.id);
        return;
      }
    }
    if (inRect(L.gear, 5)) {
      app.haptic('tick');
      this.flash.set('settings', performance.now() + 160);
      if (this.onSettings) this.onSettings();
    }
  }

  moveStick(p) {
    const s = this.L.stick;
    const dx = p.x - s.x;
    const dy = p.y - s.y;
    const len = Math.hypot(dx, dy);
    const k = len > s.travel ? s.travel / len : 1;
    this.stick.x = dx * k;
    this.stick.y = dy * k;
    let dir = null;
    if (len > s.travel * 0.45) {
      let ang = (Math.atan2(dx, -dy) * 180) / Math.PI;
      if (ang < 0) ang += 360;
      const cur = this.app.stickDir;
      if (cur != null) {
        let diff = Math.abs(ang - cur * 45);
        if (diff > 180) diff = 360 - diff;
        if (diff < 31) dir = cur;
      }
      if (dir == null) dir = Math.round(ang / 45) % 8;
    }
    this.app.setStick(dir);
  }

  onMove(e) {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    e.preventDefault();
    const p = this.pos(e);
    if (ptr.kind === 'chord') {
      const k = this.chordAt(p, 1.04);
      if (k) this.app.chordMove(k.degree, e.pointerId);
    } else if (ptr.kind === 'lead') {
      this.app.leadMove(this.melodyAt(p, true), e.pointerId);
    } else if (ptr.kind === 'stick') {
      this.moveStick(p);
      this.dirty = true;
    } else if (ptr.kind === 'lcd' && ptr.hit.drag) {
      const q = this.lcdPoint(p);
      ptr.hit.drag((q.x - ptr.hit.x) / ptr.hit.w, (q.y - ptr.hit.y) / ptr.hit.h);
      this.dirty = true;
    }
  }

  onUp(e) {
    const ptr = this.pointers.get(e.pointerId);
    if (!ptr) return;
    e.preventDefault();
    this.pointers.delete(e.pointerId);
    this.dirty = true;
    if (ptr.kind === 'chord') this.app.chordUp(e.pointerId);
    else if (ptr.kind === 'lead') this.app.leadUp(e.pointerId);
    else if (ptr.kind === 'stick') {
      this.stick.pid = null;
      this.app.setStick(null);
    } else if (ptr.kind === 'lcd') clearTimeout(this.repeatTimer);
  }
}

export { STICK_MODS };
