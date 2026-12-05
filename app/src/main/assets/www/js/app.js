// app.js — the instrument itself: state, the seven chords, the stick, melody keys,
// transport, drums and looper. Knows nothing about drawing.
import { Engine, PRESETS, KITS } from './audio.js';
import { Transport, DrumSeq, BEATS } from './seq.js';
import { Out } from './out.js';
import { ChordPlayer, Looper, PLAY_AS, RATES } from './performer.js';
import { makeKey, chordFor, melodyNotes, SCALES } from './theory.js';

const STORE_KEY = 'chorday.v1';

const DEFAULTS = {
  keyRoot: 0,
  scaleId: 'major',
  octave: 0,
  preset: 0,
  tone: 0.85,
  space: 0.55,
  playAs: 'chord',
  rate: 1,
  hold: false,
  bpm: 100,
  swing: 0,
  kit: 0,
  beat: 0,
  drumRows: null,
  drumsOn: true,
  loopBars: 4,
  loopQuant: true,
  loopClick: false,
  haptics: true,
  lefty: false,
  body: 'sky',
  lang: null,
  midiOn: false,
  localSound: true,
  sendDrums: true,
  airTarget: 'filter',
  recCamera: false,
};

function loadState() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
  } catch (e) {
    saved = {};
  }
  const s = { ...DEFAULTS, ...saved };
  if (!SCALES.some((x) => x.id === s.scaleId)) s.scaleId = 'major';
  if (!PLAY_AS.some((x) => x.id === s.playAs)) s.playAs = 'chord';
  s.preset = Math.max(0, Math.min(PRESETS.length - 1, s.preset | 0));
  s.kit = Math.max(0, Math.min(KITS.length - 1, s.kit | 0));
  s.rate = Math.max(0, Math.min(RATES.length - 1, s.rate | 0));
  s.bpm = Math.max(40, Math.min(240, +s.bpm || 100));
  return s;
}

export class App {
  constructor() {
    this.state = loadState();
    this.engine = new Engine();
    this.out = new Out(this.engine);
    this.transport = new Transport(this.engine);
    this.drums = new DrumSeq(this.out);
    this.looper = new Looper(this);
    this.live = new ChordPlayer(this, 'live');

    this.key = makeKey(this.state.keyRoot, this.state.scaleId);
    this.stickDir = null;
    this.held = [];
    this.latched = null;
    this.sounding = new Map();
    this.context = { chord: chordFor(this.key, 0, null), spec: { degree: 0, dir: null }, active: false };
    this.melody = melodyNotes(this.key, this.context.chord, 8, this.state.octave);
    this.leads = new Map();
    this.gid = 1;
    this.taps = [];
    this.menu = null; // which page the display shows
    this.played = false; // a chord has been played since the app opened
    this.listeners = new Set();
    this.native = window.ChordayNative || null;
    this.saveTimer = 0;
    this.started = false;

    const s = this.state;
    this.engine.presetIndex = s.preset;
    this.engine.kitIndex = s.kit;
    this.engine.tone = s.tone;
    this.engine.space = s.space;
    this.engine.localSound = s.localSound;
    this.engine.bpm = s.bpm;
    this.transport.bpm = s.bpm;
    this.transport.swing = s.swing;
    this.out.sendDrums = s.sendDrums;
    this.drums.enabled = s.drumsOn;
    this.drums.beatIndex = s.beat;
    if (Array.isArray(s.drumRows) && s.drumRows.length === 5) this.drums.rows = s.drumRows.map((r) => r.slice(0, 16));
    else this.drums.rows = BEATS[s.beat % BEATS.length].rows.map((r) => r.slice());
    this.drums.onChange = () => {
      this.state.drumRows = this.drums.rows;
      this.state.beat = this.drums.beatIndex;
      this.touch();
    };
    this.looper.bars = s.loopBars;
    this.looper.lengthBeats = s.loopBars * 4;
    this.looper.quant = s.loopQuant;
    this.looper.click = s.loopClick;
    this.looper.onChange = () => this.notify();
    this.out.onActivity = () => this.notify();

    this.transport.stepListeners.push((step, t) => this.drums.onStep(step, t));
    this.transport.stepListeners.push((step, t) => {
      if (step % 4 === 0 && this.looper.click && (this.looper.recording || this.looper.armed)) this.engine.click(t, step % 16 === 0);
    });
    this.transport.windowListeners.push((b0, b1) => this.looper.onWindow(b0, b1));
  }

