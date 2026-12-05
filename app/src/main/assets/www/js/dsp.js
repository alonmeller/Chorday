// dsp.js — listening: pitch of a hummed note, the chords that fit a hummed tune,
// and the key of music in the room. Pure functions on arrays; no audio API here.

const mod12 = (n) => ((n % 12) + 12) % 12;

// ---- pitch (YIN) ---------------------------------------------------------------

// Returns { freq, clarity } for a mono frame, or null when it is not a clear tone.
// `frame` should hold at least 2 periods of the lowest pitch wanted.
export function detectPitch(frame, sampleRate, fMin = 75, fMax = 1000) {
  const n = frame.length;
  const tauMax = Math.min(Math.floor(sampleRate / fMin), Math.floor(n / 2));
  const tauMin = Math.max(2, Math.floor(sampleRate / fMax));
  const w = n - tauMax;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += frame[i] * frame[i];
  const rms = Math.sqrt(energy / n);
  if (rms < 0.006) return null;
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i < w; i++) {
      const x = frame[i] - frame[i + tau];
      s += x * x;
    }
    d[tau] = s;
  }
  // cumulative mean normalised difference
  let run = 0;
  d[0] = 1;
  for (let tau = 1; tau <= tauMax; tau++) {
    run += d[tau];
    d[tau] = run > 0 ? (d[tau] * tau) / run : 1;
  }
  const threshold = 0.15;
  let tau = -1;
  for (let t = tauMin; t < tauMax; t++) {
    if (d[t] < threshold) {
      while (t + 1 < tauMax && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    // no clear dip: take the global minimum if it is decent
    let best = tauMin;
    for (let t = tauMin; t < tauMax; t++) if (d[t] < d[best]) best = t;
    if (d[best] > 0.3) return null;
    tau = best;
  }
  // parabolic refinement
  let refined = tau;
  if (tau > 1 && tau < tauMax) {
    const a = d[tau - 1];
    const b = d[tau];
    const c = d[tau + 1];
    const den = a + c - 2 * b;
    if (den !== 0) refined = tau + (a - c) / (2 * den);
  }
  return { freq: sampleRate / refined, clarity: 1 - d[tau], rms };
}

export function freqToMidi(f) {
  return 69 + 12 * Math.log2(f / 440);
}

// halve the sample rate (pairs averaged) — plenty for voice pitch
export function decimate2(buf) {
  const out = new Float32Array(buf.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * (buf[2 * i] + buf[2 * i + 1]);
  return out;
}

// ---- keys ------------------------------------------------------------------------

// Krumhansl–Kessler key profiles
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlate(a, b, shift) {
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < 12; i++) { ma += a[i]; mb += b[i]; }
  ma /= 12;
  mb /= 12;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < 12; i++) {
    const x = a[(i + shift) % 12] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

// chroma: 12 weights (C..B). Returns keys ranked best first: { root, minor, score }
export function rankKeys(chroma) {
  const out = [];
  for (let root = 0; root < 12; root++) {
    out.push({ root, minor: false, score: correlate(chroma, MAJOR, root) });
    out.push({ root, minor: true, score: correlate(chroma, MINOR, root) });
  }
  out.sort((x, y) => y.score - x.score);
  return out;
}

// ---- spectrum -------------------------------------------------------------------

// In-place radix-2 FFT
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

let hann = null;

// One frame of audio -> 12 chroma weights (normalised to sum 1), or null if silent.
// Only spectral peaks count, which keeps drums and noise from smearing the picture.
export function chromaOf(frame, sampleRate) {
  const n = frame.length;
  if (!hann || hann.length !== n) {
    hann = new Float32Array(n);
    for (let i = 0; i < n; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  }
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    re[i] = frame[i] * hann[i];
    energy += frame[i] * frame[i];
  }
  if (Math.sqrt(energy / n) < 0.004) return null;
  fft(re, im);
  const lo = Math.max(2, Math.floor((90 * n) / sampleRate));
  const hi = Math.min(n / 2 - 2, Math.ceil((2000 * n) / sampleRate));
  const mag = new Float32Array(hi + 2);
  let max = 0;
  for (let k = lo - 1; k <= hi + 1; k++) {
    mag[k] = Math.hypot(re[k], im[k]);
    if (mag[k] > max) max = mag[k];
  }
  const chroma = new Float32Array(12);
  let total = 0;
  const floor = max * 0.06;
  for (let k = lo; k <= hi; k++) {
    const m = mag[k];
    if (m < floor || m < mag[k - 1] || m <= mag[k + 1]) continue;
    // refine the peak position
    const a = mag[k - 1];
    const c = mag[k + 1];
    const den = a + c - 2 * m;
    const off = den !== 0 ? (a - c) / (2 * den) : 0;
    const f = ((k + off) * sampleRate) / n;
    const midi = freqToMidi(f);
    const near = Math.round(midi);
    if (Math.abs(midi - near) > 0.4) continue;
    const wgt = m / (1 + f / 900); // lean on the fundamentals
    chroma[mod12(near)] += wgt;
    total += wgt;
  }
  if (total <= 0) return null;
  for (let i = 0; i < 12; i++) chroma[i] /= total;
  return chroma;
}

// ---- hummed tune -> chords ------------------------------------------------------

// track: [{ t (seconds), midi (0 = silence) }], evenly spaced.
// Returns { root, minor, tuning, chords: [{ degree, start, end }] } or null.
export function harmonize(track, fixedKey) {
  const voiced = track.filter((f) => f.midi > 0);
  if (voiced.length < 12) return null;
  const dt = track.length > 1 ? (track[track.length - 1].t - track[0].t) / (track.length - 1) : 0.03;

  // people rarely hum at A=440: find how far off the grid the tune sits
  let sx = 0;
  let sy = 0;
  for (const f of voiced) {
    const a = 2 * Math.PI * (f.midi - Math.round(f.midi));
    sx += Math.cos(a);
    sy += Math.sin(a);
  }
  const tuning = Math.atan2(sy, sx) / (2 * Math.PI);

  // steady notes only: drop scoops and slides between notes
  const pcs = track.map((f, i) => {
    if (f.midi <= 0) return -1;
    const m = f.midi - tuning;
    const prev = track[i - 1] && track[i - 1].midi > 0 ? track[i - 1].midi - tuning : m;
    const next = track[i + 1] && track[i + 1].midi > 0 ? track[i + 1].midi - tuning : m;
    if (Math.abs(m - prev) > 0.6 && Math.abs(m - next) > 0.6) return -1;
    return mod12(Math.round(m));
  });
  const hist = new Float32Array(12);
  let lastPc = -1;
  let firstPc = -1;
  for (const pc of pcs) {
    if (pc < 0) continue;
    hist[pc] += dt;
    lastPc = pc;
    if (firstPc < 0) firstPc = pc;
  }

  let key = fixedKey;
  if (!key) {
    const ranked = rankKeys(hist).slice(0, 6);
    for (const k of ranked) {
      // tunes tend to end, and often start, on the home note
      if (k.root === lastPc) k.score += 0.12;
      if (k.root === firstPc) k.score += 0.04;
    }
    ranked.sort((a, b) => b.score - a.score);
    key = { root: ranked[0].root, minor: ranked[0].minor };
  }
  const steps = key.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const scale = steps.map((s) => mod12(key.root + s));
  const chords = [];
  for (let d = 0; d < 7; d++) chords.push([scale[d], scale[(d + 2) % 7], scale[(d + 4) % 7]]);
  // How likely each chord of the key is, all else equal (per second): the
  // primary triads first, so a tune gets the plain harmony a player would reach for.
  const prior = key.minor ? [0.5, -1, 0.25, 0.4, 0.3, 0.3, 0.3] : [0.5, 0.15, 0, 0.4, 0.4, 0.25, -1];

  // Viterbi over 0.1 s slices: stay on a chord unless the tune clearly moves on
  const slice = 0.1;
  const per = Math.max(1, Math.round(slice / dt));
  const slices = [];
  for (let i = 0; i < pcs.length; i += per) {
    const w = new Float32Array(12);
    let any = false;
    for (let j = i; j < Math.min(pcs.length, i + per); j++) if (pcs[j] >= 0) { w[pcs[j]] += 1 / per; any = true; }
    slices.push(any ? w : null);
  }
  const switchCost = 1.15;
  const N = slices.length;
  const score = new Float32Array(7);
  const back = [];
  const emit = (s, w) => {
    let e = prior[s] * slice;
    if (!w) return e;
    const [r, t3, f5] = chords[s];
    for (let pc = 0; pc < 12; pc++) {
      if (!w[pc]) continue;
      let v;
      if (pc === r || pc === t3 || pc === f5) v = 1;
      else if (scale.includes(pc)) v = -0.55;
      else v = -0.9;
      e += v * w[pc] * slice * 10;
    }
    return e;
  };
  for (let s = 0; s < 7; s++) score[s] = emit(s, slices[0]) + (s === 0 ? 0.3 : 0);
  for (let i = 1; i < N; i++) {
    const prev = Float32Array.from(score);
    let bestPrev = 0;
    for (let s = 1; s < 7; s++) if (prev[s] > prev[bestPrev]) bestPrev = s;
    const ptr = new Int8Array(7);
    for (let s = 0; s < 7; s++) {
      const stay = prev[s];
      const move = prev[bestPrev] - switchCost;
      if (stay >= move) { score[s] = stay; ptr[s] = s; } else { score[s] = move; ptr[s] = bestPrev; }
      score[s] += emit(s, slices[i]);
    }
    back.push(ptr);
  }
  let s = 0;
  for (let k = 1; k < 7; k++) if (score[k] > score[s]) s = k;
  const path = new Int8Array(N);
  path[N - 1] = s;
  for (let i = N - 1; i > 0; i--) {
    s = back[i - 1][s];
    path[i - 1] = s;
  }
  const out = [];
  for (let i = 0; i < N; i++) {
    const last = out[out.length - 1];
    if (last && last.degree === path[i]) last.end = (i + 1) * slice;
    else out.push({ degree: path[i], start: i * slice, end: (i + 1) * slice });
  }
  // fold very short stretches into their neighbour
  for (let i = out.length - 1; i >= 0 && out.length > 1; i--) {
    if (out[i].end - out[i].start < 0.5) {
      if (i > 0) out[i - 1].end = out[i].end;
      else out[1].start = out[0].start;
      out.splice(i, 1);
    }
  }
  const merged = [];
  for (const c of out) {
    const last = merged[merged.length - 1];
    if (last && last.degree === c.degree) last.end = c.end;
    else merged.push({ ...c });
  }
  return { root: key.root, minor: key.minor, tuning, chords: merged.slice(0, 8) };
}

// ---- hand over the camera -------------------------------------------------------

// Keeps a slow picture of the empty scene and reports how much of the view
// something (a hand) is covering. Frames are small grayscale arrays (0..255).
export class Coverage {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.n = cols * rows;
    this.bg = new Float32Array(this.n);
    this.mask = new Uint8Array(this.n);
    this.age = new Float32Array(this.n);
    this.frames = 0;
    this.value = 0;
  }

  reset() {
    this.frames = 0;
    this.value = 0;
    this.mask.fill(0);
    this.age.fill(0);
  }

  // returns covered fraction 0..1 (smoothed)
  push(gray, dt = 0.05) {
    const { n, bg, mask, age } = this;
    if (this.frames < 8) {
      // learning the empty scene
      for (let i = 0; i < n; i++) bg[i] = this.frames === 0 ? gray[i] : bg[i] + (gray[i] - bg[i]) / (this.frames + 1);
      this.frames++;
      return 0;
    }
    this.frames++;
    // the camera re-exposes when something enters: compare after matching the
    // brightness of what we still believe is background
    let sb = 0;
    let sg = 0;
    let cnt = 0;
    for (let i = 0; i < n; i++) if (!mask[i]) { sb += bg[i]; sg += gray[i]; cnt++; }
    const gain = cnt > n * 0.15 && sg > 1 ? Math.max(0.6, Math.min(1.6, sb / sg)) : 1;
    let covered = 0;
    for (let i = 0; i < n; i++) {
      const v = gray[i] * gain;
      const diff = Math.abs(v - bg[i]);
      const thr = 20 + bg[i] * 0.1;
      const on = mask[i] ? diff > thr * 0.6 : diff > thr;
      mask[i] = on ? 1 : 0;
      if (on) {
        covered++;
        age[i] += dt;
        // something that never leaves is part of the scene now
        if (age[i] > 7) { bg[i] = v; age[i] = 0; mask[i] = 0; }
      } else {
        age[i] = 0;
        bg[i] += (v - bg[i]) * Math.min(1, dt / 2.5);
      }
    }
    const raw = covered / n;
    this.value += (raw - this.value) * Math.min(1, dt / 0.09);
    return this.value;
  }
}
