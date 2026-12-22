// The ears of the band: works out the speed, the beat and beat one from drum
// hits as they arrive, then follows the drummer. Pure logic, no browser APIs.
//
// It works in two stages.
//   Finding:   findBeat() tries every sensible speed and starting point against
//              the last few hits and scores each by how well the drums land
//              where drums usually go (kick on 1 and 3, snare on 2 and 4).
//   Following: a small Kalman filter holds the time of the last beat and the
//              length of a beat, and nudges both a little with every hit.
//              Wild hits count for less, so one stray cannot drag the band.
// While following, it keeps looking for a better answer. It only jumps to one
// that has been clearly better for several beats running.
//
// Times are in seconds. Beats are quarter notes counted from the lock; a bar
// is four of them, and barOrigin is a beat number that is a "one".

export const MIN_BPM = 56;
export const MAX_BPM = 190;
const HOME_BPM = 100; // when two speeds fit equally well, the one nearer this wins
const PRIOR_WIDTH = 0.7; // in octaves

const mod = (n, m) => ((n % m) + m) % m;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// How much each drum tells us about the beat.
const WEIGHT = { kick: 1, snare: 1, hat: 0.6, hatOpen: 0.6, hatFoot: 0.3, ride: 0.6, crash: 0.9, tom1: 0.35, tom2: 0.35, tom3: 0.4, perc: 0.35 };

// How at home a drum is on each eighth note of the bar (1 & 2 & 3 & 4 &),
// and on the sixteenths in between.
const TIMEKEEPER = { on: [0.72, 0.6, 0.7, 0.6, 0.7, 0.6, 0.7, 0.6], between: 0.22 };
const FITS = {
  kick: { on: [1, 0.35, 0.45, 0.4, 0.82, 0.5, 0.45, 0.4], between: 0.15 },
  snare: { on: [0.12, 0.15, 1, 0.2, 0.22, 0.15, 1, 0.25], between: 0.15 },
  hat: TIMEKEEPER,
  hatOpen: { on: [0.5, 0.65, 0.5, 0.65, 0.5, 0.65, 0.5, 0.7], between: 0.25 },
  hatFoot: { on: [0.6, 0.3, 0.7, 0.3, 0.6, 0.3, 0.7, 0.3], between: 0.1 },
  ride: TIMEKEEPER,
  crash: { on: [1, 0.25, 0.4, 0.25, 0.55, 0.25, 0.4, 0.3], between: 0.1 },
  tom: { on: [0.5, 0.4, 0.45, 0.4, 0.5, 0.45, 0.55, 0.45], between: 0.3 },
};
const fitOf = (drum) => FITS[drum] ?? FITS.tom;

// How well one hit suits a place in the bar (pos in beats, 0 up to 4).
// Off-beats may be straight (half way) or swung (up to two thirds of the way).
function workOutPlace(drum, pos, sigma) {
  const fit = fitOf(drum);
  const beat = Math.floor(pos);
  const f = pos - beat;
  const bell = (d) => Math.exp(-0.5 * (d / sigma) ** 2);
  let best = fit.on[(beat * 2) % 8] * bell(f);
  best = Math.max(best, fit.on[(beat * 2 + 2) % 8] * bell(1 - f));
  best = Math.max(best, fit.on[beat * 2 + 1] * bell(f < 0.5 ? 0.5 - f : f > 0.66 ? f - 0.66 : 0));
  best = Math.max(best, fit.between * bell(f - 0.25), fit.between * bell(f - 0.75));
  return best;
}

// The search asks this tens of thousands of times per hit, so the answers are
// kept in tables: one per drum and tightness, 128 steps to the beat.
const STEPS = 512;
const tables = new Map();
function placeTable(drum, sigma) {
  const tight = Math.round(sigma * 200);
  const key = `${FITS[drum] ? drum : 'tom'}:${tight}`;
  let table = tables.get(key);
  if (!table) {
    table = Float64Array.from({ length: STEPS }, (_, i) => workOutPlace(drum, (i / STEPS) * 4, tight / 200));
    tables.set(key, table);
  }
  return table;
}

export function speedPrior(period, home = 60 / HOME_BPM, width = PRIOR_WIDTH) {
  return Math.exp(-0.5 * (Math.log2(period / home) / width) ** 2);
}

