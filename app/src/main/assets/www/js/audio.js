// audio.js — the sound engine: patch-driven voices, shared effects and a small drum synth.
// Everything is built from Web Audio nodes; no samples.
import { midiToFreq } from './theory.js';

const ORGAN = [0, 1, 0.62, 0.38, 0.22, 0, 0.14, 0, 0.08];
const REED = [0, 1, 0.1, 0.55, 0.08, 0.3, 0.05, 0.16, 0.03, 0.08];

// A patch: oscillators (optionally FM-modulated, optionally with their own decay),
// a low-pass filter with an envelope, an amplitude envelope and a vibrato.
export const PRESETS = [
  {
    name: 'Keys',
    chord: {
      osc: [
        { wave: 'sine', gain: 0.8, fm: { ratio: 1, index: 1.5, decay: 0.45, sustain: 0.18 } },
        { wave: 'sine', gain: 0.3, detune: 5, fm: { ratio: 14, index: 0.5, decay: 0.06, sustain: 0 } },
      ],
      amp: { a: 0.004, d: 1.7, s: 0.22, r: 0.32 },
      gain: 0.3,
    },
    lead: {
      osc: [
        { wave: 'sine', gain: 0.8, fm: { ratio: 1, index: 2.2, decay: 0.3, sustain: 0.3 } },
        { wave: 'sine', gain: 0.25, fm: { ratio: 14, index: 0.6, decay: 0.05, sustain: 0 } },
      ],
      amp: { a: 0.004, d: 1.2, s: 0.3, r: 0.28 },
      gain: 0.34,
    },
    bass: { osc: [{ wave: 'sine', gain: 0.8 }, { wave: 'triangle', gain: 0.3 }], amp: { a: 0.006, d: 1.4, s: 0.4, r: 0.3 }, gain: 0.42 },
    trem: { rate: 5.1, depth: 0.14 },
    sends: { chorus: 0.3, delay: 0.0, reverb: 0.22 },
  },
  {
    name: 'Pad',
    chord: {
      osc: [
        { wave: 'sawtooth', gain: 0.4, detune: -9 },
        { wave: 'sawtooth', gain: 0.4, detune: 9 },
        { wave: 'triangle', gain: 0.3, ratio: 0.5 },
      ],
      filter: { cutoff: 700, track: 0.4, q: 0.9, env: 1500, a: 0.5, d: 1.6 },
      amp: { a: 0.32, d: 1.0, s: 0.85, r: 1.3 },
      gain: 0.2,
    },
    lead: {
      osc: [{ wave: 'sine', gain: 0.9 }, { wave: 'triangle', gain: 0.25 }],
      vib: { rate: 5.4, depth: 16, delay: 0.22 },
      amp: { a: 0.02, d: 0.4, s: 0.85, r: 0.3 },
      gain: 0.25,
    },
    bass: { osc: [{ wave: 'sine', gain: 1 }, { wave: 'triangle', gain: 0.22, ratio: 2 }], amp: { a: 0.12, d: 1, s: 0.9, r: 0.9 }, gain: 0.4 },
    sends: { chorus: 0.55, delay: 0.1, reverb: 0.5 },
  },
  {
    name: 'Organ',
    chord: {
      osc: [{ wave: ORGAN, gain: 0.9 }],
      vib: { rate: 6.4, depth: 7, delay: 0 },
      amp: { a: 0.008, d: 0.1, s: 0.95, r: 0.07 },
      gain: 0.2,
    },
    lead: {
      osc: [{ wave: ORGAN, gain: 0.8 }, { wave: 'sine', gain: 0.3, ratio: 2 }],
      vib: { rate: 6.4, depth: 9, delay: 0 },
      amp: { a: 0.006, d: 0.1, s: 0.95, r: 0.06 },
      gain: 0.26,
    },
    bass: { osc: [{ wave: 'sine', gain: 0.9 }, { wave: 'sine', gain: 0.35, ratio: 2 }], amp: { a: 0.01, d: 0.2, s: 0.95, r: 0.08 }, gain: 0.4 },
    trem: { rate: 6.4, depth: 0.1 },
    sends: { chorus: 0.35, delay: 0.0, reverb: 0.2 },
  },
  {
    name: 'Pluck',
    chord: {
      osc: [{ wave: 'sawtooth', gain: 0.5 }, { wave: 'square', gain: 0.25, detune: 7 }],
      filter: { cutoff: 380, track: 0.6, q: 2.2, env: 4200, a: 0.002, d: 0.16 },
      amp: { a: 0.002, d: 0.5, s: 0.0, r: 0.22 },
      gain: 0.3,
    },
    lead: {
      osc: [{ wave: 'sawtooth', gain: 0.55 }, { wave: 'square', gain: 0.2, ratio: 2 }],
      filter: { cutoff: 600, track: 0.7, q: 2, env: 5000, a: 0.002, d: 0.2 },
      amp: { a: 0.002, d: 0.6, s: 0.08, r: 0.2 },
      gain: 0.3,
    },
    bass: {
      osc: [{ wave: 'sawtooth', gain: 0.7 }],
      filter: { cutoff: 160, track: 0.3, q: 1.2, env: 900, a: 0.002, d: 0.2 },
      amp: { a: 0.003, d: 0.7, s: 0.2, r: 0.2 },
      gain: 0.42,
    },
    sends: { chorus: 0.15, delay: 0.32, reverb: 0.25 },
  },
  {
    name: 'Strings',
    chord: {
      osc: [
        { wave: 'sawtooth', gain: 0.33, detune: -13 },
        { wave: 'sawtooth', gain: 0.33 },
        { wave: 'sawtooth', gain: 0.33, detune: 12 },
      ],
      filter: { cutoff: 1500, track: 0.5, q: 0.6, env: 900, a: 0.25, d: 1.0 },
      vib: { rate: 5.3, depth: 6, delay: 0.4 },
      amp: { a: 0.16, d: 0.6, s: 0.9, r: 0.6 },
      gain: 0.2,
    },
    lead: {
      osc: [{ wave: 'sawtooth', gain: 0.6 }, { wave: 'sawtooth', gain: 0.3, detune: 8 }],
      filter: { cutoff: 1400, track: 0.6, q: 0.8, env: 1200, a: 0.06, d: 0.5 },
      vib: { rate: 5.6, depth: 18, delay: 0.25 },
      amp: { a: 0.05, d: 0.4, s: 0.85, r: 0.25 },
      gain: 0.26,
    },
    bass: {
      osc: [{ wave: 'sawtooth', gain: 0.6 }, { wave: 'sine', gain: 0.5 }],
      filter: { cutoff: 240, track: 0.2, q: 0.7, env: 200, a: 0.1, d: 0.5 },
      amp: { a: 0.09, d: 0.6, s: 0.9, r: 0.5 },
      gain: 0.36,
    },
    sends: { chorus: 0.6, delay: 0.0, reverb: 0.42 },
  },
  {
    name: 'Glass',
    chord: {
      osc: [
        { wave: 'sine', gain: 0.8, fm: { ratio: 3.5, index: 1.3, decay: 0.3, sustain: 0.04 } },
        { wave: 'sine', gain: 0.18, ratio: 2, decay: 0.5 },
      ],
      amp: { a: 0.003, d: 2.4, s: 0.0, r: 1.1 },
      gain: 0.28,
    },
    lead: {
      osc: [
        { wave: 'sine', gain: 0.8, fm: { ratio: 3.5, index: 1.6, decay: 0.25, sustain: 0.05 } },
        { wave: 'sine', gain: 0.2, ratio: 3, decay: 0.3 },
      ],
      amp: { a: 0.003, d: 1.8, s: 0.0, r: 0.9 },
      gain: 0.32,
    },
    bass: { osc: [{ wave: 'sine', gain: 1 }, { wave: 'triangle', gain: 0.22, ratio: 2 }], amp: { a: 0.005, d: 1.8, s: 0.2, r: 0.6 }, gain: 0.4 },
    sends: { chorus: 0.2, delay: 0.26, reverb: 0.55 },
  },
  {
    name: 'Felt',
    chord: {
      osc: [{ wave: 'triangle', gain: 0.8 }, { wave: 'sine', gain: 0.2, ratio: 2, decay: 0.35 }],
      filter: { cutoff: 520, track: 0.7, q: 0.5, env: 2200, a: 0.003, d: 0.22 },
      amp: { a: 0.006, d: 1.9, s: 0.1, r: 0.42 },
      gain: 0.42,
    },
    lead: {
      osc: [{ wave: 'triangle', gain: 0.8 }, { wave: 'sine', gain: 0.25, ratio: 2, decay: 0.3 }],
      filter: { cutoff: 700, track: 0.8, q: 0.5, env: 2600, a: 0.003, d: 0.25 },
      amp: { a: 0.005, d: 1.5, s: 0.12, r: 0.36 },
      gain: 0.46,
    },
    bass: { osc: [{ wave: 'triangle', gain: 0.9 }], filter: { cutoff: 220, track: 0.3, q: 0.5, env: 500, a: 0.003, d: 0.3 }, amp: { a: 0.006, d: 1.6, s: 0.2, r: 0.4 }, gain: 0.5 },
    sends: { chorus: 0.0, delay: 0.0, reverb: 0.34 },
  },
  {
    name: 'Tape',
    chord: {
      osc: [{ wave: REED, gain: 0.6 }, { wave: 'triangle', gain: 0.35, detune: -6 }],
      filter: { cutoff: 900, track: 0.5, q: 0.8, env: 700, a: 0.01, d: 0.5 },
      vib: { rate: 0.8, depth: 11, delay: 0 },
      amp: { a: 0.012, d: 1.3, s: 0.6, r: 0.5 },
      gain: 0.3,
    },
    lead: {
      osc: [{ wave: 'square', gain: 0.4 }, { wave: 'triangle', gain: 0.4 }],
      filter: { cutoff: 1100, track: 0.6, q: 1.2, env: 900, a: 0.01, d: 0.3 },
      vib: { rate: 5.0, depth: 14, delay: 0.2 },
      amp: { a: 0.01, d: 0.4, s: 0.8, r: 0.22 },
      gain: 0.26,
    },
    bass: { osc: [{ wave: 'triangle', gain: 0.9 }, { wave: 'sine', gain: 0.4 }], amp: { a: 0.01, d: 1.2, s: 0.6, r: 0.4 }, gain: 0.42 },
    sends: { chorus: 0.4, delay: 0.14, reverb: 0.3 },
  },
];

