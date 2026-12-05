// listen.js — the two microphone features.
//   Hum:  hum a tune, get chords that fit it.
//   Ear:  "play along" — find the key of music playing in the room.
// Nothing is recorded or kept: frames are analysed and thrown away.
import { detectPitch, freqToMidi, decimate2, chromaOf, rankKeys, harmonize } from './dsp.js';
import { makeKey, chordFor, ROOT_NAMES } from './theory.js';
import { ChordPlayer } from './performer.js';

export class Mic {
  constructor(app) {
    this.app = app;
    this.stream = null;
    this.source = null;
    this.analyser = null;
  }

  async open(fftSize) {
    this.app.wake();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nomic');
    if (!this.stream) {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
        video: false,
      });
      const ctx = this.app.engine.ctx;
      this.source = ctx.createMediaStreamSource(this.stream);
      this.analyser = ctx.createAnalyser();
      this.analyser.smoothingTimeConstant = 0;
      this.source.connect(this.analyser);
    }
    this.analyser.fftSize = fftSize;
    return this.analyser;
  }

  close() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    if (this.source) this.source.disconnect();
    this.stream = null;
    this.source = null;
    this.analyser = null;
  }
}

const micError = (e) => (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')
  ? 'Allow the microphone to use this'
  : 'No microphone available');

export class Hum {
  constructor(app, mic) {
    this.app = app;
    this.mic = mic;
    this.state = 'idle';
    this.trace = [];
    this.track = [];
    this.level = 0;
    this.note = '';
    this.remaining = 0;
    this.result = null;
    this.error = '';
    this.playing = -1;
    this.timer = 0;
    this.player = new ChordPlayer(app, 'hum');
    this.oldKey = null;
    this.maxSeconds = 20;
  }

  async start() {
    this.cancel();
    this.state = 'thinking';
    this.app.notify();
    let analyser;
    try {
      analyser = await this.mic.open(2048);
    } catch (e) {
      this.state = 'error';
      this.error = micError(e);
      this.app.notify();
      return;
    }
    const sr = this.app.engine.ctx.sampleRate;
    const buf = new Float32Array(2048);
    const t0 = performance.now();
    let voiced = 0;
    let quiet = 0;
    this.track = [];
    this.trace = [];
    this.state = 'listening';
    this.timer = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      analyser.getFloatTimeDomainData(buf);
      const p = detectPitch(decimate2(buf), sr / 2, 75, 900);
      let midi = 0;
      if (p && p.clarity > 0.8) midi = freqToMidi(p.freq);
      this.level = Math.min(1, (p ? p.rms : 0) * 7);
      this.track.push({ t, midi });
      this.trace.push(midi);
      if (this.trace.length > 126) this.trace.shift();
      if (midi > 0) {
        voiced += 0.033;
        quiet = 0;
        this.note = ROOT_NAMES[((Math.round(midi) % 12) + 12) % 12];
      } else quiet += 0.033;
      this.remaining = this.maxSeconds - t;
      // done when time is up, or the humming has clearly stopped
      if (t >= this.maxSeconds || (voiced > 3 && quiet > 2.2)) this.stop();
    }, 33);
    this.app.notify();
  }

  stop() {
    if (this.state !== 'listening') return;
    clearInterval(this.timer);
    this.mic.close();
    this.state = 'thinking';
    this.app.notify();
    setTimeout(() => {
      const r = harmonize(this.track);
      if (!r || !r.chords.length) {
        this.state = 'error';
        this.error = 'No tune heard. Hum a little louder, close to the phone';
      } else {
        const app = this.app;
        this.oldKey = { root: app.state.keyRoot, scaleId: app.state.scaleId };
        app.state.keyRoot = r.root;
        app.state.scaleId = r.minor ? 'minor' : 'major';
        app.rekey();
        const key = makeKey(r.root, app.state.scaleId);
        this.result = {
          keyLabel: key.label,
          degrees: r.chords.map((c) => c.degree),
          chords: r.chords.map((c) => ({ degree: c.degree, name: chordFor(key, c.degree, null).name })),
        };
        this.state = 'result';
      }
      this.app.notify();
    }, 60);
  }

  audition(i) {
    const c = this.result && this.result.chords[i];
    if (!c) return;
    this.app.wake();
    clearTimeout(this.auditionTimer);
    this.playing = i;
    this.player.down({ degree: c.degree, dir: null }, this.app.now());
    this.auditionTimer = setTimeout(() => {
      this.player.up(this.app.now());
      this.playing = -1;
      this.app.notify();
    }, 1100);
  }

  // Put the chords in the looper, one per bar, and start it.
  loop() {
    if (!this.result) return;
    const app = this.app;
    clearTimeout(this.auditionTimer);
    this.player.up(app.now());
    if (app.transport.running) app.stopTransport();
    app.looper.loadProgression(this.result.degrees);
    app.startTransport();
    app.menu = null;
    app.notify();
  }

  // Go back to the key that was set before the tune was hummed.
  useKey() {
    if (!this.oldKey) return;
    const app = this.app;
    const cur = { root: app.state.keyRoot, scaleId: app.state.scaleId };
    app.state.keyRoot = this.oldKey.root;
    app.state.scaleId = this.oldKey.scaleId;
    app.rekey();
    this.oldKey = cur;
  }

  cancel() {
    clearInterval(this.timer);
    clearTimeout(this.auditionTimer);
    if (this.player.active) this.player.up(this.app.now());
    this.playing = -1;
    if (this.state === 'listening' || this.state === 'thinking') {
      this.mic.close();
      this.state = 'idle';
    }
  }
}

