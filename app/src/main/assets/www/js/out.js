// out.js — every note leaves through here: to the synth, to the note roll on the
// display, and (when connected) as MIDI to the computer.

const DRUM_NOTES = { kick: 36, snare: 38, clap: 39, hat: 42, open: 46 };

export class Out {
  constructor(engine) {
    this.engine = engine;
    this.roll = []; // { midi, kind, t0, t1 }
    this.midi = null; // set by midi.js: { send(bytes[]) }
    this.channels = { chord: 0, bass: 0, lead: 1, drum: 9 };
    this.sendDrums = true;
    this.queue = [];
    this.flushing = false;
    this.onActivity = null;
  }

  log(midi, kind, t0) {
    const e = { midi, kind, t0, t1: null };
    this.roll.push(e);
    if (this.roll.length > 400) this.roll.splice(0, 100);
    if (this.onActivity) this.onActivity();
    return e;
  }

  sendAt(bytes, when) {
    if (!this.midi || !this.midi.connected) return;
    const delay = (when - this.engine.now()) * 1000;
    if (delay > 3) setTimeout(() => this.enqueue(bytes), delay);
    else this.enqueue(bytes);
  }

  // Messages produced in the same moment travel together in one packet.
  enqueue(bytes) {
    this.queue.push(bytes);
    if (this.flushing) return;
    this.flushing = true;
    Promise.resolve().then(() => {
      const q = this.queue;
      this.queue = [];
      this.flushing = false;
      if (this.midi && this.midi.connected) this.midi.send(q);
    });
  }

  noteOn(kind, midi, vel, when) {
    const t = Math.max(when ?? 0, this.engine.now());
    const voice = this.engine.noteOn(kind, midi, vel, t);
    const h = { kind, midi, vel, voice, entry: this.log(midi, kind, t), off: false };
    this.sendAt([0x90 | this.channels[kind], midi & 127, Math.max(1, Math.round(vel * 127))], t);
    return h;
  }

  noteOff(h, when) {
    if (!h || h.off) return;
    h.off = true;
    const t = Math.max(when ?? 0, this.engine.now());
    if (h.voice) h.voice.release(t);
    h.entry.t1 = t;
    this.sendAt([0x80 | this.channels[h.kind], h.midi & 127, 0], t);
  }

  // Legato move of a sounding note to a new pitch.
  glide(h, midi, when, time) {
    if (!h || h.off || h.midi === midi) return;
    const t = Math.max(when ?? 0, this.engine.now());
    if (h.voice) h.voice.glideTo(midi, t, time);
    h.entry.t1 = t;
    const ch = this.channels[h.kind];
    this.sendAt([0x80 | ch, h.midi & 127, 0], t);
    h.midi = midi;
    h.entry = this.log(midi, h.kind, t);
    this.sendAt([0x90 | ch, midi & 127, Math.max(1, Math.round(h.vel * 127))], t);
  }

  drum(name, when, vel) {
    const t = Math.max(when ?? 0, this.engine.now());
    this.engine.drum(name, t, vel);
    if (this.sendDrums) {
      const n = DRUM_NOTES[name];
      this.sendAt([0x90 | this.channels.drum, n, Math.max(1, Math.round(vel * 110))], t);
      this.sendAt([0x80 | this.channels.drum, n, 0], t + 0.06);
    }
  }

  prune(now) {
    const r = this.roll;
    let i = 0;
    while (i < r.length && r[i].t1 !== null && r[i].t1 < now - 14) i++;
    if (i > 0) r.splice(0, i);
  }
}
