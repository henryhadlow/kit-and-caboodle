import test from 'node:test';
import assert from 'node:assert/strict';
import { Band } from '../js/band.js';
import { SONGS, chordNamed } from '../js/songs.js';
import { perform, BEATS } from '../js/drummer.js';
import { voiceChord, bassNote } from '../js/harmony.js';

// Runs a band against a performance on a pretend clock and writes down every note.
function gig(performance, { setup = () => {}, during = () => {}, tail = 6 } = {}) {
  let now = 0;
  const band = new Band({ now: () => now });
  const notes = [];
  const sounding = new Map();
  band.addSink({
    noteOn(part, note, vel, time) {
      assert.ok(time >= now - 0.041, 'never schedules in the past');
      assert.ok(Number.isFinite(note) && note > 20 && note < 100, `sensible note ${note}`);
      assert.ok(vel > 0 && vel <= 1);
      const k = `${part}:${note}`;
      assert.ok(!sounding.has(k), `${k} started twice`);
      const n = { part, note, vel, time, off: null };
      sounding.set(k, n);
      notes.push(n);
    },
    noteOff(part, note, time) {
      const k = `${part}:${note}`;
      assert.ok(sounding.has(k), `${k} stopped but never started`);
      sounding.get(k).off = time;
      assert.ok(time > sounding.get(k).time, `${k} stopped before it started`);
      sounding.delete(k);
    },
    allOff() {},
  });
  const log = [];
  band.watch((type) => log.push({ type, time: now, status: band.status, section: band.listener.section, beat: band.tracker.beatAt(now) }));
  setup(band);
  let i = 0;
  for (; now < performance.end + tail; now += 0.01) {
    while (i < performance.hits.length && performance.hits[i].time <= now) {
      const h = performance.hits[i++];
      band.hit(h.drum, h.vel, h.time);
    }
    band.tick();
    during(band, now);
  }
  return { band, notes, log, sounding };
}
const near = (list, t, within) => list.some((x) => Math.abs(x - t) < within);

test('every song works with every beat and leaves nothing hanging', () => {
  SONGS.forEach((song, i) => {
    for (const beat of Object.keys(BEATS)) {
      const p = perform({ beat, bpm: song.bpm, bars: 10, jitter: 0.015, seed: i + 1, fill: (b) => (b === 5 ? 'toms' : null), ride: (b) => b > 5, crash: (b) => b === 6 });
      const g = gig(p, { setup: (b) => b.setSong(i) });
      assert.ok(g.notes.filter((n) => n.part === 'bass').length > 8, `${song.id} ${beat}`);
      assert.ok(g.notes.filter((n) => n.part === 'keys').length > 12, `${song.id} ${beat}`);
      assert.equal(g.sounding.size, 0, `${song.id} ${beat}: ${[...g.sounding.keys()]}`);
      assert.equal(g.band.status, 'waiting');
    }
  });
});

test('joins on a bar line after a bar or two', () => {
  for (const beat of ['boomClap', 'basicRock', 'stomp']) {
    const p = perform({ beat, bpm: 96, bars: 8, jitter: 0.015 });
    const first = gig(p).notes[0].time;
    const bar = p.beats.filter((_, i) => i % 4 === 0).findIndex((t) => Math.abs(t - first) < 0.08);
    assert.ok(bar === 1 || bar === 2, `${beat}: joined at bar ${bar + 1}`);
  }
});

test('stops within a beat and a half of the missing beat', () => {
  const p = perform({ beat: 'basicRock', bpm: 100, bars: 8 });
  const g = gig(p);
  const last = p.hits.at(-1).time;
  assert.ok(Math.max(...g.notes.map((n) => n.time)) < last + 1.8 * 0.6);
  assert.ok(Math.max(...g.notes.map((n) => n.off)) < last + 3.4 * 0.6);
});