// Get ready to score readings at one speed: returns a function of `one`, the
// time of a beat one.
function prepare(hits, period, { firstTime = null, home, width, now } = {}) {
  const end = now ?? hits[hits.length - 1].time;
  const sigma = clamp(0.035 / period, 0.05, 0.085); // about 35 ms of wobble, in beats
  const prior = speedPrior(period, home, width);
  let total = 0;
  const list = hits.map((h) => {
    const w = (WEIGHT[h.drum] ?? 0.35) * (0.6 + 0.4 * h.vel) * 0.5 ** ((end - h.time) / (8 * period));
    total += w;
    return { x: h.time / period, w, table: placeTable(h.drum, sigma) };
  });
  return (one) => {
    const o = one / period;
    let sum = 0;
    let back = 0; // how much of the playing is on beats 2 and 4
    for (const { x, w, table } of list) {
      const bar = (x - o) / 4;
      const step = Math.round((bar - Math.floor(bar)) * STEPS) % STEPS;
      sum += w * table[step];
      if (Math.abs((step % 256) - 128) < 20) back += w;
    }
    let score = total ? sum / total : 0;
    // People nearly always start on beat one.
    if (firstTime !== null) {
      const p = mod((firstTime - one) / period + 2, 4) - 2;
      score += 0.14 * Math.exp(-0.5 * (p / 0.12) ** 2);
    }
    // Nothing at all on 2 and 4 usually means we are counting twice as fast as
    // the drummer is.
    const counted = 0.6 + 0.4 * Math.min(1, back / (0.12 * total));
    return score * score * counted * prior;
  };
}

export function scoreReading(hits, period, one, options) {
  return prepare(hits, period, options)(one);
}

// Straight-line fit of hit times to the beats they landed on.
function refine(hits, period, one) {
  let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  const used = [];
  for (const h of hits) {
    const b = (h.time - one) / period;
    const half = Math.round(b * 2) / 2;
    const whole = Number.isInteger(half);
    if (Math.abs(b - half) > 0.14) continue;
    const w = (WEIGHT[h.drum] ?? 0.35) * (whole ? 1 : 0.35);
    sw += w; sx += w * half; sy += w * h.time; sxx += w * half * half; sxy += w * half * h.time;
    used.push([half, h.time, w]);
  }
  const det = sw * sxx - sx * sx;
  if (used.length < 3 || det < 1e-6) return { period, one, jitter: 0.03 };
  const p = (sw * sxy - sx * sy) / det;
  if (Math.abs(p / period - 1) > 0.06) return { period, one, jitter: 0.04 };
  const o = (sy - p * sx) / sw;
  let se = 0;
  for (const [x, y, w] of used) se += w * (y - o - p * x) ** 2;
  return { period: p, one: o, jitter: Math.sqrt(se / sw) };
}

// The usual spacing of evenly played hits, or null if they are not even.
function evenSpacing(times) {
  const gaps = [];
  let last = -Infinity;
  for (const t of times) {
    if (t - last < 0.07) continue;
    if (last > -Infinity) gaps.push(t - last);
    last = t;
  }
  if (gaps.length < 3) return null;
  const middle = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
  const even = gaps.filter((g) => Math.abs(g / middle - 1) < 0.17);
  return even.length >= 0.75 * gaps.length ? even.reduce((a, b) => a + b, 0) / even.length : null;
}

// Evenly spaced hits must be a sensible part of a beat apart. This is what
// rules out hearing three beats where the drummer means two.
function spacings(hits) {
  const lanes = [['kick', 'snare', 'crash'], ['hat', 'hatOpen', 'ride']];
  return lanes.map((lane) => evenSpacing(hits.filter((h) => lane.includes(h.drum)).map((h) => h.time))).filter(Boolean);
}
const SENSIBLE = [0.25, 0.5, 1, 2, 4];
const agrees = (period, even) => even.every((gap) => SENSIBLE.some((x) => Math.abs(gap / period / x - 1) < 0.12));

const PERIODS = [];
for (let p = 60 / MAX_BPM; p <= 60 / MIN_BPM; p *= 1.015) PERIODS.push(p);