const NEED = 64; // frames of music wanted (about 8 seconds)

export class Ear {
  constructor(app, mic) {
    this.app = app;
    this.mic = mic;
    this.state = 'idle';
    this.chroma = new Float32Array(12);
    this.guess = '';
    this.progress = 0;
    this.result = null;
    this.error = '';
    this.timer = 0;
    this.frames = 0;
  }

  label(k) {
    return makeKey(k.root, k.minor ? 'minor' : 'major').label;
  }

  async start() {
    this.cancel();
    this.state = 'listening';
    this.chroma = new Float32Array(12);
    this.frames = 0;
    this.guess = '';
    this.progress = 0;
    this.app.notify();
    let analyser;
    try {
      analyser = await this.mic.open(8192);
    } catch (e) {
      this.state = 'error';
      this.error = micError(e);
      this.app.notify();
      return;
    }
    const sr = this.app.engine.ctx.sampleRate;
    const buf = new Float32Array(8192);
    let waited = 0;
    this.timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      const c = chromaOf(buf, sr);
      if (c) {
        for (let i = 0; i < 12; i++) this.chroma[i] += c[i];
        this.frames++;
        if (this.frames >= 12 && this.frames % 4 === 0) this.guess = this.label(rankKeys(this.chroma)[0]);
      } else waited++;
      this.progress = this.frames / NEED;
      if (this.frames >= NEED) this.finish();
      else if (waited > 120 && this.frames < 6) {
        this.fail('No music heard. Turn it up, or move the phone closer');
      }
    }, 125);
  }

  fail(msg) {
    clearInterval(this.timer);
    this.mic.close();
    this.state = 'error';
    this.error = msg;
    this.app.notify();
  }

  stop() {
    if (this.state !== 'listening') return;
    if (this.frames >= 16) this.finish();
    else this.fail('Not enough music heard yet');
  }

  finish() {
    clearInterval(this.timer);
    this.mic.close();
    const best = rankKeys(this.chroma)[0];
    // the relative key shares the same notes — offer it as the other reading
    const alt = best.minor ? { root: (best.root + 3) % 12, minor: false } : { root: (best.root + 9) % 12, minor: true };
    this.result = { keys: [best, alt], label: this.label(best), altLabel: this.label(alt), applied: -1 };
    this.state = 'result';
    this.apply(0);
  }

  apply(i) {
    const k = this.result.keys[i];
    const app = this.app;
    app.state.keyRoot = k.root;
    app.state.scaleId = k.minor ? 'minor' : 'major';
    app.rekey();
    this.result.applied = i;
    app.notify();
  }

  cancel() {
    clearInterval(this.timer);
    if (this.state === 'listening') {
      this.mic.close();
      this.state = 'idle';
    }
  }
}
