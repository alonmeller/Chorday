// performer.js — turns "this chord, now" into notes (block, strum, arpeggios…),
// and the looper that records and replays those gestures.
import { chordFor, voice, STICK_MODS, mod12 } from './theory.js';

export const PLAY_AS = [
  { id: 'chord', name: 'Chord' },
  { id: 'strum', name: 'Strum' },
  { id: 'arpUp', name: 'Arp up' },
  { id: 'arpDown', name: 'Arp down' },
  { id: 'upDown', name: 'Up-down' },
  { id: 'broken', name: 'Broken' },
  { id: 'pulse', name: 'Pulse' },
  { id: 'oompah', name: 'Bass+chord' },
];

export const RATES = [
  { name: '1/4', beats: 1 },
  { name: '1/8', beats: 0.5 },
  { name: '1/8T', beats: 1 / 3 },
  { name: '1/16', beats: 0.25 },
];

// One chord at a time. `spec` = { degree: 0..6, dir: stick direction 0..7 or null }.
export class ChordPlayer {
  constructor(app, id) {
    this.app = app;
    this.id = id;
    this.active = false;
    this.spec = null;
    this.chord = null;
    this.v = null;
    this.vel = 0.85;
    this.bass = null;
    this.upper = [];
    this.stepping = false;
    this.synced = false;
    this.n = 0;
    this.nextBeat = 0;
    this.nextTime = 0;
    this.mode = 'chord';
  }

  resolve(spec) {
    const mod = spec.dir == null ? null : STICK_MODS[spec.dir];
    const chord = chordFor(this.app.key, spec.degree, mod);
    return { chord, v: voice(chord, 62 + 12 * this.app.state.octave) };
  }

  rateBeats() {
    return RATES[this.app.state.rate].beats;
  }

  down(spec, when, vel = 0.85) {
    const out = this.app.out;
    const t = Math.max(when ?? 0, this.app.engine.now());
    if (this.active) this.silence(t);
    const { chord, v } = this.resolve(spec);
    this.active = true;
    this.spec = spec;
    this.chord = chord;
    this.v = v;
    this.vel = vel;
    this.mode = this.app.state.playAs;
    if (this.mode === 'chord' || this.mode === 'strum') {
      const strum = this.mode === 'strum';
      this.stepping = false;
      this.bass = out.noteOn('bass', v.bass, vel, t);
      this.upper = v.upper.map((m, i) => out.noteOn('chord', m, strum ? vel * (1 - i * 0.05) : vel, t + (strum ? i * 0.032 : 0)));
    } else {
      this.stepping = true;
      this.n = 0;
      if (this.mode !== 'pulse' && this.mode !== 'oompah') this.bass = out.noteOn('bass', v.bass, vel * 0.9, t);
      this.playStep(t);
      const tr = this.app.transport;
      const rate = this.rateBeats();
      if (tr.running) {
        const b = tr.beatAt(t);
        let g = Math.ceil(b / rate - 1e-6) * rate;
        if (g - b < rate * 0.35) g += rate; // too close to the note just played
        this.nextBeat = g;
        this.synced = true;
      } else {
        this.nextTime = t + (rate * 60) / tr.bpm;
        this.synced = false;
      }
    }
    this.app.chordContext(chord, spec, this.id, t);
  }

  // Move to another chord without restarting: sounding notes slide to the new ones.
  change(spec, when, glide = 0.05) {
    if (!this.active) return;
    const out = this.app.out;
    const t = Math.max(when ?? 0, this.app.engine.now());
    const { chord, v } = this.resolve(spec);
    this.spec = spec;
    this.chord = chord;
    this.v = v;
    if (this.bass) out.glide(this.bass, v.bass, t, glide);
    if (!this.stepping) {
      const held = this.upper.filter((h) => !h.off).sort((a, b) => a.midi - b.midi);
      const target = v.upper;
      const n = Math.min(held.length, target.length);
      for (let i = 0; i < n; i++) out.glide(held[i], target[i], t, glide);
      for (let i = n; i < held.length; i++) out.noteOff(held[i], t);
      const next = held.slice(0, n);
      for (let i = n; i < target.length; i++) next.push(out.noteOn('chord', target[i], this.vel * 0.85, t));
      this.upper = next;
    }
    this.app.chordContext(chord, spec, this.id, t);
  }

