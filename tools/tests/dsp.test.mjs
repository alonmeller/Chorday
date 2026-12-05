// node tools/tests/dsp.test.mjs
import assert from 'node:assert/strict';
import { detectPitch, freqToMidi, decimate2, rankKeys, chromaOf, harmonize, Coverage } from '../../app/src/main/assets/www/js/dsp.js';

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

// --- pitch: a voice-like tone with noise, at 48k decimated to 24k
function voice(f, n, sr, noise = 0.02) {
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    b[i] = 0.3 * Math.sin(2 * Math.PI * f * t) + 0.15 * Math.sin(2 * Math.PI * 2 * f * t + 1) + 0.08 * Math.sin(2 * Math.PI * 3 * f * t + 2) + noise * (rnd() * 2 - 1);
  }
  return b;
}
for (const f of [98, 146.8, 220, 329.6, 440, 587.3]) {
  const p = detectPitch(decimate2(voice(f, 2048, 48000)), 24000);
  assert.ok(p, `pitch found at ${f}`);
  assert.ok(Math.abs(freqToMidi(p.freq) - freqToMidi(f)) < 0.15, `pitch ${f} -> ${p.freq.toFixed(1)}`);
}
assert.equal(detectPitch(new Float32Array(1024).map(() => (rnd() * 2 - 1) * 0.001), 24000), null, 'silence');
const noiseOnly = detectPitch(new Float32Array(1024).map(() => (rnd() * 2 - 1) * 0.3), 24000);
assert.ok(!noiseOnly || noiseOnly.clarity < 0.75, 'noise is not a clear pitch');

// --- hummed tune -> chords: Twinkle Twinkle, hummed 30 cents sharp in D
function hum(notes, key = 62, cents = 30, frame = 0.03) {
  const track = [];
  let t = 0;
  for (const [deg, dur] of notes) {
    const steps = Math.round(dur / frame);
    for (let i = 0; i < steps; i++) {
      const gap = i >= steps - 2; // a breath between notes
      const scoop = i === 0 ? -0.8 : 0;
      const vib = 0.12 * Math.sin(2 * Math.PI * 5.5 * t);
      track.push({ t, midi: gap ? 0 : key + deg + cents / 100 + scoop + vib });
      t += frame;
    }
  }
  return track;
}
const q = 0.5;
const twinkle = [[0, q], [0, q], [7, q], [7, q], [9, q], [9, q], [7, 2 * q], [5, q], [5, q], [4, q], [4, q], [2, q], [2, q], [0, 2 * q]];
const h = harmonize(hum(twinkle));
assert.ok(h, 'harmonize returned something');
assert.equal(h.root, 2, 'key root D');
assert.equal(h.minor, false, 'major');
assert.ok(Math.abs(h.tuning - 0.3) < 0.08, `tuning ${h.tuning}`);
assert.deepEqual(h.chords.map((c) => c.degree), [0, 3, 0, 3, 0, 4, 0], `chords ${h.chords.map((c) => c.degree)}`);

// a minor tune: A minor, la-ti-do-ti-la, mi-mi, re-do-ti-la
const minorTune = [[0, q], [2, q], [3, q], [2, q], [0, 2 * q], [7, q], [7, q], [5, q], [3, q], [2, q], [0, 3 * q]];
const hm = harmonize(hum(minorTune, 57, -20));
assert.equal(hm.root, 9, `minor key root ${hm.root}`);
assert.equal(hm.minor, true, 'minor');
assert.equal(hm.chords[0].degree, 0);
assert.equal(harmonize(hum([[0, 0.2]])), null, 'too short');

// --- key of music in the room: G D Em C played with rich tones + a noisy beat
function chordAudio(chords, sr = 48000, secs = 1) {
  const n = Math.floor(sr * secs * chords.length);
  const b = new Float32Array(n);
  chords.forEach((notes, ci) => {
    for (const m of notes) {
      const f = mtof(m);
      for (let i = 0; i < sr * secs; i++) {
        const t = i / sr;
        const env = Math.exp(-t * 1.5);
        let v = 0;
        for (let hh = 1; hh <= 6; hh++) v += Math.sin(2 * Math.PI * f * hh * t) / hh;
        b[ci * sr * secs + i] += 0.07 * env * v;
      }
    }
    for (let i = 0; i < 2400; i++) b[ci * sr * secs + i] += 0.2 * (rnd() * 2 - 1) * Math.exp(-i / 500); // a drum hit
  });
  return b;
}
function keyOf(audio, sr = 48000) {
  const acc = new Float32Array(12);
  for (let pos = 0; pos + 8192 <= audio.length; pos += 4800) {
    const c = chromaOf(audio.subarray(pos, pos + 8192), sr);
    if (c) for (let i = 0; i < 12; i++) acc[i] += c[i];
  }
  return rankKeys(acc);
}
const G = [43, 55, 59, 62, 67];
const D = [50, 57, 62, 66];
const Em = [40, 52, 59, 64, 67];
const Cc = [48, 55, 60, 64];
let ranked = keyOf(chordAudio([G, D, Em, Cc, G, D, Em, Cc]));
assert.deepEqual([ranked[0].root, ranked[0].minor], [7, false], `G major expected, got ${JSON.stringify(ranked.slice(0, 3))}`);
// A minor: Am F C G ... ending Am E Am
const Am = [45, 57, 60, 64];
const F = [41, 53, 57, 60];
const E = [40, 52, 56, 59, 64];
ranked = keyOf(chordAudio([Am, F, Am, E, Am, F, E, Am]));
assert.deepEqual([ranked[0].root, ranked[0].minor], [9, true], `A minor expected, got ${JSON.stringify(ranked.slice(0, 3))}`);
assert.equal(chromaOf(new Float32Array(8192), 48000), null, 'silence gives no chroma');

// --- hand over the camera
const cov = new Coverage(32, 24);
const scene = new Float32Array(32 * 24).map((_, i) => 90 + 60 * Math.sin(i / 17) + 20 * Math.sin(i / 3));
const withNoise = (img) => img.map((v) => v + (rnd() - 0.5) * 6);
for (let i = 0; i < 20; i++) cov.push(withNoise(scene));
assert.ok(cov.value < 0.03, `empty scene reads empty (${cov.value})`);
const hand = (rows) => {
  const img = Float32Array.from(scene);
  for (let r = 0; r < rows; r++) for (let c = 0; c < 32; c++) img[r * 32 + c] = 30; // a dark hand covering the top rows
  return img.map((v) => v * 1.15); // and the camera brightens the picture
};
for (let i = 0; i < 20; i++) cov.push(withNoise(hand(12)));
const half = cov.value;
assert.ok(half > 0.3 && half < 0.6, `half covered reads about half (${half})`);
for (let i = 0; i < 20; i++) cov.push(withNoise(hand(22)));
assert.ok(cov.value > half + 0.2, `more covered reads higher (${cov.value})`);
for (let i = 0; i < 30; i++) cov.push(withNoise(scene));
assert.ok(cov.value < 0.05, `hand gone (${cov.value})`);

console.log('dsp: all tests passed');
