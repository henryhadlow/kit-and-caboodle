import test from 'node:test';
import assert from 'node:assert/strict';
import { Kit, Lesson, LESSON, GM } from '../js/kit.js';
import { guessRole } from '../js/devices.js';
import { Midi, TARGETS, defaultMap } from '../js/midi.js';
import { Band } from '../js/band.js';
import { perform } from '../js/drummer.js';

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const KIT = { name: 'Nitro Mesh', maker: 'Alesis' };
const LAB = { name: 'Minilab3 MIDI', maker: 'Arturia' };
const CABLE = { name: 'USB MIDI Interface', maker: '' };
function rig(storage = store()) {
  const log = { drums: [], chords: [], lead: [], controls: [], unknown: [], lesson: [] };
  const midi = new Midi({
    drum: (d, v, t) => log.drums.push([d, v, t]), chord: (k, down) => log.chords.push([k, down]),
    lead: (n, v, down) => log.lead.push([n, down]), control: (t, v, p) => log.controls.push([t, p]),
    unknown: (n) => log.unknown.push(n), lesson: (r, d) => log.lesson.push([r, d]),
  }, storage);
  return { midi, log };
}

test('General MIDI notes work on any channel', () => {
  const { midi, log } = rig();
  let t = 1;
  for (const ch of [0, 3, 9]) for (const note of [36, 38, 42, 46, 51, 49, 48]) midi.receive(KIT, [0x90 | ch, note, 100], (t += 0.3));
  assert.deepEqual(log.drums.slice(0, 7).map((d) => d[0]), ['kick', 'snare', 'hat', 'hatOpen', 'ride', 'crash', 'tom1']);
  assert.equal(log.drums.length, 21);
});

test('rims, edges and unknown pads all count for something', () => {
  const kit = new Kit();
  assert.equal(kit.drumFor(40), 'snare');
  assert.equal(kit.drumFor(26), 'hatOpen');
  assert.equal(kit.drumFor(99), 'perc');
  assert.ok(Object.keys(GM).length > 20);
});

test('double triggers and head plus rim count once', () => {
  const kit = new Kit();
  assert.ok(kit.strike(38, 0.8, 1));
  assert.equal(kit.strike(38, 0.7, 1.02), null);
  assert.equal(kit.strike(40, 0.6, 1.03), null); // the rim of the same drum
  assert.equal(kit.strike(38, 0.2, 1.08), null); // a faint bounce
  assert.ok(kit.strike(38, 0.7, 1.09)); // a real fast stroke
  assert.ok(kit.strike(36, 0.8, 2));
  assert.equal(kit.strike(48, 0.05, 2.005), null); // the stand shaking
  assert.ok(kit.strike(42, 0.5, 2.006)); // hat and kick together are both real
});

test('the hi-hat pedal opens a hat that only has one note', () => {
  const kit = new Kit({ 8: 'hat', 36: 'kick' });
  assert.equal(kit.receive([0x90, 8, 90], 1).drum, 'hat');
  assert.equal(kit.receive([0xb0, 4, 0], 1.2), null);
  assert.equal(kit.receive([0x90, 8, 90], 1.5).drum, 'hatOpen');
  kit.receive([0xb0, 4, 127], 1.7);
  assert.equal(kit.receive([0x90, 8, 90], 2).drum, 'hat');
});

test('a kit with two hat notes ignores where the pedal is', () => {
  const kit = new Kit();
  kit.receive([0xb0, 4, 0], 1);
  assert.equal(kit.receive([0x99, 42, 90], 1.5).drum, 'hat');
});

test('devices are told apart by name', () => {
  for (const [name, maker] of [['TD-17', 'Roland'], ['Nitro Mesh', 'Alesis'], ['DTX402', 'Yamaha'], ['Digital Drums', ''], ['e-Drum Module', '']]) assert.equal(guessRole(name, maker), 'drums', name);
  for (const [name, maker] of [['Minilab3 MIDI', 'Arturia'], ['MiniLab 37', 'Arturia'], ['MPK mini 3', 'Akai'], ['Launchkey Mini', 'Novation'], ['Digital Piano', 'Roland']]) assert.equal(guessRole(name, maker), 'keys', name);
  assert.equal(guessRole('Minilab3 DIN THRU', 'Arturia'), 'off');
  assert.equal(guessRole('USB MIDI Interface'), 'unknown');
});

test('a keyboard can never play the drums, not even its pads', () => {
  const { midi, log } = rig();
  for (let n = 30; n < 80; n++) for (const ch of [0, 9]) { midi.receive(LAB, [0x90 | ch, n, 100], n); midi.receive(LAB, [0x80 | ch, n, 0], n + 0.1); }
  assert.equal(log.drums.length, 0);
  assert.ok(log.chords.length && log.lead.length && log.controls.length);
  assert.equal(midi.held.size, 0);
});

test('a kit can never play chords or press buttons', () => {
  const { midi, log } = rig();
  for (let n = 20; n < 90; n++) midi.receive(KIT, [0x99, n, 100], n);
  midi.receive(KIT, [0xb9, 1, 100], 100);
  assert.equal(log.chords.length + log.lead.length + log.controls.length, 0);
});

