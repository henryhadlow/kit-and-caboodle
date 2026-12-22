// Marks the tempo tracker against a pretend drummer. Used by the tests and by
// `npm run accuracy`.
//
// Every 20 ms, once locked, it asks where the next beat will fall, exactly as
// the band does, and compares that with where the drummer's beat really was.

import { TempoTracker } from './tempo.js';

export function mark(performance, { lookahead = 0.12, listener = null, settle = 0 } = {}) {
  const tr = new TempoTracker();
  const events = [];
  let clock = 0;
  tr.onEvent = (type) => events.push({ type, time: clock });
  const ear = listener?.(tr);
  const { hits, beats, end } = performance;
  const errors = [];
  let wrongSpeed = 0, wrongOne = 0, asked = 0;
  let maxStep = 0, lastPhase = null;
  let i = 0, next = 0;
  for (let now = 0; now < end + 6; now += 0.02) {
    clock = now;
    while (i < hits.length && hits[i].time <= now) {
      const h = hits[i++];
      clock = h.time;
      const info = tr.hit(h.drum, h.time, h.vel);
      ear?.hit(h, info);
    }
    tr.update(now);
    ear?.tick?.(now);
    // Judge each true beat once, `lookahead` before it happens.
    while (next < beats.length && beats[next] - lookahead <= now) {
      const truth = beats[next];
      if (tr.state === 'locked' && next < beats.length - 1) {
        const b = tr.beatAt(truth);
        const length = beats[next + 1] - truth;
        const err = (b - Math.round(b)) * tr.period;
        if (events.length && truth > events[0].time + settle) {
          asked++;
          errors.push(Math.abs(err));
          if (Math.abs(tr.period / length - 1) > 0.2) wrongSpeed++;
          else if (((Math.round(b) - tr.barOrigin) % 4 + 4) % 4 !== next % 4) wrongOne++;
          const phase = err;
          if (lastPhase !== null) maxStep = Math.max(maxStep, Math.abs(phase - lastPhase));
          lastPhase = phase;
        }
      }
      next++;
    }
  }
  errors.sort((a, b) => a - b);
  const pick = (q) => (errors.length ? errors[Math.min(errors.length - 1, Math.floor(errors.length * q))] * 1000 : NaN);
  const lock = events.find((e) => e.type === 'lock');
  return {
    lockBeats: lock ? beats.filter((b) => b <= lock.time + 0.06).length : Infinity, // beats heard before it knew
    typical: pick(0.5),
    worst95: pick(0.95),
    wrongSpeed: asked ? wrongSpeed / asked : 1,
    wrongOne: asked ? wrongOne / asked : 1,
    coverage: asked / Math.max(1, beats.length - 5),
    maxStep: maxStep * 1000,
    count: (type) => events.filter((e) => e.type === type).length,
    events,
    tracker: tr,
  };
}