  // ---- plumbing -------------------------------------------------------------

  on(fn) {
    this.listeners.add(fn);
  }

  notify() {
    for (const fn of this.listeners) fn();
  }

  touch() {
    this.notify();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(this.state));
      } catch (e) { /* storage unavailable: settings just don't persist */ }
    }, 400);
  }

  // Audio can only start from a touch. Call at the top of every gesture handler.
  wake() {
    if (!this.started) {
      this.started = true;
      this.engine.init();
      this.timer = setInterval(() => this.tick(), 25);
    }
    if (this.engine.ctx.state !== 'running') this.engine.resume();
  }

  tick() {
    this.transport.tick();
    this.looper.tick();
    this.live.tick();
    this.looper.tickPlayers();
    if ((this.pruneCount = (this.pruneCount || 0) + 1) % 80 === 0) this.out.prune(this.engine.now());
  }

  now() {
    return this.engine.now();
  }

  haptic(kind) {
    if (!this.state.haptics) return;
    if (this.native && this.native.haptic) this.native.haptic(kind || 'key');
    else if (navigator.vibrate) navigator.vibrate(kind === 'tick' ? 4 : 9);
  }

  // ---- chords -----------------------------------------------------------------

  spec(degree) {
    return { degree, dir: this.stickDir };
  }

  chordDown(degree, pid) {
    this.wake();
    const t = this.now();
    this.haptic('key');
    if (this.state.hold && this.latched === degree && !this.held.length && this.live.active) {
      // tapping the chord that HOLD is keeping alive lets it go
      this.live.up(t);
      this.latched = null;
      this.looper.capture({ type: 'cu', g: 'c', t });
      this.held.push({ degree, pid, silent: true });
      return;
    }
    this.held.push({ degree, pid });
    this.latched = null;
    this.played = true;
    const spec = this.spec(degree);
    this.live.down(spec, t);
    this.looper.capture({ type: 'cd', g: 'c', t, degree, dir: spec.dir, vel: 0.85 });
  }

  // The finger slid onto another chord key: glide there.
  chordMove(degree, pid) {
    const e = this.held.find((h) => h.pid === pid);
    if (!e || e.degree === degree || e.silent) return;
    e.degree = degree;
    if (this.held[this.held.length - 1] !== e || !this.live.active) return;
    const t = this.now();
    const spec = this.spec(degree);
    this.haptic('tick');
    this.live.change(spec, t, 0.18);
    this.looper.capture({ type: 'cc', g: 'c', t, degree, dir: spec.dir, glide: 0.18 });
  }

  chordUp(pid) {
    const i = this.held.findIndex((h) => h.pid === pid);
    if (i < 0) return;
    const wasTop = i === this.held.length - 1;
    const [e] = this.held.splice(i, 1);
    if (e.silent) return;
    const t = this.now();
    const below = this.held.filter((h) => !h.silent);
    if (below.length) {
      if (wasTop && this.live.active) {
        const spec = this.spec(below[below.length - 1].degree);
        this.live.change(spec, t, 0.09);
        this.looper.capture({ type: 'cc', g: 'c', t, degree: spec.degree, dir: spec.dir, glide: 0.09 });
      }
      return;
    }
    if (this.state.hold && this.live.active) {
      this.latched = e.degree;
      this.notify();
      return;
    }
    this.live.up(t);
    this.looper.capture({ type: 'cu', g: 'c', t });
  }

  setStick(dir) {
    if (dir === this.stickDir) return;
    this.stickDir = dir;
    if (this.live.active) {
      const t = this.now();
      const spec = this.spec(this.live.spec.degree);
      this.haptic('tick');
      this.live.change(spec, t, 0.045);
      this.looper.capture({ type: 'cc', g: 'c', t, degree: spec.degree, dir, glide: 0.045 });
    }
    this.notify();
  }

  // Players report what is sounding so keys can light up and melody keys can follow.
  chordContext(chord, spec, id, t) {
    const apply = () => {
      this.sounding.delete(id);
      this.sounding.set(id, { chord, spec });
      this.updateContext();
    };
    const delay = (t - this.now()) * 1000;
    if (delay > 8) setTimeout(apply, delay);
    else apply();
  }

  chordReleased(id, t) {
    const apply = () => {
      this.sounding.delete(id);
      this.updateContext();
    };
    const delay = (t - this.now()) * 1000;
    if (delay > 8) setTimeout(apply, delay);
    else apply();
  }

  updateContext() {
    let c = this.sounding.get('live');
    if (!c) for (const v of this.sounding.values()) c = v;
    if (c) this.context = { chord: c.chord, spec: c.spec, active: true };
    else this.context = { ...this.context, active: false };
    this.refreshMelody();
    this.notify();
  }

  refreshMelody() {
    this.melody = melodyNotes(this.key, this.context.chord, 8, this.state.octave);
  }

  // Which chord keys are lit: Map(degree -> 'live' | 'loop')
  litKeys() {
    const lit = new Map();
    for (const [id, v] of this.sounding) {
      if (id === 'live') lit.set(v.spec.degree, 'live');
      else if (!lit.has(v.spec.degree)) lit.set(v.spec.degree, 'loop');
    }
    return lit;
  }

  // ---- melody keys ------------------------------------------------------------

  leadDown(i, pid) {
    this.wake();
    const n = this.melody[i];
    if (!n) return;
    const t = this.now();
    this.haptic('key');
    const g = 'l' + this.gid++;
    const h = this.out.noteOn('lead', n.midi, 0.85, t);
    this.leads.set(pid, { h, i, g });
    this.looper.capture({ type: 'ld', g, t, midi: n.midi, root: this.key.rootPc, vel: 0.85 });
    this.notify();
  }

  leadMove(i, pid) {
    const L = this.leads.get(pid);
    const n = this.melody[i];
    if (!L || L.i === i || !n) return;
    const t = this.now();
    L.i = i;
    this.haptic('tick');
    this.out.glide(L.h, n.midi, t, 0.07);
    this.looper.capture({ type: 'ls', g: L.g, t, midi: n.midi, root: this.key.rootPc });
    this.notify();
  }

  leadUp(pid) {
    const L = this.leads.get(pid);
    if (!L) return;
    const t = this.now();
    this.leads.delete(pid);
    this.out.noteOff(L.h, t);
    this.looper.capture({ type: 'lu', g: L.g, t });
    this.notify();
  }

  litMelody() {
    const s = new Set();
    for (const L of this.leads.values()) s.add(L.i);
    return s;
  }

  // ---- settings on the display ------------------------------------------------

  rekey() {
    this.key = makeKey(this.state.keyRoot, this.state.scaleId);
    const spec = this.context.spec;
    this.context = { ...this.context, chord: chordFor(this.key, spec.degree, null) };
    if (this.live.active) this.live.change(this.live.spec, this.now(), 0.06);
    else this.refreshMelody();
    this.touch();
  }

  setKeyRoot(pc) {
    this.state.keyRoot = ((pc % 12) + 12) % 12;
    this.rekey();
  }

  setScale(id) {
    this.state.scaleId = id;
    this.rekey();
  }

  stepScale(d) {
    const i = SCALES.findIndex((s) => s.id === this.state.scaleId);
    this.setScale(SCALES[(i + d + SCALES.length) % SCALES.length].id);
  }

  setOctave(o) {
    this.state.octave = Math.max(-1, Math.min(1, o));
    if (this.live.active) this.live.change(this.live.spec, this.now(), 0.06);
    this.refreshMelody();
    this.touch();
  }

  setPreset(i) {
    this.wake();
    this.state.preset = ((i % PRESETS.length) + PRESETS.length) % PRESETS.length;
    this.engine.setPreset(this.state.preset);
    if (this.live.active) this.live.down(this.live.spec, this.now(), this.live.vel);
    this.touch();
  }

  setTone(x) {
    this.state.tone = Math.max(0, Math.min(1, x));
    this.engine.setTone(this.state.tone);
    this.touch();
  }

  setSpace(x) {
    this.state.space = Math.max(0, Math.min(1, x));
    this.engine.setSpace(this.state.space);
    this.touch();
  }

  setPlayAs(id) {
    this.state.playAs = id;
    if (this.live.active) this.live.down(this.live.spec, this.now(), this.live.vel);
    this.touch();
  }

  setRate(i) {
    this.state.rate = Math.max(0, Math.min(RATES.length - 1, i));
    if (this.live.active && this.live.stepping) this.live.down(this.live.spec, this.now(), this.live.vel);
    this.touch();
  }

  toggleHold() {
    this.state.hold = !this.state.hold;
    if (!this.state.hold && this.latched != null && !this.held.length) {
      const t = this.now();
      this.live.up(t);
      this.looper.capture({ type: 'cu', g: 'c', t });
    }
    this.latched = null;
    this.touch();
  }

  // ---- tempo, drums, loop -----------------------------------------------------

  setBpm(bpm, fromClock) {
    bpm = Math.max(40, Math.min(240, bpm));
    this.state.bpm = fromClock ? Math.round(bpm * 10) / 10 : Math.round(bpm);
    this.transport.setBpm(bpm);
    if (fromClock) this.notify();
    else this.touch();
  }

  tapTempo() {
    this.wake();
    const t = performance.now();
    this.taps = this.taps.filter((x) => t - x < 2200);
    this.taps.push(t);
    if (this.taps.length >= 2) {
      const n = this.taps.length - 1;
      const avg = (this.taps[n] - this.taps[0]) / n;
      this.setBpm(60000 / avg);
    }
    this.haptic('tick');
  }

  setSwing(x) {
    this.state.swing = Math.max(0, Math.min(1, x));
    this.transport.swing = this.state.swing;
    this.touch();
  }

  setKit(i) {
    this.state.kit = ((i % KITS.length) + KITS.length) % KITS.length;
    this.engine.kitIndex = this.state.kit;
    this.touch();
  }

  loadBeat(i) {
    const b = this.drums.loadBeat(i);
    this.setSwing(b.swing);
  }

  toggleDrums() {
    this.state.drumsOn = !this.state.drumsOn;
    this.drums.enabled = this.state.drumsOn;
    this.touch();
  }

  startTransport(when) {
    this.wake();
    this.looper.onStart();
    this.transport.start(when);
    this.notify();
  }

  stopTransport() {
    this.transport.stop();
    this.drums.step = -1;
    this.looper.onStop();
    this.notify();
  }

  toggleTransport() {
    this.wake();
    this.haptic('key');
    if (this.transport.running) this.stopTransport();
    else this.startTransport();
  }

  loopPress() {
    this.wake();
    this.haptic('key');
    this.looper.press();
  }

  setLoopBars(b) {
    this.state.loopBars = b;
    this.looper.setBars(b);
    this.touch();
  }

  toggleLoopQuant() {
    this.state.loopQuant = this.looper.quant = !this.looper.quant;
    this.touch();
  }

  toggleLoopClick() {
    this.state.loopClick = this.looper.click = !this.looper.click;
    this.touch();
  }

  // Everything quiet, right now.
  panic() {
    this.held = [];
    this.latched = null;
    if (this.live.active) this.live.up(this.now());
    for (const pid of Array.from(this.leads.keys())) this.leadUp(pid);
    this.engine.allNotesOff();
    this.notify();
  }

  // App went to the background.
  pause() {
    if (!this.started) return;
    this.panic();
    if (this.transport.running) this.stopTransport();
    this.engine.suspend();
  }

  resume() {
    if (this.started) this.engine.resume();
  }
}