test('an unknown device is asked about, not guessed, and the answer is kept', () => {
  const storage = store();
  const { midi, log } = rig(storage);
  midi.receive(CABLE, [0x99, 38, 100], 1);
  assert.equal(log.drums.length, 0);
  assert.deepEqual(log.unknown, [CABLE.name]);
  midi.setRole(CABLE.name, 'drums');
  midi.receive(CABLE, [0x90, 38, 100], 2);
  assert.equal(log.drums.length, 1);
  const again = rig(storage);
  again.midi.receive(CABLE, [0x90, 38, 100], 3);
  assert.equal(again.log.drums.length, 1);
});

test('teaching learns any kit, tells the devices apart, and is remembered', () => {
  const storage = store();
  const { midi, log } = rig(storage);
  midi.startLesson();
  let t = 0;
  midi.receive(LAB, [0x90, 60, 100], (t += 1)); // the keyboard does not count
  assert.equal(midi.lesson.step, 0);
  LESSON.forEach((_, i) => {
    midi.receive(CABLE, [0x90, 80 + i, 100], (t += 1));
    midi.receive(CABLE, [0x90, 80 + i, 40], t + 0.05); // it bounces
  });
  assert.equal(midi.lesson, null);
  assert.equal(log.lesson.filter((l) => l[0] === 'learned').length, LESSON.length);
  const later = rig(storage);
  LESSON.forEach((l, i) => later.midi.receive(CABLE, [0x90, 80 + i, 100], 100 + i));
  assert.deepEqual(later.log.drums.map((d) => d[0]), LESSON.map((l) => l.drum));
});

test('in a lesson the kick skips a drum you do not have, and one hat note is fine', () => {
  const l = new Lesson();
  assert.equal(l.hit(36, 1), 'learned');
  assert.equal(l.hit(38, 2), 'learned');
  assert.equal(l.hit(38, 3), 'same'); // still waiting for the hat
  assert.equal(l.asking.drum, 'hat');
  l.hit(8, 4);
  assert.equal(l.hit(8, 5), 'same');
  assert.equal(l.asking.drum, 'tom1');
  assert.equal(l.hit(36, 6), 'skipped');
  assert.equal(l.asking.drum, 'tom2');
  l.back();
  assert.equal(l.asking.drum, 'tom1');
});

test('an extra sound can be added to a drum', () => {
  const { midi, log } = rig();
  midi.startTeach('crash');
  midi.receive(KIT, [0x99, 90, 100], 1);
  midi.receive(KIT, [0x99, 90, 100], 2);
  assert.equal(log.drums[0][0], 'crash');
});

test('MIDI learn ties knobs to settings and pads to buttons', () => {
  const { midi, log } = rig();
  midi.learn('volume');
  midi.receive(LAB, [0xb0, 99, 64], 1);
  assert.equal(midi.controlFor('volume'), 'cc:99');
  midi.learn('nextSong');
  midi.receive(LAB, [0x99, 41, 100], 2);
  midi.receive(LAB, [0x89, 41, 0], 2.1);
  midi.receive(LAB, [0x99, 41, 100], 3);
  assert.deepEqual(log.controls, [['nextSong', true]]);
  for (const t of Object.values(defaultMap())) assert.ok(TARGETS[t], t);
});

test('raw MIDI from a kit starts, leads and stops the band, while the keyboard picks chords', () => {
  const NOTE = { kick: 36, snare: 38, hat: 42, ride: 51, crash: 49, tom1: 48, tom2: 45, tom3: 43 };
  let now = 0;
  const band = new Band({ now: () => now });
  const on = new Map();
  let played = 0;
  band.addSink({ noteOn: (p, n) => { on.set(`${p}${n}`, 1); played++; }, noteOff: (p, n) => on.delete(`${p}${n}`), allOff() {} });
  const midi = new Midi({ drum: (d, v, t) => band.hit(d, v, t), chord: (k, down) => down && band.chooseChord(k), lead: (n, v, down) => (down ? band.leadOn(n, v) : band.leadOff(n)), control() {} }, store());
  const p = perform({ beat: 'basicRock', bpm: 104, bars: 12, jitter: 0.02, fill: (b) => (b === 7 ? 'toms' : null) });
  const statuses = new Set();
  let i = 0, picked = false;
  for (; now < p.end + 5; now += 0.01) {
    while (i < p.hits.length && p.hits[i].time <= now) { const h = p.hits[i++]; midi.receive(KIT, [0x99, NOTE[h.drum], Math.round(h.vel * 127)], h.time); midi.receive(KIT, [0x89, NOTE[h.drum], 0], h.time + 0.05); }
    if (!picked && now > p.beats[22]) { picked = true; midi.receive(LAB, [0x90, 48 + 9, 90], now); midi.receive(LAB, [0x80, 48 + 9, 0], now); midi.receive(LAB, [0x90, 72, 90], now); }
    if (now > p.end) midi.receive(LAB, [0x80, 72, 0], now);
    band.tick();
    statuses.add(band.status);
    if (band.status === 'ringing') assert.equal(band.chordsFrom, 'player');
  }
  assert.deepEqual([...statuses], ['waiting', 'listening', 'ready', 'playing', 'ringing']);
  assert.equal(band.chordsFrom, 'song'); // ready for the drummer to play alone
  assert.ok(played > 60);
  assert.equal(on.size, 0, [...on.keys()].join());
  assert.equal(band.status, 'waiting');
});