export const KITS = [
  { name: 'Box', kickF0: 150, kickF1: 43, kickSweep: 0.11, kickDecay: 0.42, click: 0.15, snareF: 178, snareTone: 0.5, snareDecay: 0.19, snareHp: 1100, hatHp: 7800, hatDecay: 0.035, openDecay: 0.3, clapF: 1050 },
  { name: 'Punch', kickF0: 230, kickF1: 54, kickSweep: 0.045, kickDecay: 0.24, click: 0.5, snareF: 205, snareTone: 0.35, snareDecay: 0.15, snareHp: 1700, hatHp: 9000, hatDecay: 0.028, openDecay: 0.22, clapF: 1300 },
  { name: 'Toy', kickF0: 420, kickF1: 90, kickSweep: 0.03, kickDecay: 0.11, click: 0.0, snareF: 320, snareTone: 0.6, snareDecay: 0.07, snareHp: 2400, hatHp: 6000, hatDecay: 0.018, openDecay: 0.1, clapF: 1900 },
];

export const DRUM_TRACKS = ['kick', 'snare', 'clap', 'hat', 'open'];

const MAX_VOICES = 36;

class Voice {
  constructor(engine, patch, midi, vel, when, bus) {
    const ctx = engine.ctx;
    this.engine = engine;
    this.patch = patch;
    this.midi = midi;
    this.startedAt = when;
    this.released = false;
    this.dead = false;
    this.oscs = [];
    this.mods = [];
    this.nodes = [];
    const f = midiToFreq(midi, engine.a4);

    const amp = ctx.createGain();
    amp.gain.value = 0;
    this.amp = amp;
    let dest = amp;

    if (patch.filter) {
      const p = patch.filter;
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.Q.value = p.q ?? 0.7;
      const base = Math.min(16000, p.cutoff * Math.pow(f / 261.6, p.track ?? 0));
      const peak = Math.min(17000, base + (p.env || 0) * (0.45 + 0.55 * vel));
      flt.frequency.setValueAtTime(base, when);
      flt.frequency.linearRampToValueAtTime(peak, when + (p.a ?? 0.003));
      flt.frequency.setTargetAtTime(base, when + (p.a ?? 0.003), (p.d ?? 0.3) / 3);
      flt.connect(amp);
      dest = flt;
      this.nodes.push(flt);
    }

    let vibGain = null;
    if (patch.vib && patch.vib.depth) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = patch.vib.rate * (0.97 + Math.random() * 0.06);
      vibGain = ctx.createGain();
      vibGain.gain.setValueAtTime(0, when);
      vibGain.gain.setTargetAtTime(patch.vib.depth, when + (patch.vib.delay || 0), 0.12);
      lfo.connect(vibGain);
      lfo.start(when);
      this.mods.push(lfo);
      this.nodes.push(vibGain);
    }