  up(when) {
    if (!this.active) return;
    const t = Math.max(when ?? 0, this.app.engine.now());
    this.silence(t);
    this.active = false;
    this.app.chordReleased(this.id, t);
  }

  silence(t) {
    const out = this.app.out;
    out.noteOff(this.bass, t);
    for (const h of this.upper) out.noteOff(h, t);
    this.bass = null;
    this.upper = [];
    this.stepping = false;
  }

  tick() {
    if (!this.active || !this.stepping) return;
    const tr = this.app.transport;
    const now = this.app.engine.now();
    const horizon = now + 0.12;
    const rate = this.rateBeats();
    for (let guard = 0; guard < 16; guard++) {
      let t;
      if (this.synced) {
        if (!tr.running) {
          this.synced = false;
          this.nextTime = now + (rate * 60) / tr.bpm;
        } else t = tr.timeAt(this.nextBeat);
      }
      if (!this.synced) t = this.nextTime;
      if (t >= horizon) break;
      this.playStep(Math.max(t, now));
      if (this.synced) this.nextBeat += rate;
      else this.nextTime = t + (rate * 60) / tr.bpm;
    }
  }

  playStep(t) {
    const out = this.app.out;
    const v = this.v;
    const up = v.upper;
    const n = this.n++;
    const vel = this.vel;
    const stepDur = (this.rateBeats() * 60) / this.app.transport.bpm;
    const hit = (kind, midi, velocity, gate) => {
      const h = out.noteOn(kind, midi, velocity, t);
      out.noteOff(h, t + gate);
    };
    switch (this.mode) {
      case 'arpUp':
      case 'arpDown':
      case 'upDown': {
        const arp = up.length >= 4 ? up : [...up, up[0] + 12];
        let seq = arp;
        if (this.mode === 'arpDown') seq = arp.slice().reverse();
        else if (this.mode === 'upDown') seq = [...arp, ...arp.slice(1, -1).reverse()];
        const i = n % seq.length;
        hit('chord', seq[i], vel * (i === 0 ? 1 : 0.8), stepDur * 0.92);
        break;
      }
      case 'broken': {
        const L = up.length;
        const i = [0, L - 1, 1, L - 1][n % 4];
        hit('chord', up[i], vel * (n % 4 === 0 ? 1 : 0.78), stepDur * 0.95);
        break;
      }
      case 'pulse': {
        const perBeat = Math.max(1, Math.round(1 / this.rateBeats()));
        const onBeat = n % perBeat === 0;
        if (onBeat) hit('bass', v.bass, vel, stepDur * perBeat * 0.9);
        for (const m of up) hit('chord', m, vel * (onBeat ? 1 : 0.7), stepDur * 0.5);
        break;
      }
      case 'oompah': {
        if (n % 2 === 0) {
          let b = v.bass;
          if (n % 4 === 2) {
            b = v.bass + this.chord.intervals[2] - 12;
            if (b < 31) b += 12;
          }
          hit('bass', b, vel, stepDur * 0.9);
        } else {
          for (const m of up) hit('chord', m, vel * 0.8, stepDur * 0.55);
        }
        break;
      }
      default:
    }
  }
}

// The looper records what you do (chord down / change / up, melody notes) against
// the transport's beats, and plays it back through players of its own.
export class Looper {
  constructor(app) {
    this.app = app;
    this.layers = [];
    this.bars = 4;
    this.lengthBeats = 16;
    this.startBeat = 0;
    this.recording = false;
    this.firstPass = false;
    this.armed = false;
    this.waitFirst = false;
    this.armBeat = 0;
    this.closeAt = null;
    this.rec = null;
    this.quant = true;
    this.click = false;
    this.deltas = new Map();
    this.open = new Map();
    this.nextLayerId = 1;
    this.onChange = null;
  }

  get state() {
    if (this.recording) return this.firstPass ? 'rec' : 'overdub';
    if (this.armed) return 'armed';
    if (!this.layers.length) return 'empty';
    return this.app.transport.running ? 'play' : 'stopped';
  }

  // 0..1 position inside the loop, or -1
  progress() {
    const tr = this.app.transport;
    if (!tr.running || (!this.layers.length && !this.recording)) return -1;
    const pos = tr.beat - this.startBeat;
    if (pos < 0) return -1;
    return (pos % this.lengthBeats) / this.lengthBeats;
  }