// The best reading of a handful of hits, or null if there is too little to go on.
//   returns { period, one, jitter, score, rival } where rival is the score of
//   the best answer that disagrees about where the beats fall.
export function findBeat(hits, options = {}) {
  if (hits.length < 3) return null;
  const anchors = hits.filter((h) => ['kick', 'snare', 'crash'].includes(h.drum)).slice(-5);
  if (anchors.length < 2) anchors.push(...hits.slice(-3));
  if (options.firstTime != null) anchors.push({ time: options.firstTime });
  const found = [];
  const even = spacings(hits);
  for (const period of PERIODS) {
    let best = null;
    const ready = prepare(hits, period, options);
    const odd = agrees(period, even) ? 1 : 0.4;
    for (const a of anchors) {
      for (let b = 0; b < 4; b++) {
        const one = a.time - b * period;
        const score = odd * ready(one);
        if (!best || score > best.score) best = { period, one, score };
      }
    }
    found.push(best);
  }
  // Keep the peaks, polish each one, then score again.
  const peaks = found
    .filter((f, i) => f.score >= (found[i - 1]?.score ?? 0) && f.score >= (found[i + 1]?.score ?? 0))
    .sort((a, b) => b.score - a.score).slice(0, 6)
    .map((f) => {
      const r = refine(hits, f.period, f.one);
      const score = scoreReading(hits, r.period, r.one, options) * (agrees(r.period, even) ? 1 : 0.4);
      return score >= f.score * 0.98 ? { ...r, score } : { ...f, jitter: r.jitter };
    })
    .sort((a, b) => b.score - a.score);
  const top = peaks[0];
  const rival = peaks.find((p) => Math.abs(p.period / top.period - 1) > 0.05);
  return { ...top, rival: rival?.score ?? 0 };
}

const NOISE = 0.0055; // how fast a drummer's speed may wander, seconds per beat per beat
const LOCK_SCORE = 0.15;

export class TempoTracker {
  constructor() {
    this.onEvent = () => {}; // 'lock' | 'relock' | 'rebar' | 'hold' | 'resume' | 'stop'
    this.lastPeriod = null; // remembered between goes, so it comes back in quicker
    this.clear();
  }

  clear() {
    this.state = 'waiting'; // waiting | listening | locked | holding
    this.hits = [];
    this.firstTime = null;
    this.lastHit = null;
    this.t = 0; // time of beat b
    this.b = 0;
    this.period = this.lastPeriod ?? 0.6;
    this.barOrigin = 0;
    this.offbeat = 0.5; // where the "and" falls: 0.5 straight, 0.67 swung
    this.jitter = 0.025;
    this.inFill = false; // set by the listener: fills are ragged, so trust them less
    this.doubt = null;
    this.P = null;
  }

  get bpm() { return 60 / this.period; }
  get following() { return this.state === 'locked' || this.state === 'holding'; }

  beatAt(time) { return this.b + (time - this.t) / this.period; }
  timeAt(beat) { return this.t + (beat - this.b) * this.period; }
  barPos(beat) { return mod(beat - this.barOrigin, 4); }
  nextBar(beat) { return this.barOrigin + Math.ceil((beat - this.barOrigin) / 4 - 1e-9) * 4; }

  // ---- hits ----------------------------------------------------------------

  // Returns { beat, error } when following (error in seconds, early is negative).
  hit(drum, time, vel = 0.7) {
    this.update(time);
    const h = { drum, time, vel };
    if (this.state === 'waiting') {
      this.state = 'listening';
      this.hits = [];
      this.firstTime = time;
    }
    // Resting a foot on the hi-hat pedal does not keep the band going.
    if (drum !== 'hatFoot' || this.lastHit === null) this.lastHit = time;
    this.hits.push(h);
    this.trim(time);

    if (this.state === 'holding') {
      const b = this.beatAt(time);
      if (Math.abs(b * 2 - Math.round(b * 2)) < 0.4) {
        this.state = 'locked'; // carried on where they left off: just a break
        this.onEvent('resume');
      } else {
        this.startAgain(h);
        return null;
      }
    }
    if (this.state === 'locked') {
      const info = this.follow(h);
      this.reconsider(time);
      return info;
    }
    this.tryLock(time);
    return null;
  }

  trim(time) {
    const keep = Math.max(4.5, 9 * (this.following ? this.period : 0.65));
    while (this.hits.length > 64 || time - this.hits[0].time > keep) this.hits.shift();
  }

  startAgain(h) {
    this.lastPeriod = this.period;
    this.onEvent('stop');
    this.clear();
    this.state = 'listening';
    this.hits = [h];
    this.firstTime = this.lastHit = h.time;
  }

