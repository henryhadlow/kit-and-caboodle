// The songbook. Every progression is a common, generic one, and the titles are
// made up. A bar holds one chord, or two with a space between them.

import { CHORD_TYPES, mod, noteName, typeLabel } from './harmony.js';

const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const TYPES = { '': 'maj', m: 'm', 7: '7', m7: 'm7', maj7: 'maj7', 9: '9', m9: 'm9', 6: 'maj', sus4: 'sus4', sus2: 'sus2', '7sus4': '7sus4', 5: 'x5', dim: 'dim' };
const FAMILY = { maj: 'maj', maj7: 'maj', m: 'min', m7: 'min', m9: 'min', 7: 'domMaj', 9: 'domMaj', sus4: 'sus', '7sus4': 'sus', sus2: 'sus2', x5: 'maj', dim: 'dim' };

// "F#m7" -> a chord like the ones harmony.js makes.
export function chordNamed(name) {
  const m = /^([A-G])([#b]?)(.*)$/.exec(name);
  const type = m && TYPES[m[3]];
  if (!type) throw new Error(`Unknown chord ${name}`);
  const root = mod(LETTERS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0), 12);
  const flats = m[2] !== '#';
  const intervals = CHORD_TYPES[type];
  return {
    root, type, intervals, family: FAMILY[type],
    rootName: noteName(root, flats),
    symbol: noteName(root, flats) + typeLabel(type),
    pcs: intervals.map((i) => mod(root + i, 12)),
    bassAltInterval: 7,
  };
}

const part = (text) => text.split('|').map((bar) => bar.trim().split(/\s+/).map(chordNamed));

const song = (o) => ({ ...o, verse: part(o.verse), chorus: part(o.chorus) });

export const SONGS = [
  song({
    id: 'garage', title: 'Garage Door', kind: 'Rock', style: 'rock', tonic: 9, minor: false, bpm: 112, beat: 'rockTwo',
    verse: 'A | G | D | A', chorus: 'D | A | E | E',
  }),
  song({
    id: 'busstop', title: 'Bus Stop Sunshine', kind: 'Pop', style: 'pop', tonic: 0, minor: false, bpm: 104, beat: 'basicRock',
    verse: 'C | G | Am | F', chorus: 'F | G | C | Am',
  }),
  song({
    id: 'boots', title: 'Big Boots', kind: 'Stomp', style: 'stomp', tonic: 4, minor: true, bpm: 84, beat: 'stomp',
    verse: 'Em | Em | G | A', chorus: 'C | G | D | Em',
  }),
  song({
    id: 'socks', title: 'Odd Socks', kind: 'Funk', style: 'funk', tonic: 4, minor: true, bpm: 100, beat: 'funk',
    verse: 'Em7 | Em7 | A7 | A7', chorus: 'Cmaj7 | D | Em7 | Em7',
  }),
  song({
    id: 'biscuit', title: 'Slow Biscuit', kind: 'Reggae', style: 'reggae', tonic: 0, minor: false, bpm: 78, beat: 'oneDrop',
    verse: 'C | F | C | G', chorus: 'F | G | Em | Am',
  }),
  song({
    id: 'monday', title: 'Monday Again', kind: 'Blues', style: 'blues', tonic: 9, minor: false, bpm: 96, beat: 'shuffle', keepPlace: true,
    verse: 'A7 | D7 | A7 | A7 | D7 | D7 | A7 | A7 | E7 | D7 | A7 | E7', chorus: 'A7 | D7 | A7 | A7 | D7 | D7 | A7 | A7 | E7 | D7 | A7 | E7',
  }),
  song({
    id: 'kitchen', title: 'Kitchen Disco', kind: 'Dance', style: 'disco', tonic: 9, minor: true, bpm: 118, beat: 'fourFloor',
    verse: 'Am | F | C | G', chorus: 'Dm7 | G | Cmaj7 | Am7',
  }),
  song({
    id: 'nightbus', title: 'Night Bus', kind: 'Slow song', style: 'ballad', tonic: 2, minor: false, bpm: 72, beat: 'basicRock',
    verse: 'D | A | Bm | G', chorus: 'G | A | Bm | A',
  }),
];

export function chordInSong(s, section, bar, half = 0) {
  const bars = s[section];
  const chords = bars[mod(bar, bars.length)];
  return chords[half && chords.length > 1 ? 1 : 0];
}