  changed() {
    if (this.onChange) this.onChange();
  }

  setBars(bars) {
    this.bars = bars;
    if (!this.layers.length) this.lengthBeats = bars * 4;
    this.changed();
  }

  // The loop button.
  press() {
    const tr = this.app.transport;
    const now = this.app.engine.now();
    if (this.recording) {
      if (this.firstPass) {
        // end the loop on a bar line: the one just passed, or the next one
        const pos = tr.beatAt(now) - this.startBeat;
        const into = pos % 4;
        const bars = into < 0.6 && pos >= 4 ? Math.floor(pos / 4) : Math.ceil(pos / 4);
        const len = Math.max(1, bars) * 4;
        if (len < this.lengthBeats) {
          // drop what was played past the new end, and close anything held across it
          const kept = [];
          const held = new Map();
          for (const e of this.rec.events) {
            if (e.b >= len || e.cyc > 0) continue;
            kept.push(e);
            if (e.type === 'cd' || e.type === 'ld') held.set(e.g, e.type[0]);
            if (e.type === 'cu' || e.type === 'lu') held.delete(e.g);
          }
          for (const [g, kind] of held) {
            kept.push({ type: kind === 'c' ? 'cu' : 'lu', g, b: len - 0.02, cyc: 0 });
          }
          this.open.clear();
          this.rec.events = kept;
          this.lengthBeats = len;
          this.closeAt = this.startBeat + len;
          const w = tr.windowBeat;
          if (w > this.closeAt) this.playRange(this.closeAt, w);
        }
      } else this.finishLayer(now);
    } else if (this.armed) {
      this.armed = false;
      this.waitFirst = false;
    } else if (this.layers.length) {
      if (!tr.running) this.app.startTransport();
      this.beginLayer(false);
    } else {
      this.lengthBeats = this.bars * 4;
      this.armed = true;
      if (tr.running) {
        this.waitFirst = false;
        this.armBeat = Math.ceil((tr.beatAt(now) + 0.1) / 4) * 4;
      } else this.waitFirst = true;
    }
    this.changed();
  }

  beginLayer(first) {
    this.rec = { id: this.nextLayerId++, events: [], chord: null, leads: new Map() };
    this.layers.push(this.rec);
    this.recording = true;
    this.firstPass = first;
    this.armed = false;
    this.waitFirst = false;
    this.closeAt = first ? this.startBeat + this.lengthBeats : null;
    this.deltas.clear();
    this.open.clear();
    this.changed();
  }

  finishLayer(now) {
    if (!this.recording) return;
    const tr = this.app.transport;
    const L = this.lengthBeats;
    const pos = Math.max(0, tr.beatAt(now) - this.startBeat);
    const cyc = Math.floor(pos / L);
    for (const [g, kind] of this.open) {
      this.rec.events.push({ type: kind === 'c' ? 'cu' : 'lu', g, b: pos - cyc * L, cyc });
    }
    this.open.clear();
    if (!this.rec.events.length) this.layers.pop();
    this.recording = false;
    this.firstPass = false;
    this.closeAt = null;
    this.rec = null;
    this.changed();
  }

  // Called by the instrument for every live gesture.
  // ev: { type: 'cd'|'cc'|'cu'|'ld'|'ls'|'lu', g, t, ... }
  capture(ev) {
    const tr = this.app.transport;
    const isDown = ev.type === 'cd' || ev.type === 'ld';
    if (this.armed) {
      if (!isDown) return;
      if (this.waitFirst) {
        this.app.startTransport(ev.t);
        this.startBeat = 0;
        this.beginLayer(true);
      } else if (this.armBeat - tr.beatAt(ev.t) < 0.35) {
        this.startBeat = this.armBeat;
        this.beginLayer(true);
      } else return;
    }
    if (!this.recording) return;
    const L = this.lengthBeats;
    const pos = Math.max(0, tr.beatAt(ev.t) - this.startBeat);
    let cyc = Math.floor(pos / L);
    let b = pos - cyc * L;
    let d = 0;
    if (isDown) {
      if (this.quant) d = Math.round(b * 4) / 4 - b;
      this.deltas.set(ev.g, d);
      this.open.set(ev.g, ev.type[0]);
    } else {
      if (!this.open.has(ev.g)) return; // its start was not recorded
      d = this.deltas.get(ev.g) || 0;
      if (ev.type === 'cu' || ev.type === 'lu') this.open.delete(ev.g);
    }
    b += d;
    if (b >= L) { b -= L; cyc++; }
    if (b < 0) { b += L; cyc--; }
    const e = { ...ev, b, cyc };
    delete e.t;
    this.rec.events.push(e);
  }