  options(time) {
    // Coming back after a stop, the old speed is the best first guess.
    const known = this.lastPeriod !== null;
    return {
      now: time,
      firstTime: this.hits.length && this.hits[0].time === this.firstTime ? this.firstTime : null,
      home: known ? this.lastPeriod : undefined,
      width: known ? 0.38 : undefined,
    };
  }

  tryLock(time) {
    const strong = this.hits.filter((h) => h.drum !== 'hatFoot');
    if (strong.length < 4) return;
    const r = findBeat(strong, this.options(time));
    if (!r) return;
    const span = (time - strong[0].time) / r.period;
    // Four beats' worth of clear evidence, or longer if it is murky.
    const clear = r.score > r.rival * 1.25 && r.jitter < 0.09 * r.period;
    if (span < 2.8 || r.score < LOCK_SCORE || (!clear && span < 6.8)) return;
    this.lock(r, time);
    this.onEvent('lock');
  }

  lock(r, time) {
    this.state = 'locked';
    this.period = r.period;
    this.barOrigin = 0;
    this.b = Math.round((time - r.one) / r.period);
    this.t = r.one + this.b * r.period;
    this.jitter = clamp(r.jitter, 0.012, 0.045);
    this.P = [this.jitter ** 2 / 3, 0, (0.03 * r.period) ** 2]; // [tt, tp, pp]
    this.doubt = null;
    this.lastPeriod = r.period;
    this.learnOffbeat();
  }

