// air.js — Air control: a hand over the front camera shapes the sound.
// The further the hand covers the view, the darker the tone. Frames are reduced
// to a 32x24 grey picture on the spot; nothing is stored or sent anywhere.
import { Coverage } from './dsp.js';

const COLS = 32;
const ROWS = 24;

export class Air {
  constructor(app) {
    this.app = app;
    this.state = 'off';
    this.value = 1;
    this.present = false;
    this.view = null;
    this.error = '';
    this.timer = 0;
    this.stream = null;
  }

  async start() {
    if (this.state === 'on' || this.state === 'starting') return;
    this.app.wake();
    this.state = 'starting';
    this.app.notify();
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nocam');
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 24 } },
        audio: false,
      });
      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.srcObject = this.stream;
      await video.play();
      this.video = video;
    } catch (e) {
      this.stop();
      this.state = 'error';
      this.error = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'Allow the camera to use air control' : 'No front camera available';
      this.app.notify();
      return;
    }
    const cv = document.createElement('canvas');
    cv.width = COLS;
    cv.height = ROWS;
    const c = cv.getContext('2d', { willReadFrequently: true });
    const gray = new Float32Array(COLS * ROWS);
    this.cov = new Coverage(COLS, ROWS);
    this.view = { cols: COLS / 2, rows: ROWS / 2, cells: new Uint8Array((COLS * ROWS) / 4) };
    let last = performance.now();
    this.state = 'on';
    this.timer = setInterval(() => {
      if (this.video.readyState < 2) return;
      const now = performance.now();
      const dt = Math.min(0.2, (now - last) / 1000);
      last = now;
      // mirrored, so moving right looks like moving right
      c.save();
      c.scale(-1, 1);
      c.drawImage(this.video, -COLS, 0, COLS, ROWS);
      c.restore();
      const d = c.getImageData(0, 0, COLS, ROWS).data;
      for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      const covered = this.cov.push(gray, dt);
      this.present = covered > 0.06;
      this.value = 1 - Math.max(0, Math.min(1, (covered - 0.06) / 0.78));
      this.app.engine.setAir(this.present ? this.value : null);
      const m = this.cov.mask;
      const cells = this.view.cells;
      for (let r = 0; r < ROWS / 2; r++) {
        for (let q = 0; q < COLS / 2; q++) {
          const i = r * 2 * COLS + q * 2;
          cells[r * (COLS / 2) + q] = m[i] + m[i + 1] + m[i + COLS] + m[i + COLS + 1] >= 2 ? 1 : 0;
        }
      }
      if (this.app.menu === 'air') this.app.notify();
    }, 50);
    this.app.notify();
  }

  // Learn the empty scene again (after moving the phone).
  calibrate() {
    if (this.cov) this.cov.reset();
  }

  stop() {
    clearInterval(this.timer);
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.video = null;
    this.present = false;
    if (this.app.engine.ready) this.app.engine.setAir(null);
    this.state = 'off';
    this.app.notify();
  }
}
