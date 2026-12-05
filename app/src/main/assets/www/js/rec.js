// rec.js — REC: films an upright clip of the instrument while you play, with
// the sound, and optionally your face from the front camera above it.
// The clip stays in memory until you save or share it.
import { THEMES } from './ui.js';

const W = 720;
const H = 1280;
const MAX_SECONDS = 180;
const TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export class Rec {
  constructor(app, ui) {
    this.app = app;
    this.ui = ui;
    this.state = 'idle';
    this.elapsed = 0;
    this.note = '';
    this.saved = false;
    this.error = '';
    this.blob = null;
    this.url = null;
    this.paint = this.paint.bind(this);
  }

  setCamera(on) {
    this.app.state.recCamera = on;
    this.app.touch();
  }

  fail(msg) {
    this.cleanup();
    this.state = 'error';
    this.error = msg;
    this.app.notify();
  }

  async start() {
    if (this.state === 'recording' || this.state === 'starting') return;
    const app = this.app;
    app.wake();
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      this.fail('This phone cannot record clips here');
      return;
    }
    this.discard();
    this.state = 'starting';
    app.notify();
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.cam = null;
    this.note = '';
    if (app.state.recCamera) {
      try {
        this.camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        const v = document.createElement('video');
        v.playsInline = true;
        v.muted = true;
        v.srcObject = this.camStream;
        await v.play();
        this.cam = v;
      } catch (e) {
        this.cam = null;
        this.note = 'camera not available, clip without it';
      }
    }
    try {
      const mime = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const stream = new MediaStream([
        ...this.canvas.captureStream(30).getVideoTracks(),
        ...app.engine.recordStream().getAudioTracks(),
      ]);
      this.mime = mime;
      this.chunks = [];
      this.recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 3500000, audioBitsPerSecond: 128000 } : undefined);
      this.recorder.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
      this.recorder.onstop = () => this.finish();
      this.recorder.onerror = () => this.fail('Recording stopped unexpectedly');
      this.paintFrame();
      this.recorder.start(1000);
    } catch (e) {
      this.fail('Recording could not start');
      return;
    }
    this.t0 = performance.now();
    this.elapsed = 0;
    this.state = 'recording';
    app.menu = null; // show the note roll in the clip, not this page
    app.notify();
    requestAnimationFrame(this.paint);
  }

  paint() {
    if (this.state !== 'recording') return;
    requestAnimationFrame(this.paint);
    this.elapsed = (performance.now() - this.t0) / 1000;
    this.paintFrame();
    if (this.elapsed >= MAX_SECONDS) this.stop();
  }

  paintFrame() {
    const c = this.ctx;
    const face = this.ui.canvas;
    c.clearRect(0, 0, W, H);
    const theme = THEMES[this.app.state.body] || THEMES.sky;
    let top = 0;
    if (this.cam && this.cam.readyState >= 2) {
      // your face in a rounded window above the instrument
      const bw = W - 56;
      const bh = 288;
      const bx = 28;
      const by = 28;
      top = by + bh + 4;
      const vw = this.cam.videoWidth || 640;
      const vh = this.cam.videoHeight || 480;
      const scale = Math.max(bw / vw, bh / vh);
      c.save();
      c.beginPath();
      c.roundRect(bx, by, bw, bh, 30);
      c.clip();
      c.translate(bx + bw / 2, by + bh / 2);
      c.scale(-scale, scale);
      c.drawImage(this.cam, -vw / 2, -vh / 2);
      c.restore();
    }
    const scale = Math.min(W / face.width, (H - top) / face.height);
    const dw = face.width * scale;
    const dh = face.height * scale;
    const dy = top + (H - top - dh) / 2;
    // the same wash as the instrument's own background, so its edges do not show
    const bg = c.createLinearGradient(0, dy, 0, dy + dh);
    bg.addColorStop(0, theme.bodyTop);
    bg.addColorStop(0.5, theme.body);
    c.globalCompositeOperation = 'destination-over';
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-over';
    c.drawImage(face, (W - dw) / 2, dy, dw, dh);
  }

  stop() {
    if (this.state !== 'recording') return;
    this.state = 'starting';
    try {
      this.recorder.stop();
    } catch (e) {
      this.fail('Recording could not be finished');
    }
    this.app.notify();
  }

  finish() {
    this.stopCamera();
    const type = (this.mime || 'video/webm').split(';')[0];
    this.blob = new Blob(this.chunks, { type });
    this.chunks = [];
    if (!this.blob.size) {
      this.fail('Nothing was recorded');
      return;
    }
    this.url = URL.createObjectURL(this.blob);
    this.ext = type.includes('mp4') ? 'mp4' : 'webm';
    this.saved = false;
    this.note = this.note || `${(this.blob.size / 1e6).toFixed(1)} MB ${this.ext}`;
    this.state = 'done';
    this.app.menu = 'rec';
    this.app.notify();
  }

  stopCamera() {
    if (this.camStream) for (const t of this.camStream.getTracks()) t.stop();
    this.camStream = null;
    this.cam = null;
  }

  cleanup() {
    this.stopCamera();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.blob = null;
    this.recorder = null;
  }

  preview() {
    if (!this.url) return;
    const box = document.getElementById('player');
    box.innerHTML = '';
    const v = document.createElement('video');
    v.src = this.url;
    v.controls = true;
    v.autoplay = true;
    v.playsInline = true;
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => {
      v.pause();
      box.hidden = true;
      box.innerHTML = '';
    });
    box.append(v, close);
    // the tap that opened the player must not also press what appears under it
    box.style.pointerEvents = 'none';
    setTimeout(() => { box.style.pointerEvents = ''; }, 450);
    box.hidden = false;
  }

  fileName() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `chorday-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${this.ext}`;
  }

  // Hand the clip to Android in pieces; it writes it to Movies/chorday.
  async toNative() {
    const n = this.app.native;
    const type = this.blob.type || 'video/mp4';
    if (!n.videoBegin(this.fileName(), type)) throw new Error('begin');
    const step = 3 * 128 * 1024;
    for (let pos = 0; pos < this.blob.size; pos += step) {
      const bytes = new Uint8Array(await this.blob.slice(pos, pos + step).arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      if (!n.videoChunk(btoa(bin))) throw new Error('chunk');
    }
    if (!n.videoEnd()) throw new Error('end');
  }

  async save() {
    if (!this.blob || this.saved || this.busy) return;
    const n = this.app.native;
    this.busy = true;
    try {
      if (n && n.videoBegin) {
        this.note = 'saving';
        this.app.notify();
        await this.toNative();
        this.note = 'saved in Movies/chorday';
      } else {
        const a = document.createElement('a');
        a.href = this.url;
        a.download = this.fileName();
        a.click();
        this.note = 'downloaded';
      }
      this.saved = true;
    } catch (e) {
      this.note = 'could not save the clip';
    }
    this.busy = false;
    this.app.notify();
  }

  async share() {
    if (!this.blob) return;
    const n = this.app.native;
    if (n && n.videoShare) {
      await this.save();
      if (this.saved) n.videoShare();
      return;
    }
    try {
      const file = new File([this.blob], this.fileName(), { type: this.blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'chorday' });
      else await this.save();
    } catch (e) { /* share sheet closed */ }
  }

  discard() {
    this.cleanup();
    this.saved = false;
    this.note = '';
    if (this.state !== 'recording') this.state = 'idle';
    this.app.notify();
  }

  reset() {
    this.discard();
  }
}
