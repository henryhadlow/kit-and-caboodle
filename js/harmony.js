// Harmony engine: turns "home key + key pressed + extension level" into a chord,
// and a chord into playable notes. Pure functions, no browser APIs.
// Adapted from Notia, which has the full version.

export const mod = (n, m) => ((n % m) + m) % m;

const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

// How each of the twelve home keys is named on the selector.
export const TONIC_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const DEGREE_NAMES = ['1', '♭2', '2', '♭3', '3', '4', '♯4', '5', '♭6', '6', '♭7', '7'];

// Home keys whose signature is written in flats.
const FLAT_MAJOR = new Set([1, 3, 5, 8, 10]);
const FLAT_MINOR = new Set([0, 2, 3, 5, 7, 10]);

export function prefersFlats(tonic, minor) {
  return (minor ? FLAT_MINOR : FLAT_MAJOR).has(tonic);
}

export function noteName(pc, flats = true) {
  return (flats ? FLAT_NAMES : SHARP_NAMES)[mod(pc, 12)];
}

// Chord vocabulary: semitones above the root, in stacking order.
// The first 31 types, in this order, are the chord table shown in Nopia's own video.
export const NOPIA_TABLE = [
  'maj', 'maj7', 'maj9', 'maj13', 'maj7#11', 'maj9#11',
  'm', 'm#5', 'm6', 'm6maj7', 'm6/9', 'm6/11',
  'm7', 'm7b5', 'm7#5', 'm9', 'm11',
  '7', '9', '13', '7b9', '7#9', '7b9b13', '7#9b13', '9#11',
  'sus2', 'sus4', 'sus2/4', '7sus2', '7sus4', '7sus2/4',
];

export const CHORD_TYPES = {
  'maj': [0, 4, 7],
  'maj7': [0, 4, 7, 11],
  'maj9': [0, 4, 7, 11, 14],
  'maj13': [0, 4, 7, 11, 14, 21],
  'maj7#11': [0, 4, 7, 11, 18],
  'maj9#11': [0, 4, 7, 11, 14, 18],
  'm': [0, 3, 7],
  'm#5': [0, 3, 8],
  'm6': [0, 3, 7, 9],
  'm6maj7': [0, 3, 7, 9, 11],
  'm6/9': [0, 3, 7, 9, 14],
  'm6/11': [0, 3, 7, 9, 17],
  'm7': [0, 3, 7, 10],
  'm7b5': [0, 3, 6, 10],
  'm7#5': [0, 3, 8, 10],
  'm9': [0, 3, 7, 10, 14],
  'm11': [0, 3, 7, 10, 14, 17],
  '7': [0, 4, 7, 10],
  '9': [0, 4, 7, 10, 14],
  '13': [0, 4, 7, 10, 14, 21],
  '7b9': [0, 4, 7, 10, 13],
  '7#9': [0, 4, 7, 10, 15],
  '7b9b13': [0, 4, 7, 10, 13, 20],
  '7#9b13': [0, 4, 7, 10, 15, 20],
  '9#11': [0, 4, 7, 10, 14, 18],
  'sus2': [0, 2, 7],
  'sus4': [0, 5, 7],
  'sus2/4': [0, 2, 5, 7],
  '7sus2': [0, 2, 7, 10],
  '7sus4': [0, 5, 7, 10],
  '7sus2/4': [0, 2, 5, 7, 10],

  // Beyond the table: major sixths, bare fifths, diminished chords and full thirteenths.
  'x5': [0, 7],
  'xb5': [0, 6],
  'dim': [0, 3, 6],
  'dim7': [0, 3, 6, 9],
  'm7b5add11': [0, 3, 6, 10, 17],
  'm11b5': [0, 3, 6, 10, 14, 17],
  'm7b5b13': [0, 3, 6, 10, 17, 20],
  'm13': [0, 3, 7, 10, 14, 17, 21],
  'maj13#11': [0, 4, 7, 11, 14, 18, 21],
  '13#11': [0, 4, 7, 10, 14, 18, 21],
  '13sus4': [0, 5, 7, 10, 14, 21],
};

const TYPE_LABELS = { 'maj': '', 'x5': '5', 'xb5': '(♭5)', 'dim': '°', 'dim7': '°7', 'm7b5add11': 'm7♭5(11)' };