    for (const o of patch.osc) {
      const osc = ctx.createOscillator();
      if (typeof o.wave === 'string') osc.type = o.wave;
      else osc.setPeriodicWave(engine.wave(o.wave));
      const ratio = o.ratio || 1;
      osc.frequency.value = f * ratio;
      osc.detune.value = o.detune || 0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(o.gain, when);
      if (o.decay) g.gain.setTargetAtTime(o.gain * 0.02, when, o.decay);
      osc.connect(g);
      g.connect(dest);
      if (vibGain) vibGain.connect(osc.detune);
      let fm = null;
      if (o.fm) {
        const m = ctx.createOscillator();
        m.frequency.value = f * ratio * o.fm.ratio;
        const mg = ctx.createGain();
        const dev = f * ratio * o.fm.index;
        mg.gain.setValueAtTime(dev * (0.45 + 0.55 * vel), when);
        mg.gain.setTargetAtTime(dev * (o.fm.sustain ?? 0.2), when, o.fm.decay ?? 0.3);
        m.connect(mg);
        mg.connect(osc.frequency);
        m.start(when);
        this.mods.push(m);
        this.nodes.push(mg);
        fm = { m, mg, ratio: o.fm.ratio, index: o.fm.index, sustain: o.fm.sustain ?? 0.2 };
      }
      osc.start(when);
      this.oscs.push({ osc, ratio, fm });
      this.nodes.push(g);
    }