test('the bass plays with the kick', () => {
  const p = perform({ beat: 'rockTwo', bpm: 100, bars: 10, jitter: 0.012 });
  const g = gig(p, { setup: (b) => b.setSong(1) });
  const bass = g.notes.filter((n) => n.part === 'bass').map((n) => n.time);
  const kicks = p.hits.filter((h) => h.drum === 'kick' && h.time > p.beats[8] && h.time < p.end - 0.5).map((h) => h.time);
  const together = kicks.filter((t) => near(bass, t, 0.05)).length;
  assert.ok(together / kicks.length > 0.95, `${together} of ${kicks.length}`);
});

test('a kick nobody expected still gets a bass note', () => {
  const p = perform({ beat: 'boomClap', bpm: 100, bars: 8 });
  const t = p.beats[21] + 0.3;
  p.hits.push({ time: t, drum: 'kick', vel: 0.8 });
  p.hits.sort((a, b) => a.time - b.time);
  const g = gig(p, { setup: (b) => b.setSong(1) });
  assert.ok(near(g.notes.filter((n) => n.part === 'bass').map((n) => n.time), t, 0.03));
});

test('funk and reggae keys keep out of the way of the snare', () => {
  for (const [song, beat] of [[3, 'funk'], [4, 'oneDrop']]) {
    const p = perform({ beat, bpm: 90, bars: 10 });
    const g = gig(p, { setup: (b) => b.setSong(song) });
    const snares = p.hits.filter((h) => h.drum === 'snare').map((h) => h.time);
    const late = g.notes.filter((n) => n.part === 'keys' && n.time > p.beats[16]);
    assert.ok(late.length > 10);
    assert.equal(late.filter((n) => near(snares, n.time, 0.04)).length, 0);
  }
});

test('plays louder when the drummer does', () => {
  const p = perform({ beat: 'basicRock', bpm: 100, bars: 16, loud: (b) => (b < 8 ? 0.35 : 0.95) });
  const g = gig(p);
  const mean = (from, to) => {
    const v = g.notes.filter((n) => n.time > p.beats[from] && n.time < p.beats[to]).map((n) => n.vel);
    return v.reduce((a, b) => a + b, 0) / v.length;
  };
  assert.ok(mean(44, 62) > mean(12, 30) * 1.4);
});

test('moving to the ride lifts into a chorus, with strings, and back again', () => {
  const p = perform({ beat: 'basicRock', bpm: 100, bars: 16, ride: (b) => b >= 6 && b < 11, jitter: 0.01 });
  const g = gig(p);
  const strings = g.notes.filter((n) => n.part === 'pad');
  assert.ok(Math.abs(strings[0].time - p.beats[24]) < 4 * 0.6);
  assert.ok(strings.at(-1).off < p.beats[48]);
  assert.deepEqual(g.log.filter((e) => e.type === 'section').map((e) => e.section), ['chorus', 'verse']);
});

test('a fill leads into a new section on the next bar line', () => {
  for (const fill of ['toms', 'snare', 'round']) {
    const p = perform({ beat: 'basicRock', bpm: 100, bars: 12, fill: (b) => (b === 5 ? fill : null), crash: (b) => b === 6, jitter: 0.01 });
    const g = gig(p);
    const s = g.log.filter((e) => e.type === 'section');
    assert.equal(s.length, 1, fill);
    assert.equal(s[0].section, 'chorus');
    assert.ok(Math.abs(s[0].time - p.beats[24]) < 0.2, `${fill}: ${s[0].time - p.beats[24]}`);
  }
});

test('a crash after a fill that ran long marks beat one', () => {
  const a = perform({ beat: 'basicRock', bpm: 100, bars: 6 });
  const hits = [...a.hits];
  let t = a.end;
  for (const d of ['tom1', 'tom1', 'tom2', 'tom2', 'tom3', 'tom3', 'tom3', 'tom3', 'tom3', 'tom3']) { hits.push({ time: t, drum: d, vel: 0.8 }); t += 0.3; } // five beats
  const b = perform({ beat: 'basicRock', bpm: 100, bars: 6, start: t, crash: (x) => x === 0 });
  const g = gig({ hits: [...hits, ...b.hits], end: b.end, beats: [] });
  const tr = g.log.filter((e) => e.type === 'rebar');
  assert.equal(tr.length, 1);
  assert.ok(Math.abs(tr[0].time - t) < 0.05);
  assert.equal(g.sounding.size, 0);
});

