// midi.js — the phone side of "Connect to computer". Android carries the notes
// over Wi-Fi (RTP-MIDI, the network MIDI that macOS and rtpMIDI speak); this
// file hands it the notes and follows the computer's tempo from its MIDI clock.

export class Midi {
  constructor(app) {
    this.app = app;
    this.native = app.native;
    this.available = !!(this.native && this.native.midiEnable);
    this.connected = false;
    this.status = { enabled: false, ip: '', name: 'chorday', advertised: false, peers: [], port: 0 };
    this.clockAt = 0;
    this.clockBpm = 0;
    this.following = false; // got a Start from the computer, so bar lines can match
    this.watch = 0;
  }

  enable(on) {
    this.app.state.midiOn = !!on;
    this.app.touch();
    if (this.available) this.native.midiEnable(!!on);
    if (!on) this.onStatus({ ...this.status, enabled: false, advertised: false, peers: [] });
  }

  // msgs: [[status, data1, data2], ...] sent as one packet
  send(msgs) {
    if (!this.available || !this.connected) return;
    const flat = [];
    for (const m of msgs) for (const b of m) flat.push(b);
    this.native.midiSend(flat.join(','));
  }

  onStatus(st) {
    this.status = { ...this.status, ...st };
    this.connected = !!(st.enabled && st.peers && st.peers.length);
    this.app.notify();
  }

  ctxTime(javaMillis) {
    return this.app.engine.now() - Math.max(0, Date.now() - javaMillis) / 1000;
  }

  get clockAlive() {
    return performance.now() - this.clockAt < 2500 && this.clockBpm > 0;
  }

  // ev: { kind: 'start' | 'continue' | 'stop' | 'beat', beat, bpm, at }
  onClock(ev) {
    const app = this.app;
    const tr = app.transport;
    if (ev.kind === 'start' || ev.kind === 'continue') {
      app.wake();
      this.following = true;
      tr.external = true;
      if (tr.running) app.stopTransport();
      app.startTransport(this.ctxTime(ev.at));
    } else if (ev.kind === 'stop') {
      this.following = false;
      if (tr.running) app.stopTransport();
    } else if (ev.kind === 'beat') {
      this.clockAt = performance.now();
      if (ev.bpm > 30 && ev.bpm < 300) {
        // smooth the measured tempo; DAW clocks jitter over Wi-Fi
        this.clockBpm = this.clockBpm ? this.clockBpm + (ev.bpm - this.clockBpm) * 0.4 : ev.bpm;
        const shown = Math.round(this.clockBpm * 10) / 10;
        if (Math.abs(shown - app.state.bpm) >= 0.1) app.setBpm(shown, true);
      }
      tr.external = true;
      if (this.following && tr.running && app.started) {
        // keep our beat on the computer's beat
        const err = ev.beat - tr.beatAt(this.ctxTime(ev.at));
        if (Math.abs(err) > 0.5) tr.shiftBeats(err);
        else tr.shiftBeats(err * 0.3);
      }
      clearTimeout(this.watch);
      this.watch = setTimeout(() => {
        tr.external = false;
        this.clockBpm = 0;
        app.notify();
      }, 2600);
      app.notify();
    }
  }
}
