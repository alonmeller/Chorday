// node tools/tests/theory.test.mjs
import assert from 'node:assert/strict';
import { makeKey, chordFor, STICK_MODS, voice, melodyNotes, SCALES, stickLegend } from '../../app/src/main/assets/www/js/theory.js';

const names = (key) => key.chords.map((c, d) => chordFor(key, d, null).name).join(' ');

// The seven chords of a few keys
assert.equal(names(makeKey(0, 'major')), 'C Dm Em F G Am Bdim');
assert.equal(names(makeKey(9, 'minor')), 'Am Bdim C Dm Em F G');
assert.equal(names(makeKey(7, 'major')), 'G Am Bm C D Em F#dim');
assert.equal(names(makeKey(10, 'major')), 'Bb Cm Dm Eb F Gm Adim');
assert.equal(names(makeKey(6, 'major')), 'F# G#m A#m B C# D#m E#dim');
assert.equal(names(makeKey(1, 'major')), 'Db Ebm Fm Gb Ab Bbm Cdim');
assert.equal(names(makeKey(1, 'minor')), 'C#m D#dim E F#m G#m A B');
assert.equal(names(makeKey(2, 'dorian')), 'Dm Em F G Am Bdim C');
assert.equal(names(makeKey(9, 'harmonic')), 'Am Bdim Caug Dm E F G#dim');

const C = makeKey(0, 'major');
const mod = (id) => STICK_MODS.find((m) => m.id === id);
// Stick: 7th
assert.equal(chordFor(C, 0, mod('7')).name, 'Cmaj7');
assert.equal(chordFor(C, 4, mod('7')).name, 'G7');
assert.equal(chordFor(C, 1, mod('7')).name, 'Dm7');
assert.equal(chordFor(C, 6, mod('7')).name, 'Bm7b5');
// Stick: 9th
assert.equal(chordFor(C, 0, mod('9')).name, 'Cmaj9');
assert.equal(chordFor(C, 4, mod('9')).name, 'G9');
assert.equal(chordFor(C, 5, mod('9')).name, 'Am9');
assert.equal(chordFor(C, 6, mod('9')).name, 'Bdim7');
assert.deepEqual(chordFor(C, 6, mod('9')).pcs, [11, 2, 5, 8]);
// Stick: sus, minor/major flip
assert.equal(chordFor(C, 0, mod('sus4')).name, 'Csus4');
assert.equal(chordFor(C, 0, mod('sus2')).name, 'Csus2');
assert.equal(chordFor(C, 4, mod('7sus')).name, 'G7sus4');
assert.equal(chordFor(C, 0, mod('flip')).name, 'Cm');
assert.equal(chordFor(C, 5, mod('flip')).name, 'A');
assert.deepEqual(chordFor(C, 5, mod('flip')).noteNames, ['A', 'C#', 'E']);
assert.equal(chordFor(C, 5, mod('flip7')).name, 'A7');
assert.equal(chordFor(C, 0, mod('flip7')).name, 'Cm7');
assert.equal(chordFor(C, 1, mod('flip9')).name, 'D9');
assert.equal(chordFor(C, 6, mod('flip')).name, 'Bm');
assert.equal(chordFor(C, 0, mod('flip')).numeral, 'i');
assert.equal(chordFor(C, 6, null).numeral, 'vii°');

// Every scale, every root, every direction: chords are well formed
for (const s of SCALES) {
  for (let r = 0; r < 12; r++) {
    const k = makeKey(r, s.id);
    assert.equal(k.names.length, 7);
    assert.equal(new Set(k.names.map((n) => n[0])).size, 7, `letters unique in ${k.label}`);
    for (let d = 0; d < 7; d++) {
      for (const m of [null, ...STICK_MODS]) {
        const c = chordFor(k, d, m);
        assert.ok(c.pcs.length >= 3 && c.pcs.length <= 5);
        assert.ok(c.name.length <= 9, c.name);
        const v = voice(c, 62);
        assert.ok(v.bass >= 36 && v.bass <= 47, `bass ${v.bass}`);
        assert.ok(v.upper.every((n) => n >= 56 && n <= 67), `upper ${v.upper}`);
        const mel = melodyNotes(k, c, 8, 0);
        assert.equal(mel.length, 8);
        assert.ok(mel[0].midi >= 64 && mel[7].midi <= 64 + 38, `melody range ${mel.map((n) => n.midi)}`);
      }
      for (let dir = 0; dir < 8; dir++) assert.ok(stickLegend(k, d, dir).length <= 6);
    }
  }
}

// Voicing keeps common tones still: C -> Am shares C and E
const vC = voice(chordFor(C, 0, null)).upper;
const vAm = voice(chordFor(C, 5, null)).upper;
assert.equal(vC.filter((n) => vAm.includes(n)).length, 2);

// Melody notes over C in C major are the pentatonic: no F, no B
const mel = melodyNotes(C, chordFor(C, 0, null)).map((n) => n.name).join(' ');
assert.equal(mel, 'C D E G A C D E');
const melG = melodyNotes(C, chordFor(C, 4, null)).map((n) => n.name).join(' ');
assert.equal(melG, 'D E F G A B D E');
const melA = melodyNotes(C, chordFor(C, 5, mod('flip'))).map((n) => n.name).join(' ');
assert.ok(melA.split(' ').includes('C#') && !melA.split(' ').includes('C'), melA);

console.log('theory: all tests passed');
