// theory.js — keys, scales, the seven chords of a key, thumb-stick modifiers,
// voicings and the melody notes that fit a chord. No audio, no DOM.

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const PREFERRED_ROOT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const SCALES = [
  { id: 'major', name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'minor', name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'dorian', name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'mixolydian', name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
  { id: 'lydian', name: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
  { id: 'phrygian', name: 'Phrygian', steps: [0, 1, 3, 5, 7, 8, 10] },
  { id: 'harmonic', name: 'Harm minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  { id: 'melodic', name: 'Mel minor', steps: [0, 2, 3, 5, 7, 9, 11] },
  { id: 'locrian', name: 'Locrian', steps: [0, 1, 3, 5, 6, 8, 10] },
];

export function scaleById(id) {
  return SCALES.find((s) => s.id === id) || SCALES[0];
}

const mod12 = (n) => ((n % 12) + 12) % 12;

function parseName(name) {
  const letter = LETTERS.indexOf(name[0]);
  let acc = 0;
  for (const ch of name.slice(1)) acc += ch === '#' ? 1 : ch === 'b' ? -1 : 0;
  return { letter, acc, pc: mod12(LETTER_PC[letter] + acc) };
}

function accStr(n) {
  return n > 0 ? '#'.repeat(n) : 'b'.repeat(-n);
}

// Name the pitch `semis` above `rootName`, using the letter `letterOffset` steps up.
function spellFromRoot(rootName, semis, letterOffset) {
  const r = parseName(rootName);
  const li = (r.letter + letterOffset) % 7;
  const pc = mod12(r.pc + semis);
  const diff = mod12(pc - LETTER_PC[li] + 6) - 6;
  return LETTERS[li] + accStr(diff);
}

function spellScale(rootName, steps) {
  return steps.map((s, i) => spellFromRoot(rootName, s, i));
}

function spellingCost(names) {
  let cost = 0;
  for (const n of names) {
    const a = n.length - 1;
    cost += a + (a > 1 ? 4 : 0);
  }
  return cost;
}

function rootCandidates(pc) {
  const out = [];
  const nat = LETTER_PC.indexOf(pc);
  if (nat >= 0) out.push(LETTERS[nat]);
  const below = LETTER_PC.indexOf(mod12(pc - 1));
  if (below >= 0) out.push(LETTERS[below] + '#');
  const above = LETTER_PC.indexOf(mod12(pc + 1));
  if (above >= 0) out.push(LETTERS[above] + 'b');
  return out;
}

function bestRootName(pc, steps) {
  let best = null;
  let bestCost = Infinity;
  for (const cand of rootCandidates(pc)) {
    let cost = spellingCost(spellScale(cand, steps));
    if (cand === PREFERRED_ROOT[pc]) cost -= 0.5;
    if (cost < bestCost) {
      bestCost = cost;
      best = cand;
    }
  }
  return best;
}

const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

function qualityOf(third, fifth) {
  if (third === 4 && fifth === 7) return 'maj';
  if (third === 3 && fifth === 7) return 'min';
  if (third === 3 && fifth === 6) return 'dim';
  if (third === 4 && fifth === 8) return 'aug';
  return third >= 4 ? 'maj' : 'min';
}

function numeralFor(degree, quality) {
  const n = NUMERALS[degree];
  if (quality === 'min') return n.toLowerCase();
  if (quality === 'dim') return n.toLowerCase() + '°';
  if (quality === 'aug') return n + '+';
  return n;
}

// A key = root pitch class + scale. Holds the seven diatonic triads.
export function makeKey(rootPc, scaleId) {
  const scale = scaleById(scaleId);
  const rootName = bestRootName(mod12(rootPc), scale.steps);
  const names = spellScale(rootName, scale.steps);
  const pcs = scale.steps.map((s) => mod12(rootPc + s));
  const chords = [];
  for (let d = 0; d < 7; d++) {
    const at = (k) => scale.steps[(d + k) % 7] + ((d + k) >= 7 ? 12 : 0);
    const third = at(2) - at(0);
    const fifth = at(4) - at(0);
    const seventh = at(6) - at(0);
    const quality = qualityOf(third, fifth);
    chords.push({
      degree: d,
      rootPc: pcs[d],
      rootName: names[d],
      quality,
      third,
      fifth,
      seventh,
      numeral: numeralFor(d, quality),
    });
  }
  return { rootPc: mod12(rootPc), rootName, scale, names, pcs, chords, label: `${rootName} ${scale.name}` };
}

// Thumb-stick directions, clockwise from north. null = stick at rest.
export const STICK_MODS = [
  { id: 'flip', flip: true },
  { id: 'flip7', flip: true, ext: 7 },
  { id: '7', ext: 7 },
  { id: '7sus', ext: 7, sus: 4 },
  { id: 'sus4', sus: 4 },
  { id: 'sus2', sus: 2 },
  { id: '9', ext: 9 },
  { id: 'flip9', flip: true, ext: 9 },
];

const FLIP = { maj: 'min', min: 'maj', dim: 'min', aug: 'maj' };
const THIRD = { maj: 4, min: 3, dim: 3, aug: 4 };
const FIFTH = { maj: 7, min: 7, dim: 6, aug: 8 };

function suffixFor(quality, sus, ext, seventh) {
  if (sus) {
    if (ext === 9) return sus === 4 ? '9sus4' : '7sus2';
    if (ext === 7) return sus === 4 ? '7sus4' : '7sus2';
    return sus === 4 ? 'sus4' : 'sus2';
  }
  if (!ext) return { maj: '', min: 'm', dim: 'dim', aug: 'aug' }[quality];
  if (quality === 'dim' && seventh === 9) return 'dim7';
  const n = ext === 9 ? '9' : '7';
  if (quality === 'maj') return seventh === 11 ? 'maj' + n : n;
  if (quality === 'min') return seventh === 11 ? 'mM' + n : 'm' + n;
  if (quality === 'dim') return seventh === 9 ? 'dim' + n : 'm' + n + 'b5';
  return seventh === 11 ? 'maj' + n + '#5' : n + '#5';
}

// Build the chord for a key degree with an optional stick modifier.
export function chordFor(key, degree, mod) {
  const base = key.chords[degree];
  const m = mod || {};
  const quality = m.flip ? FLIP[base.quality] : base.quality;
  let third = THIRD[quality];
  let fifth = FIFTH[quality];
  let thirdLetter = 2;
  if (m.sus === 4) { third = 5; fifth = 7; thirdLetter = 3; }
  if (m.sus === 2) { third = 2; fifth = 7; thirdLetter = 1; }
  const intervals = [0, third, fifth];
  const letters = [0, thirdLetter, 4];
  let seventh = 0;
  if (m.ext) {
    seventh = m.flip || m.sus ? 10 : base.seventh;
    // On a diminished triad the "9" direction gives the full diminished seventh.
    const dim7 = quality === 'dim' && m.ext === 9 && !m.sus;
    if (dim7) seventh = 9;
    intervals.push(seventh);
    letters.push(6);
    if (m.ext === 9 && m.sus !== 2 && !dim7) {
      intervals.push(14);
      letters.push(1);
    }
  }
  const suffix = suffixFor(quality, m.sus || 0, m.ext || 0, seventh);
  const pcs = intervals.map((i) => mod12(base.rootPc + i));
  const noteNames = intervals.map((i, k) => spellFromRoot(base.rootName, i % 12, letters[k]));
  return {
    degree,
    modId: m.id || null,
    rootPc: base.rootPc,
    rootName: base.rootName,
    quality,
    intervals,
    pcs,
    noteNames,
    suffix,
    name: base.rootName + suffix,
    numeral: m.flip ? numeralFor(degree, quality) : base.numeral,
  };
}

// What a stick direction will do to this chord — short legend for the ring.
export function stickLegend(key, degree, dir) {
  const base = key.chords[degree];
  const m = STICK_MODS[dir];
  const q = m.flip ? FLIP[base.quality] : base.quality;
  if (m.id === 'flip') return q === 'maj' ? 'maj' : 'min';
  return chordFor(key, degree, m).suffix || 'maj';
}

// Close voicing around `center`: every chord tone sits within half an octave of it,
// which keeps common tones in place from one chord to the next. Bass = root, low.
export function voice(chord, center = 62) {
  const upperPcs = chord.pcs.length >= 5 ? chord.pcs.slice(1) : chord.pcs.slice();
  const upper = [];
  for (const pc of upperPcs) {
    const d = mod12(pc - center + 6) - 6;
    const midi = center + d;
    if (!upper.includes(midi)) upper.push(midi);
  }
  upper.sort((a, b) => a - b);
  const bassBase = center - 26;
  const bass = bassBase + mod12(chord.rootPc - bassBase);
  return { bass, upper };
}

// Melody notes that fit a chord: its own tones plus the scale tones that do not
// rub against them (nothing a semitone away from a chord tone).
export function melodyNotes(key, chord, count = 8, octave = 0) {
  const chordSet = new Set(chord.pcs);
  const fit = new Map();
  chord.pcs.forEach((pc, i) => fit.set(pc, chord.noteNames[i]));
  key.pcs.forEach((pc, i) => {
    if (chordSet.has(pc)) return;
    if (chordSet.has(mod12(pc - 1)) || chordSet.has(mod12(pc + 1))) return;
    fit.set(pc, key.names[i]);
  });
  const base = 64 + mod12(key.rootPc - 64) + 12 * octave; // tonic between E4 and D#5
  const out = [];
  for (let midi = base; out.length < count && midi < base + 48; midi++) {
    const pc = mod12(midi);
    if (fit.has(pc)) out.push({ midi, name: fit.get(pc), chordTone: chordSet.has(pc) });
  }
  return out;
}

export function midiToFreq(midi, a4 = 440) {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

export function midiName(midi) {
  return PREFERRED_ROOT[mod12(midi)] + (Math.floor(midi / 12) - 1);
}

export const ROOT_NAMES = PREFERRED_ROOT;
export { mod12 };
