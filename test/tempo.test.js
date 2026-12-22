import test from 'node:test';
import assert from 'node:assert/strict';
import { TempoTracker, findBeat } from '../js/tempo.js';
import { perform, BEATS } from '../js/drummer.js';
import { mark } from '../js/accuracy.js';

const SEEDS = [1, 2, 3, 4, 5, 6];
const each = (o, f) => SEEDS.forEach((seed) => f(mark(perform({ bars: 12, ...o, seed })), seed));

test('finds every beginner beat within a bar and a half, at the right speed', () => {
  for (const beat of Object.keys(BEATS)) {
    for (const bpm of [90, 120]) {
      each({ beat, bpm, jitter: 0.015 }, (m, seed) => {
        assert.ok(m.lockBeats <= 7, `${beat} ${bpm} seed ${seed}: took ${m.lockBeats} beats`);
        assert.ok(m.wrongSpeed < 0.05, `${beat} ${bpm} seed ${seed}: wrong speed`);
        assert.ok(m.wrongOne < 0.1, `${beat} ${bpm} seed ${seed}: wrong beat one`);
      });
    }
  }
});

test('stays close to a wobbly beginner', () => {
  for (const beat of ['boomClap', 'basicRock']) each({ beat, bpm: 85, jitter: 0.03 }, (m) => {
    assert.ok(m.typical < 24, `typical error ${m.typical}`);
    assert.ok(m.worst95 < 65, `95% error ${m.worst95}`);
    assert.equal(m.count('relock'), 0);
  });
});

test('follows a drummer who speeds up or slows down', () => {
  for (const [from, to] of [[85, 115], [120, 88]]) {
    each({ beat: 'basicRock', bars: 24, jitter: 0.018, bpm: (b) => from + (to - from) * Math.min(1, b / 90) }, (m) => {
      assert.ok(m.typical < 22);
      assert.equal(m.wrongSpeed, 0);
      assert.ok(Math.abs(60 / m.tracker.lastPeriod - to) < 5);
    });
  }
});

test('missed hits, stray hits and fills do not make it jump', () => {
  const fill = (b) => (b % 4 === 3 ? ['toms', 'snare', 'round'][(b >> 2) % 3] : null);
  for (const o of [{ drop: 0.12 }, { extra: 0.2 }, { fill }]) {
    each({ beat: 'basicRock', bpm: 100, jitter: 0.02, bars: 16, ...o }, (m) => {
      assert.equal(m.count('relock'), 0);
      assert.ok(m.maxStep < 75, `moved ${m.maxStep} ms in one beat`);
      assert.equal(m.wrongSpeed, 0);
    });
  }
});

test('one wild hit barely moves the beat', () => {
  const tr = new TempoTracker();
  const { hits } = perform({ beat: 'basicRock', bpm: 100, bars: 4 });
  for (const h of hits) tr.hit(h.drum, h.time, h.vel);
  const last = hits.at(-1).time;
  const before = tr.timeAt(20);
  tr.hit('snare', last + 0.3 + 0.11, 1); // 110 ms late
  assert.ok(Math.abs(tr.timeAt(20) - before) < 0.03);
});

test('a change to a half-time beat keeps the same tempo', () => {
  each({ bpm: 110, jitter: 0.015, bars: 16, beat: (bar) => (bar < 8 ? 'basicRock' : 'halfTime') }, (m) => {
    assert.equal(m.count('relock'), 0);
    assert.equal(m.wrongSpeed, 0);
  });
});

test('catches up when the drummer suddenly picks a new speed', () => {
  each({ bpm: (b) => (b < 32 ? 90 : 125), jitter: 0.012, bars: 18, beat: 'basicRock' }, (m) => {
    assert.ok(Math.abs(60 / m.tracker.lastPeriod - 125) < 5, `ended at ${60 / m.tracker.lastPeriod}`);
  });
});

test('stops soon after the drummer stops, and joins in again', () => {
  const a = perform({ beat: 'boomClap', bpm: 100, bars: 6, start: 1, jitter: 0.015 });
  const b = perform({ beat: 'basicRock', bpm: 116, bars: 6, start: a.end + 5, jitter: 0.015 });
  const m = mark({ hits: [...a.hits, ...b.hits], beats: [...a.beats, ...b.beats], end: b.end });
  const kinds = m.events.map((e) => e.type);
  assert.deepEqual(kinds, ['lock', 'hold', 'stop', 'lock', 'hold', 'stop']);
  const lastHit = a.hits.at(-1).time;
  assert.ok(m.events[1].time - lastHit < 2.4 * 0.6, `took ${m.events[1].time - lastHit}s to notice`);
  assert.ok(m.events[3].time - b.beats[0] < 4.5 * 60 / 116);
});

test('a one-beat hole is not a stop', () => {
  const p = perform({ beat: 'boomClap', bpm: 100, bars: 8 });
  p.hits.splice(17, 1);
  assert.equal(mark(p).count('hold'), 1); // only the real ending
});

test('a short break is picked up where it left off', () => {
  const p = perform({ beat: 'basicRock', bpm: 100, bars: 8 });
  p.hits = p.hits.filter((h) => h.time < p.beats[16] - 0.05 || h.time > p.beats[19] - 0.05);
  const kinds = mark(p).events.map((e) => e.type);
  assert.deepEqual(kinds, ['lock', 'hold', 'resume', 'hold', 'stop']);
});

test('resting a foot on the hi-hat pedal does not keep the band going', () => {
  const p = perform({ beat: 'basicRock', bpm: 100, bars: 5 });
  for (let t = p.end; t < p.end + 8; t += 0.6) p.hits.push({ time: t, drum: 'hatFoot', vel: 0.3 });
  const m = mark(p);
  assert.ok(m.events.some((e) => e.type === 'stop' && e.time < p.end + 4));
});

test('a few aimless taps do not start the band', () => {
  const tr = new TempoTracker();
  for (const t of [1, 1.31, 2.2]) tr.hit('snare', t);
  assert.notEqual(tr.state, 'locked');
  tr.update(6);
  assert.equal(tr.state, 'waiting');
  assert.equal(findBeat([]), null);
});

test('twice as fast and half as fast', () => {
  const tr = new TempoTracker();
  for (const h of perform({ beat: 'basicRock', bpm: 80, bars: 4 }).hits) tr.hit(h.drum, h.time, h.vel);
  assert.ok(tr.rescale(2));
  assert.ok(Math.abs(tr.bpm - 160) < 1);
  assert.equal(tr.rescale(2), false);
  assert.ok(tr.rescale(0.5));
  assert.ok(Math.abs(tr.bpm - 80) < 1);
});