    const peak = patch.gain * (0.3 + 0.7 * vel);
    const e = patch.amp;
    amp.gain.setValueAtTime(0, when);
    amp.gain.linearRampToValueAtTime(peak, when + e.a);
    amp.gain.setTargetAtTime(peak * e.s, when + e.a, Math.max(0.01, e.d / 3));
    amp.connect(bus);
  }

  // Slide this voice to another pitch without retriggering it.
  glideTo(midi, when, time) {
    if (this.dead) return;
    this.midi = midi;
    const f = midiToFreq(midi, this.engine.a4);
    const tc = Math.max(0.004, time / 3.5);
    for (const o of this.oscs) {
      o.osc.frequency.cancelScheduledValues(when);
      o.osc.frequency.setTargetAtTime(f * o.ratio, when, tc);
      if (o.fm) {
        o.fm.m.frequency.cancelScheduledValues(when);
        o.fm.m.frequency.setTargetAtTime(f * o.ratio * o.fm.ratio, when, tc);
        o.fm.mg.gain.cancelScheduledValues(when);
        o.fm.mg.gain.setTargetAtTime(f * o.ratio * o.fm.index * o.fm.sustain, when, tc);
      }
    }
  }

  release(when, fast) {
    if (this.released) return;
    this.released = true;
    const ctx = this.engine.ctx;
    const t = Math.max(when ?? ctx.currentTime, this.startedAt + 0.004);
    const r = fast ? 0.03 : this.patch.amp.r;
    const g = this.amp.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else g.cancelScheduledValues(t);
    g.setTargetAtTime(0, t, Math.max(0.006, r / 4));
    const end = t + r * 1.5 + 0.08;
    for (const o of this.oscs) o.osc.stop(end);
    for (const m of this.mods) m.stop(end);
    const ms = Math.max(0, (end - ctx.currentTime) * 1000) + 60;
    setTimeout(() => this.dispose(), ms);
  }

  dispose() {
    if (this.dead) return;
    this.dead = true;
    try {
      this.amp.disconnect();
      for (const n of this.nodes) n.disconnect();
      for (const o of this.oscs) o.osc.disconnect();
    } catch (e) { /* already gone */ }
    this.engine.forget(this);
  }
}