test('chords follow the song, one to a bar', () => {
  const p = perform({ beat: 'basicRock', bpm: 100, bars: 8 });
  const seen = [];
  gig(p, { setup: (b) => b.setSong(1), during: (b) => { if (b.chord && seen.at(-1) !== b.chord.symbol) seen.push(b.chord.symbol); } });
  assert.deepEqual(seen.slice(0, 6), ['C', 'G', 'Am', 'F', 'C', 'G']);
});

test('the blues keeps its place through a new section', () => {
  const p = perform({ beat: 'shuffle', bpm: 100, bars: 14, ride: (b) => b >= 5 });
  const at = {};
  gig(p, { setup: (b) => b.setSong(5), during: (b, now) => { p.beats.forEach((t, i) => { if (i % 4 === 2 && Math.abs(t - now) < 0.006) at[i >> 2] = b.chord?.symbol; }); } });
  assert.deepEqual([1, 2, 3, 5, 6, 9, 10].map((b) => at[b]), ['A7', 'D7', 'A7', 'D7', 'D7', 'E7', 'D7']);
});

test('a second player picks the chords, and they change on the bar', () => {
  const p = perform({ beat: 'basicRock', bpm: 100, bars: 10 });
  let asked = false, late = false;
  const changes = [];
  const g = gig(p, {
    setup: (b) => b.setSong(1),
    during: (b, now) => {
      if (!asked && now > p.beats[17] + 0.1) { asked = true; b.chooseChord(9); assert.equal(b.waitingChord.symbol, 'Am'); }
      if (!late && now > p.beats[24] + 0.15) { late = true; b.chooseChord(5); assert.equal(b.chord.symbol, 'F'); } // a moment after the bar line
      if (b.chord && b.chordsFrom === 'player' && changes.at(-1)?.s !== b.chord.symbol) changes.push({ s: b.chord.symbol, t: now });
    },
  });
  const am = changes.find((c) => c.s === 'Am');
  assert.ok(Math.abs(am.t - p.beats[20]) < 0.15);
  assert.equal(changes.at(-1).s, 'F');
  assert.equal(g.sounding.size, 0);
});

test('lead notes are pulled into the chord and always released', () => {
  let now = 0;
  const band = new Band({ now: () => now });
  const on = new Set();
  band.addSink({ noteOn: (p, n) => on.add(n), noteOff: (p, n) => on.delete(n), allOff() {} });
  band.setSong(1);
  band.leadOn(61, 0.8);
  assert.deepEqual([...on], [60]);
  band.leadOff(61);
  assert.equal(on.size, 0);
});

test('messy playing never leaves a note hanging or upsets the band', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const p = perform({ beat: (b) => ['boomClap', 'basicRock', 'funk', 'halfTime'][(b >> 2) % 4], bpm: (b) => 95 + 15 * Math.sin(b / 9), bars: 20, jitter: 0.035, drop: 0.15, extra: 0.3, seed, fill: (b) => (b % 5 === 4 ? 'round' : null) });
    assert.equal(gig(p, { setup: (b) => b.setSong(seed) }).sounding.size, 0);
  }
});

test('the stop button silences everything', () => {
  const p = perform({ beat: 'basicRock', bpm: 100, bars: 6 });
  let done = false;
  const g = gig({ hits: p.hits.filter((h) => h.time < p.beats[14]), end: p.beats[14] }, { during: (b, now) => { if (!done && now > p.beats[13]) { done = true; b.stop(); assert.equal(b.held.length, 0); } } });
  assert.equal(g.sounding.size, 0);
});

test('songbook chords are spelled and voiced sensibly', () => {
  assert.equal(chordNamed('F#m7').symbol, 'F♯m7');
  assert.equal(chordNamed('Bb').symbol, 'B♭');
  assert.throws(() => chordNamed('H7'));
  for (const s of SONGS) for (const bar of [...s.verse, ...s.chorus]) for (const c of bar) {
    assert.ok(voiceChord(c, { centre: 60 }).every((n) => n > 40 && n < 80));
    assert.ok(bassNote(c.root) >= 28);
  }
});