export function typeLabel(type) {
  if (type in TYPE_LABELS) return TYPE_LABELS[type];
  return type.replace(/b/g, '♭').replace(/#/g, '♯');
}

// The six positions of the extensions dial.
export const EXT_LABELS = ['5', '3', '7', '9', '11', '13'];
export const EXT_NAMES = ['fifths', 'triads', 'sevenths', 'ninths', 'elevenths', 'thirteenths'];

// What each chord family becomes at each dial position.
// A natural 11th clashes with a major third, so major chords take the sharp
// 11th there and plain dominants become the "11 chord" (7sus2/4).
export const LADDERS = {
  maj: ['x5', 'maj', 'maj7', 'maj9', 'maj9#11', 'maj13'],
  lyd: ['x5', 'maj', 'maj7', 'maj9', 'maj9#11', 'maj13#11'], // the sharp 11th is in the key
  lydB: ['x5', 'maj', 'maj7', 'maj7#11', 'maj9#11', 'maj13#11'], // borrowed, and its 9th is outside the key
  min: ['x5', 'm', 'm7', 'm9', 'm11', 'm13'],
  min6: ['x5', 'm', 'm6', 'm6/9', 'm6/11', 'm6maj7'], // a minor chord at rest, or the borrowed iv
  inv: ['m#5', 'm#5', 'm7#5', 'm7#5', 'm7#5', 'm7#5'], // a major chord with its third in the bass
  hdim: ['xb5', 'dim', 'm7b5', 'm7b5add11', 'm11b5', 'm7b5b13'],
  dim: ['xb5', 'dim', 'dim7', 'dim7', 'dim7', 'dim7'],
  domMaj: ['x5', 'maj', '7', '9', '7sus2/4', '13'], // resolves to a major chord
  domMin: ['x5', 'maj', '7', '7b9', '7#9', '7b9b13'], // resolves to a minor chord
  domAlt: ['x5', 'maj', '7', '7#9', '7#9b13', '7b9b13'],
  domLyd: ['x5', 'maj', '7', '9', '9#11', '13#11'], // tritone substitutes and backdoor dominants
  sus: ['x5', 'sus4', '7sus4', '7sus2/4', '7sus2/4', '13sus4'],
  sus2: ['x5', 'sus2', 'sus2/4', '7sus2', '7sus2/4', '13sus4'],
};

// Harmonic function, used for colour and the readout.
export const FUNCTIONS = {
  T: 'tonic',
  S: 'subdominant',
  D: 'dominant',
  A: 'secondary dominant',
  B: 'borrowed',
  X: 'chromatic',
};

// One row per chromatic degree above the home note: [primary, alternate].
//   r  root, in semitones above the home note
//   f  chord family (see LADDERS)
//   n  roman numeral
//   fn harmonic function (see FUNCTIONS)
//   third: the degree itself is the chord's major third, so the alternate bass
//          note is that third (a chromatic walk-up) instead of the fifth.
const c = (r, f, n, fn, extra) => ({ r, f, n, fn, ...extra });

const MAJOR = [
  [c(0, 'maj', 'I', 'T'), c(0, 'domMaj', 'V/IV', 'A', { to: 'IV' })],
  [c(9, 'domMin', 'V/ii', 'A', { to: 'ii', third: true }), c(1, 'domLyd', '♭II7', 'X', { to: 'I' })],
  [c(2, 'min', 'ii', 'S'), c(2, 'sus2', 'IIsus', 'S')],
  [c(11, 'domAlt', 'V/iii', 'A', { to: 'iii', third: true }), c(3, 'lyd', '♭III', 'B')],
  [c(4, 'min', 'iii', 'T'), c(4, 'inv', 'I⁶', 'T')],
  [c(5, 'lyd', 'IV', 'S'), c(5, 'min6', 'iv', 'B')],
  [c(2, 'domMaj', 'V/V', 'A', { to: 'V', third: true }), c(6, 'dim', '♯iv°7', 'X', { to: 'V' })],
  [c(7, 'domMaj', 'V', 'D'), c(7, 'sus', 'Vsus', 'D')],
  [c(4, 'domMin', 'V/vi', 'A', { to: 'vi', third: true }), c(8, 'lydB', '♭VI', 'B')],
  [c(9, 'min', 'vi', 'T'), c(9, 'inv', 'IV⁶', 'S')],
  [c(10, 'lyd', '♭VII', 'B'), c(10, 'domLyd', '♭VII7', 'B', { to: 'I' })],
  [c(11, 'hdim', 'viiø', 'D'), c(11, 'inv', 'V⁶', 'D')],
];

const MINOR = [
  [c(0, 'min', 'i', 'T'), c(0, 'min6', 'i6', 'T')],
  [c(1, 'lyd', '♭II', 'S'), c(1, 'domLyd', '♭II7', 'X', { to: 'i' })],
  [c(2, 'hdim', 'iiø', 'S'), c(2, 'domMaj', 'V/V', 'A', { to: 'V' })],
  [c(3, 'maj', '♭III', 'T'), c(3, 'domMaj', 'V/♭VI', 'A', { to: '♭VI' })],
  [c(0, 'domAlt', 'V/iv', 'A', { to: 'iv', third: true }), c(0, 'maj', 'I', 'B', { third: true })],
  [c(5, 'min', 'iv', 'S'), c(5, 'domMaj', 'IV7', 'B')],
  [c(2, 'domMaj', 'V/V', 'A', { to: 'V', third: true }), c(6, 'dim', '♯iv°7', 'X', { to: 'V' })],
  [c(7, 'domMin', 'V', 'D'), c(7, 'min', 'v', 'D')],
  [c(8, 'lyd', '♭VI', 'S'), c(8, 'domLyd', '♭VI7', 'X', { to: 'V' })],
  [c(9, 'hdim', 'viø', 'X'), c(9, 'inv', 'IV⁶', 'B')],
  [c(10, 'domMaj', '♭VII', 'D', { to: '♭III' }), c(10, 'sus', '♭VIIsus', 'D')],
  [c(11, 'dim', 'vii°7', 'D'), c(11, 'inv', 'V⁶', 'D')],
];

export function degreeTable(minor) {
  return minor ? MINOR : MAJOR;
}

// Which chromatic degree a physical key stands for.
//   static: the leftmost key is always the home chord (like a capo).
//   real:   each key is its own note, so the home chord sits on the home note.
export function degreeForKey(key, tonic, layout) {
  return layout === 'real' ? mod(key - tonic, 12) : mod(key, 12);
}

// The chord a key plays.
//   settings: { tonic 0-11, minor bool, layout 'static'|'real' }
//   options:  { level 0-5 (dial position), alt bool (Shift) }
export function chordFor(settings, key, { level = 1, alt = false } = {}) {
  const { tonic, minor, layout } = settings;
  const degree = degreeForKey(key, tonic, layout);
  const lvl = Math.max(0, Math.min(EXT_LABELS.length - 1, Math.round(level)));
  const entry = degreeTable(minor)[degree][alt ? 1 : 0];
  const type = LADDERS[entry.f][lvl];
  const intervals = CHORD_TYPES[type];
  const root = mod(tonic + entry.r, 12);

  // Flat degrees are spelled flat, sharpened ones sharp, the rest follow the key.
  const flats = entry.n.includes('♭') ? true : entry.n.includes('♯') ? false : prefersFlats(tonic, minor);
  const rootName = noteName(root, flats);

  const fifth = intervals.includes(7) ? 7 : intervals.includes(6) ? 6 : intervals.includes(8) ? 8 : 7;
  const third = intervals.includes(4) ? 4 : intervals.includes(3) ? 3 : null;
  const altInterval = entry.third && third !== null ? third : fifth;

  return {
    key,
    degree,
    alt,
    level: lvl,
    root,
    rootName,
    type,
    family: entry.f,
    intervals,
    symbol: rootName + typeLabel(type),
    // A minor chord with a sharp fifth is a major chord over its third: Em♯5 is C/E.
    alias: entry.f === 'inv' ? `${noteName(root + 8, flats)}${type === 'm7#5' ? 'add9' : ''}/${rootName}` : null,
    roman: entry.n,
    fn: entry.fn,
    fnName: FUNCTIONS[entry.fn],
    to: entry.to || null,
    pcs: intervals.map((i) => mod(root + i, 12)),
    noteNames: intervals.map((i) => noteName(root + i, flats)),
    bassAltInterval: altInterval,
  };
}

// Which chord tones a keyboard player would actually put down.
// Big chords lose the perfect fifth, and a 13th chord loses its natural 11th.
// Rootless: chords of four notes or more leave the root to the bass, the way
// a jazz pianist's left hand does (a ninth chord becomes 3 5 7 9).
export function voicingIntervals(intervals, rootless = false) {
  let t = [...intervals];
  if (rootless && t.length >= 4) t = t.filter((x) => x !== 0);
  if (t.length >= 5) t = t.filter((x) => x !== 7);
  if (t.length >= 6 && t.includes(21) && t.includes(17)) t = t.filter((x) => x !== 17);
  return t;
}

// Place a chord around a centre pitch. Every note lands in the octave around
// the centre, so changing chord or home key picks the nearest inversion instead
// of jumping the whole shape up or down.
//   spread: 'close' | 'open' (drop 2) | 'wide' (drop 2 and 4) | 'rootless' (close, no root)
export function voiceChord(chord, { centre = 60, spread = 'open' } = {}) {
  const lo = Math.round(centre) - 6;
  const rootless = spread === 'rootless';
  const pcs = [...new Set(voicingIntervals(chord.intervals, rootless).map((i) => mod(chord.root + i, 12)))];
  const notes = pcs.map((pc) => lo + mod(pc - lo, 12)).sort((a, b) => a - b);
  const n = notes.length;
  if (spread !== 'close' && !rootless && n >= 3) {
    if (n === 3) {
      if (spread === 'open') notes[1] -= 12;
      else notes[0] -= 12;
    } else {
      notes[n - 2] -= 12;
      if (spread === 'wide') notes[n - 4] -= 12;
    }
  }
  return notes.sort((a, b) => a - b);
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];

// ---- lead: which notes fit over a chord ----------------------------------

// The scale a chord implies when it steps outside the home key, counted from
// the chord's root.
const FAMILY_SCALES = {
  maj: [0, 2, 4, 5, 7, 9, 11],
  lyd: [0, 2, 4, 6, 7, 9, 11],
  lydB: [0, 2, 4, 6, 7, 9, 11],
  min: [0, 2, 3, 5, 7, 9, 10], // dorian
  min6: [0, 2, 3, 5, 7, 9, 11], // melodic minor
  inv: [0, 1, 3, 5, 7, 8, 10], // the major scale of the chord it stands for
  hdim: [0, 2, 3, 5, 6, 8, 10],
  dim: [0, 2, 3, 5, 6, 8, 9, 11],
  domMaj: [0, 2, 4, 5, 7, 9, 10], // mixolydian
  domMin: [0, 1, 4, 5, 7, 8, 10], // the harmonic minor of the chord it leads to
  domAlt: [0, 1, 3, 4, 6, 8, 10],
  domLyd: [0, 2, 4, 6, 7, 9, 10],
  sus: [0, 2, 5, 7, 9, 10],
  sus2: [0, 2, 5, 7, 9, 10],
};

// Pitch classes that sound right over a chord. A chord that belongs to the
// home key takes the home scale. Any other takes its own scale, which always
// holds every chord tone and nothing a semitone away from one it had to add.
export function scaleFor(chord, { tonic, minor }) {
  const home = (minor ? MINOR_SCALE : MAJOR_SCALE).map((i) => mod(tonic + i, 12));
  if (!chord || chord.pcs.every((pc) => home.includes(pc))) return home;
  let scale = FAMILY_SCALES[chord.family].map((i) => mod(chord.root + i, 12));
  for (const pc of chord.pcs) {
    if (scale.includes(pc)) continue;
    scale = scale.filter((s) => chord.pcs.includes(s) || (mod(s - pc, 12) !== 1 && mod(pc - s, 12) !== 1));
    scale.push(pc);
  }
  return scale;
}

// Move a played note to the nearest one that fits the chord (the lower one on a tie).
export function snapNote(note, chord, settings) {
  const pcs = scaleFor(chord, settings);
  for (let d = 0; d <= 6; d++) {
    if (pcs.includes(mod(note - d, 12))) return note - d;
    if (pcs.includes(mod(note + d, 12))) return note + d;
  }
  return note;
}

// Bass register: the root lands between E1 and D♯2.
export function bassNote(pc) {
  return 28 + mod(pc - 28, 12);
}

export function bassNotes(chord) {
  const root = bassNote(chord.root);
  return { root, alt: root + chord.bassAltInterval };
}

export function sameChord(a, b) {
  return !!a && !!b && a.root === b.root && a.type === b.type;
}

export function midiNoteName(n, flats = true) {
  return noteName(n, flats) + (Math.floor(n / 12) - 1);
}