export class Engine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.a4 = 440;
    this.presetIndex = 0;
    this.kitIndex = 0;
    this.voices = new Set();
    this.waves = new Map();
    this.tone = 1;
    this.space = 0.6;
    this.volume = 1;
    this.localSound = true;
    this.bpm = 100;
    this.openHat = null;
  }

  get preset() {
    return PRESETS[this.presetIndex];
  }

  now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;

    // master: sum -> limiter -> volume -> out
    this.master = ctx.createGain();
    this.master.gain.value = this.localSound ? this.volume : 0;
    // a safety limiter: ordinary playing stays under it, a full chord over a
    // busy beat is caught instead of clipping
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 3;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.1;
    this.sum = ctx.createGain();
    this.sum.gain.value = 0.7;
    this.sum.connect(this.limiter);
    this.limiter.connect(this.master);
    this.master.connect(ctx.destination);

    // instrument path: buses -> tremolo -> tone -> air -> dry + sends
    this.chordBus = ctx.createGain();
    this.leadBus = ctx.createGain();
    this.bassBus = ctx.createGain();
    this.tremolo = ctx.createGain();
    this.tremLfo = ctx.createOscillator();
    this.tremDepth = ctx.createGain();
    this.tremDepth.gain.value = 0;
    this.tremLfo.connect(this.tremDepth);
    this.tremDepth.connect(this.tremolo.gain);
    this.tremLfo.start();
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.toneFilter.Q.value = 0.5;
    this.airFilter = ctx.createBiquadFilter();
    this.airFilter.type = 'lowpass';
    this.airFilter.frequency.value = 18000;
    this.airFilter.Q.value = 0.7;
    this.chordBus.connect(this.tremolo);
    this.tremolo.connect(this.toneFilter);
    this.leadBus.connect(this.toneFilter);
    this.toneFilter.connect(this.airFilter);
    this.airFilter.connect(this.sum);
    this.bassBus.connect(this.sum);

    // chorus
    this.chorusSend = ctx.createGain();
    const chorusOut = ctx.createGain();
    chorusOut.gain.value = 0.7;
    [[0.013, 0.31, -0.8], [0.021, 0.47, 0.8]].forEach(([dt, rate, pan]) => {
      const d = ctx.createDelay(0.05);
      d.delayTime.value = dt;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const lg = ctx.createGain();
      lg.gain.value = 0.0032;
      lfo.connect(lg);
      lg.connect(d.delayTime);
      lfo.start();
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      this.chorusSend.connect(d);
      d.connect(p);
      p.connect(chorusOut);
    });
    chorusOut.connect(this.sum);

    // tempo delay (dotted eighth)
    this.delaySend = ctx.createGain();
    this.delay = ctx.createDelay(1.5);
    const fb = ctx.createGain();
    fb.gain.value = 0.36;
    const fbLp = ctx.createBiquadFilter();
    fbLp.type = 'lowpass';
    fbLp.frequency.value = 2600;
    const delayOut = ctx.createGain();
    delayOut.gain.value = 0.6;
    this.delaySend.connect(this.delay);
    this.delay.connect(fbLp);
    fbLp.connect(fb);
    fb.connect(this.delay);
    this.delay.connect(delayOut);
    delayOut.connect(this.sum);

    // reverb
    this.reverbSend = ctx.createGain();
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.6);
    this.reverbOut = ctx.createGain();
    this.reverbSend.connect(this.reverb);
    this.reverb.connect(this.reverbOut);
    this.reverbOut.connect(this.sum);
    this.airFilter.connect(this.chorusSend);
    this.airFilter.connect(this.delaySend);
    this.airFilter.connect(this.reverbSend);

    // drums
    this.drumBus = ctx.createGain();
    this.drumBus.gain.value = 0.9;
    this.drumBus.connect(this.sum);
    const drumVerb = ctx.createGain();
    drumVerb.gain.value = 0.06;
    this.drumBus.connect(drumVerb);
    drumVerb.connect(this.reverb);
    this.noise = this.makeNoise();

    this.setTempo(this.bpm);
    this.applyPreset();
    this.setTone(this.tone);
    this.ready = true;
  }

  resume() {
    if (this.ctx && this.ctx.state !== 'running') return this.ctx.resume();
    return Promise.resolve();
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') return this.ctx.suspend();
    return Promise.resolve();
  }

  makeImpulse(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 2.6);
        const k = 0.25 + 0.6 * t; // darker as it decays
        lp += (1 - k) * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * env * (i < 400 ? i / 400 : 1);
      }
    }
    return buf;
  }

  makeNoise() {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  wave(harmonics) {
    let w = this.waves.get(harmonics);
    if (!w) {
      const real = new Float32Array(harmonics.length);
      const imag = Float32Array.from(harmonics);
      w = this.ctx.createPeriodicWave(real, imag);
      this.waves.set(harmonics, w);
    }
    return w;
  }

  setPreset(i) {
    this.presetIndex = ((i % PRESETS.length) + PRESETS.length) % PRESETS.length;
    if (this.ctx) this.applyPreset();
  }

  applyPreset() {
    const p = this.preset;
    const t = this.ctx.currentTime;
    const s = p.sends || {};
    this.chorusSend.gain.setTargetAtTime(s.chorus || 0, t, 0.05);
    this.delaySend.gain.setTargetAtTime(s.delay || 0, t, 0.05);
    this.reverbSend.gain.setTargetAtTime(s.reverb || 0, t, 0.05);
    this.reverbOut.gain.setTargetAtTime(this.space * 1.6, t, 0.05);
    this.tremLfo.frequency.setTargetAtTime(p.trem ? p.trem.rate : 5, t, 0.05);
    this.tremDepth.gain.setTargetAtTime(p.trem ? p.trem.depth : 0, t, 0.05);
    this.tremolo.gain.setTargetAtTime(p.trem ? 1 - p.trem.depth : 1, t, 0.05);
  }

  // 0..1 brightness
  setTone(x) {
    this.tone = Math.max(0, Math.min(1, x));
    if (!this.ctx) return;
    const hz = 500 * Math.pow(36, this.tone);
    this.toneFilter.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.04);
  }

  // 0..1 amount of room
  setSpace(x) {
    this.space = Math.max(0, Math.min(1, x));
    if (this.ctx) this.reverbOut.gain.setTargetAtTime(this.space * 1.6, this.ctx.currentTime, 0.05);
  }

  // Air control: x in 0..1 opens the filter, null lets go.
  setAir(x) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (x == null) {
      this.airFilter.frequency.setTargetAtTime(18000, t, 0.12);
      this.airFilter.Q.setTargetAtTime(0.7, t, 0.12);
    } else {
      const hz = 220 * Math.pow(60, Math.max(0, Math.min(1, x)));
      this.airFilter.frequency.setTargetAtTime(hz, t, 0.035);
      this.airFilter.Q.setTargetAtTime(4.5, t, 0.05);
    }
  }

  setVolume(v) {
    this.volume = v;
    this.updateMaster();
  }

  setLocalSound(on) {
    this.localSound = on;
    this.updateMaster();
  }

  updateMaster() {
    if (this.ctx) this.master.gain.setTargetAtTime(this.localSound ? this.volume : 0, this.ctx.currentTime, 0.02);
  }

  setTempo(bpm) {
    this.bpm = bpm;
    if (this.ctx) this.delay.delayTime.setTargetAtTime(Math.min(1.4, (60 / bpm) * 0.75), this.ctx.currentTime, 0.08);
  }

  // kind: 'chord' | 'lead' | 'bass'
  noteOn(kind, midi, vel = 0.8, when) {
    if (!this.ctx) return null;
    const t = Math.max(when ?? 0, this.ctx.currentTime);
    const p = this.preset;
    const patch = kind === 'lead' ? p.lead : kind === 'bass' ? p.bass : p.chord;
    const bus = kind === 'lead' ? this.leadBus : kind === 'bass' ? this.bassBus : this.chordBus;
    if (this.voices.size >= MAX_VOICES) {
      let oldest = null;
      for (const v of this.voices) if (!oldest || v.startedAt < oldest.startedAt) oldest = v;
      if (oldest) { oldest.release(t, true); this.voices.delete(oldest); }
    }
    const v = new Voice(this, patch, midi, vel, t, bus);
    this.voices.add(v);
    return v;
  }

  forget(v) {
    this.voices.delete(v);
  }

  allNotesOff() {
    for (const v of this.voices) v.release(undefined, true);
  }

  noiseSource(when, dur) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(when, Math.random() * 0.9);
    src.stop(when + dur);
    return src;
  }

  drum(name, when, vel = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = Math.max(when ?? 0, ctx.currentTime);
    const k = KITS[this.kitIndex];
    const out = this.drumBus;
    if (name === 'kick') {
      const o = ctx.createOscillator();
      o.type = k.name === 'Toy' ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(k.kickF0, t);
      o.frequency.exponentialRampToValueAtTime(k.kickF1, t + k.kickSweep);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.002);
      g.gain.setTargetAtTime(0, t + 0.012, k.kickDecay / 3.2);
      o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + k.kickDecay * 2 + 0.1);
      if (k.click) {
        const n = this.noiseSource(t, 0.02);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1800;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(k.click * vel, t);
        cg.gain.setTargetAtTime(0, t, 0.004);
        n.connect(hp);
        hp.connect(cg);
        cg.connect(out);
      }
    } else if (name === 'snare') {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(k.snareF * 1.25, t);
      o.frequency.exponentialRampToValueAtTime(k.snareF, t + 0.04);
      const og = ctx.createGain();
      og.gain.setValueAtTime(k.snareTone * vel, t);
      og.gain.setTargetAtTime(0, t, 0.035);
      o.connect(og);
      og.connect(out);
      o.start(t);
      o.stop(t + 0.3);
      const n = this.noiseSource(t, k.snareDecay * 3 + 0.05);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = k.snareHp;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.7 * vel, t);
      ng.gain.setTargetAtTime(0, t, k.snareDecay / 3);
      n.connect(hp);
      hp.connect(ng);
      ng.connect(out);
    } else if (name === 'clap') {
      const n = this.noiseSource(t, 0.4);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = k.clapF;
      bp.Q.value = 1.3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      for (let i = 0; i < 3; i++) {
        g.gain.setValueAtTime(0.9 * vel, t + i * 0.011);
        g.gain.setTargetAtTime(0.05, t + i * 0.011, 0.003);
      }
      g.gain.setValueAtTime(0.75 * vel, t + 0.033);
      g.gain.setTargetAtTime(0, t + 0.033, 0.045);
      n.connect(bp);
      bp.connect(g);
      g.connect(out);
    } else if (name === 'hat' || name === 'open') {
      const open = name === 'open';
      const dur = open ? k.openDecay : k.hatDecay;
      if (this.openHat) {
        const og = this.openHat.gain;
        if (og.cancelAndHoldAtTime) og.cancelAndHoldAtTime(t);
        og.setTargetAtTime(0, t, 0.008);
        this.openHat = null;
      }
      const n = this.noiseSource(t, dur * 4 + 0.05);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = k.hatHp;
      hp.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.42 * vel, t);
      g.gain.setTargetAtTime(0, t, dur / 2.2);
      n.connect(hp);
      hp.connect(g);
      g.connect(out);
      if (open) this.openHat = g;
    }
  }

  // Metronome tick
  click(when, accent) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = Math.max(when ?? 0, ctx.currentTime);
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = accent ? 1760 : 1175;
    const g = ctx.createGain();
    g.gain.setValueAtTime(accent ? 0.16 : 0.1, t);
    g.gain.setTargetAtTime(0, t, 0.012);
    o.connect(g);
    g.connect(this.sum);
    o.start(t);
    o.stop(t + 0.08);
  }

  // A stream of everything you hear, for the clip recorder.
  recordStream() {
    if (!this.recDest) {
      this.recDest = this.ctx.createMediaStreamDestination();
      this.limiter.connect(this.recDest);
    }
    return this.recDest.stream;
  }
}
