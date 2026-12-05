// seq.js — the clock everything shares, and the 16-step drum machine.
import { DRUM_TRACKS } from './audio.js';

// Beats are quarter notes. Beat 0 is where the transport was last started.
export class Transport {
  constructor(engine) {
    this.engine = engine;
    this.bpm = 100;
    this.swing = 0; // 0..1
    this.running = false;
    this.t0 = 0;
    this.b0 = 0;
    this.nextStep = 0;
    this.windowBeat = 0;
    this.lookahead = 0.14;
    this.stepListeners = [];
    this.windowListeners = [];
    this.stateListeners = [];
    this.external = false; // following a MIDI clock
  }

  beatAt(t) {
    return this.b0 + ((t - this.t0) * this.bpm) / 60;
  }

  timeAt(b) {
    return this.t0 + ((b - this.b0) * 60) / this.bpm;
  }

  get beat() {
    return this.running ? this.beatAt(this.engine.now()) : 0;
  }

  setBpm(bpm) {
    bpm = Math.max(40, Math.min(240, bpm));
    if (this.running) {
      const now = this.engine.now();
      this.b0 = this.beatAt(now);
      this.t0 = now;
    }
    this.bpm = bpm;
    this.engine.setTempo(bpm);
  }

  // Nudge the phase (used when following an external clock).
  shiftBeats(delta) {
    this.b0 += delta;
  }

  start(when) {
    const now = this.engine.now();
    this.t0 = Math.max(when ?? now + 0.05, now);
    this.b0 = 0;
    this.nextStep = 0;
    this.windowBeat = 0;
    this.running = true;
    for (const l of this.stateListeners) l(true);
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    for (const l of this.stateListeners) l(false);
  }

  stepTime(step) {
    let t = this.timeAt(step / 4);
    if (step % 2 === 1) t += this.swing * 0.6 * (15 / this.bpm);
    return t;
  }

  tick() {
    if (!this.running) return;
    const horizon = this.engine.now() + this.lookahead;
    let guard = 0;
    while (this.stepTime(this.nextStep) < horizon && guard++ < 64) {
      const t = this.stepTime(this.nextStep);
      for (const l of this.stepListeners) l(this.nextStep, t);
      this.nextStep++;
    }
    const end = this.beatAt(horizon);
    if (end > this.windowBeat) {
      for (const l of this.windowListeners) l(this.windowBeat, end);
      this.windowBeat = end;
    }
  }
}

const row = (s) => Array.from(s.padEnd(16, '.')).map((c) => (c === 'x' ? 1 : 0));
const beat = (name, swing, k, s, c, h, o) => ({ name, swing, rows: [row(k), row(s), row(c), row(h), row(o)] });

export const BEATS = [
  beat('Backbeat', 0, 'x.......x.x.....', '....x.......x...', '', 'x.x.x.x.x.x.x.x.', ''),
  beat('Floor', 0, 'x...x...x...x...', '', '....x.......x...', 'x...x...x...x...', '..x...x...x...x.'),
  beat('Boom bap', 0.45, 'x......x..x.....', '....x.......x...', '', 'x.x.x.x.x.x.x.x.', ''),
  beat('Half time', 0, 'x.........x.....', '........x.......', '', 'x.x.x.x.x.x.x.x.', '..............x.'),
  beat('Bossa', 0, 'x..xx..xx..xx..x', '', 'x..x..x...x..x..', 'x.x.x.x.x.x.x.x.', ''),
  beat('Trap', 0, 'x......x..x.....', '', '........x.......', 'x.x.x.x.x.x.xxxx', '......x.........'),
  beat('Ballad', 0, 'x.........x.....', '....x.......x...', '', 'x...x...x...x...', ''),
  beat('Empty', 0, '', '', '', '', ''),
];

export class DrumSeq {
  constructor(out) {
    this.out = out;
    this.rows = BEATS[0].rows.map((r) => r.slice());
    this.beatIndex = 0;
    this.enabled = true;
    this.step = -1; // last step played, for the display
    this.onChange = null;
  }

  loadBeat(i) {
    this.beatIndex = ((i % BEATS.length) + BEATS.length) % BEATS.length;
    this.rows = BEATS[this.beatIndex].rows.map((r) => r.slice());
    if (this.onChange) this.onChange();
    return BEATS[this.beatIndex];
  }

  toggle(track, step) {
    this.rows[track][step] = this.rows[track][step] ? 0 : 1;
    if (this.onChange) this.onChange();
    return this.rows[track][step];
  }

  clearTrack(track) {
    this.rows[track].fill(0);
    if (this.onChange) this.onChange();
  }

  onStep(step, time) {
    const s = step % 16;
    this.step = s;
    if (!this.enabled) return;
    for (let tr = 0; tr < DRUM_TRACKS.length; tr++) {
      if (!this.rows[tr][s]) continue;
      let vel = s % 4 === 0 ? 1 : 0.82;
      if (tr === 3) vel = s % 4 === 0 ? 0.9 : s % 2 === 0 ? 0.7 : 0.5;
      this.out.drum(DRUM_TRACKS[tr], time, vel);
    }
  }
}