  // Did this drum last sound only about a sixteenth ago?
  busy(h) {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const p = this.hits[i];
      if (p === h || p.drum !== h.drum) continue;
      return (h.time - p.time) / this.period < 0.36;
    }
    return false;
  }

  learnOffbeat() {
    if (this.hits.filter((h) => this.busy(h)).length > 2) { this.offbeat = 0.5; return; }
    const f = this.hits.map((h) => mod(this.beatAt(h.time), 1)).filter((x) => x > 0.4 && x < 0.74);
    if (f.length >= 3) this.offbeat = clamp(f.reduce((a, b) => a + b, 0) / f.length, 0.5, 0.67);
  }

  // ---- following -----------------------------------------------------------

  follow(h) {
    const b = this.beatAt(h.time);
    const whole = Math.round(b);
    const f = b - Math.floor(b);
    let target = null;
    let trust = WEIGHT[h.drum] ?? 0.35;
    // With sixteenths in play, a hit a little way off the beat is more likely to
    // be the next sixteenth along than a very late beat.
    const window = this.busy(h) ? 0.125 : 0.22;
    if (Math.abs(b - whole) < window) target = whole;
    else if (Math.abs(f - this.offbeat) < Math.min(0.15, window)) {
      target = Math.floor(b) + this.offbeat;
      trust *= 0.35;
      this.offbeat = clamp(this.offbeat + (f - this.offbeat) * 0.08, 0.5, 0.67);
    }
    if (target === null) return { beat: b, error: null };
    if (this.inFill) trust *= 0.3;

    // Predict forward to the beat this hit was aimed at.
    const db = target - this.b;
    let [tt, tp, pp] = this.P;
    const beats = Math.abs(db);
    tt += 2 * db * tp + db * db * pp + (0.004 ** 2) * beats;
    tp += db * pp;
    pp += (NOISE * this.period / 0.6) ** 2 * beats;
    const predicted = this.t + db * this.period;
    const error = h.time - predicted;

    // A hit further out than this drummer's usual wobble gets less of a say.
    const usual = this.jitter ** 2 / trust;
    const spread = Math.sqrt(tt + usual);
    const far = Math.abs(error) / spread;
    const R = far > 1.8 ? usual * (far / 1.8) ** 2 : usual;
    const S = tt + R;
    const k1 = tt / S;
    const k2 = tp / S;
    this.b = target;
    this.t = predicted + k1 * error;
    this.period = clamp(this.period + k2 * error, 60 / (MAX_BPM + 15), 60 / (MIN_BPM - 6));
    this.P = [(1 - k1) * tt, (1 - k1) * tp, pp - k2 * tp];
    if (!this.inFill) this.jitter = clamp(Math.sqrt(this.jitter ** 2 * 0.95 + Math.min(error ** 2, 0.06 ** 2) * 0.05), 0.012, 0.045);
    this.lastPeriod = this.period;
    return { beat: b, error };
  }

  // Is there a better explanation of the last two bars than the one in use?
  reconsider(time) {
    if (this.inFill || this.hits.length < 6) { this.doubt = null; return; }
    const recent = this.hits.filter((h) => time - h.time < 6.5 * this.period && h.drum !== 'hatFoot');
    if (recent.length < 5) return;
    const opts = { now: time, home: this.period, width: 0.6 };
    const one = this.timeAt(this.barOrigin);
    const mine = scoreReading(recent, this.period, one, opts);
    // Skip the full search while things are going well.
    if (mine > 0.4) { this.doubt = null; return; }
    const r = findBeat(recent, opts);
    if (!r || r.score < mine * 1.5 || r.score < 0.22) { this.doubt = null; return; }
    const ratio = r.period / this.period;
    // Half or double the speed is a change of feel, not of tempo: hold steady.
    if (Math.abs(ratio - 2) < 0.12 || Math.abs(ratio - 0.5) < 0.04) { this.doubt = null; return; }
    const shift = mod((r.one - one) / this.period + 0.5, 1) - 0.5;
    const sameBeat = Math.abs(ratio - 1) < 0.04 && Math.abs(shift) < 0.2;
    const kind = sameBeat ? 'rebar' : 'relock';
    if (this.doubt?.kind !== kind) { this.doubt = { kind, since: time }; return; }
    const beats = (time - this.doubt.since) / this.period;
    // Two-against-three muddles are easy to fall into, so they need longer proof.
    const muddle = [1.5, 2 / 3, 4 / 3, 0.75].some((x) => Math.abs(ratio / x - 1) < 0.05);
    if (beats < (sameBeat ? 6 : muddle ? 4 : 2.5)) return;
    if (sameBeat) {
      this.rebar(Math.round(this.beatAt(r.one)));
    } else {
      const before = this.beatAt(time);
      this.lock(r, time);
      // Keep beat numbers running upward so nothing already played comes round again.
      const lift = Math.ceil((before - this.b) / 4) * 4 + 4;
      this.b += lift;
      this.barOrigin += lift;
      this.onEvent('relock');
    }
    this.doubt = null;
  }

  // Say that this beat is a "one".
  rebar(beat) {
    this.doubt = null;
    if (mod(beat - this.barOrigin, 4) === 0) return;
    this.barOrigin = beat;
    this.onEvent('rebar');
  }

  // Read the same playing at twice or half the speed (a person pressed the button).
  rescale(factor) {
    if (!this.following) return false;
    const p = this.period / factor;
    if (p < 60 / MAX_BPM || p > 60 / MIN_BPM) return false;
    const now = this.beatAt(this.lastHit);
    const one = this.timeAt(this.barOrigin + Math.floor((now - this.barOrigin) / 4) * 4);
    const base = (Math.ceil(now / 4) + 1) * 4;
    this.period = this.lastPeriod = p;
    this.t = one;
    this.b = this.barOrigin = base;
    this.P = [this.jitter ** 2 / 3, 0, (0.02 * p) ** 2];
    this.onEvent('relock');
    return true;
  }

  // ---- stopping ------------------------------------------------------------

  // The longest this drummer has lately gone without hitting anything, in beats.
  usualGap() {
    let gap = 0;
    const hs = this.hits.filter((h) => h.drum !== 'hatFoot');
    for (let i = 1; i < hs.length; i++) gap = Math.max(gap, (hs[i].time - hs[i - 1].time) / this.period);
    return Math.min(gap, 2.2);
  }

  // How long a silence means "they have stopped", in beats.
  patience() { return Math.max(1.4, this.usualGap() + 1.15); }

  // Call often. Notices when the drummer has gone quiet.
  update(now) {
    if (this.lastHit === null) return;
    const quiet = now - this.lastHit;
    if (this.state === 'locked' && quiet / this.period > this.patience()) {
      this.state = 'holding';
      this.holdUntil = this.lastHit + (this.patience() + 2.6) * this.period;
      this.onEvent('hold');
    }
    if (this.state === 'holding' && now > this.holdUntil) {
      this.lastPeriod = this.period;
      this.clear();
      this.onEvent('stop');
    }
    if (this.state === 'listening' && quiet > 2.4) this.clear();
  }
}