  tick() {
    const tr = this.app.transport;
    if (!tr.running) return;
    const now = this.app.engine.now();
    if (this.armed && !this.waitFirst && tr.beatAt(now) >= this.armBeat) {
      this.startBeat = this.armBeat;
      this.beginLayer(true);
    }
    if (this.recording && this.closeAt != null && tr.beatAt(now) >= this.closeAt) this.finishLayer(now);
  }

  onWindow(b0, b1) {
    if (!this.layers.length) return;
    this.playRange(b0, b1);
  }

  playRange(b0, b1) {
    const tr = this.app.transport;
    const L = this.lengthBeats;
    const r0 = b0 - this.startBeat;
    const r1 = b1 - this.startBeat;
    if (r1 <= 0) return;
    const c0 = Math.floor(Math.max(0, r0) / L);
    for (const layer of this.layers) {
      for (const e of layer.events) {
        for (let c = c0; c <= c0 + 1; c++) {
          const abs = c * L + e.b;
          if (abs < r0 || abs >= r1 || c === e.cyc) continue;
          this.dispatch(layer, e, tr.timeAt(this.startBeat + abs));
        }
      }
    }
  }

  dispatch(layer, e, t) {
    const out = this.app.out;
    if (!layer.chord) layer.chord = new ChordPlayer(this.app, 'loop' + layer.id);
    const shift = (root) => mod12(this.app.key.rootPc - root + 6) - 6;
    switch (e.type) {
      case 'cd': layer.chord.down({ degree: e.degree, dir: e.dir }, t, e.vel); break;
      case 'cc': layer.chord.change({ degree: e.degree, dir: e.dir }, t, e.glide); break;
      case 'cu': layer.chord.up(t); break;
      case 'ld': {
        const old = layer.leads.get(e.g);
        if (old) out.noteOff(old, t);
        layer.leads.set(e.g, out.noteOn('lead', e.midi + shift(e.root), e.vel, t));
        break;
      }
      case 'ls': out.glide(layer.leads.get(e.g), e.midi + shift(e.root), t, 0.06); break;
      case 'lu': out.noteOff(layer.leads.get(e.g), t); layer.leads.delete(e.g); break;
      default:
    }
  }

  tickPlayers() {
    for (const layer of this.layers) if (layer.chord) layer.chord.tick();
  }

  silence(layer) {
    const now = this.app.engine.now();
    if (layer.chord) layer.chord.up(now);
    for (const h of layer.leads.values()) this.app.out.noteOff(h, now);
    layer.leads.clear();
  }

  // Transport stopped: let go of everything; the loop itself is kept.
  onStop() {
    if (this.recording) this.finishLayer(this.app.engine.now());
    this.armed = false;
    this.waitFirst = false;
    for (const layer of this.layers) this.silence(layer);
    this.changed();
  }

  onStart() {
    this.startBeat = 0;
    for (const layer of this.layers) for (const e of layer.events) e.cyc = -1;
  }

  undo() {
    if (this.recording) this.finishLayer(this.app.engine.now());
    const layer = this.layers.pop();
    if (layer) this.silence(layer);
    this.changed();
  }

  clear() {
    if (this.recording) this.finishLayer(this.app.engine.now());
    this.armed = false;
    this.waitFirst = false;
    for (const layer of this.layers) this.silence(layer);
    this.layers = [];
    this.lengthBeats = this.bars * 4;
    this.changed();
  }

  // Replace the loop with a chord progression, one chord per bar.
  loadProgression(degrees) {
    this.clear();
    const layer = { id: this.nextLayerId++, events: [], chord: null, leads: new Map() };
    degrees.forEach((degree, i) => {
      layer.events.push({ type: 'cd', g: 'c', degree, dir: null, vel: 0.85, b: i * 4, cyc: -1 });
    });
    this.lengthBeats = degrees.length * 4;
    layer.events.push({ type: 'cu', g: 'c', b: this.lengthBeats - 0.1, cyc: -1 });
    this.layers.push(layer);
    this.changed();
  }
}
