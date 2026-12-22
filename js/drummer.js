// A pretend drummer, for the demo and for the tests. Pure logic.
//
// perform() plays a beat with human faults: wobble, drift, missed hits, stray
// hits and fills. It returns the hits and also the truth (where the beats
// really were), so the tempo tracker can be marked against it.

export const BEATS = {
  //                 1 e & a 2 e & a 3 e & a 4 e & a
  boomClap: { name: 'Kick and snare only', kick: 'x.......x.......', snare: '....x.......x...' },
  basicRock: { name: 'Basic rock beat', hat: 'x.x.x.x.x.x.x.x.', kick: 'x.......x.......', snare: '....x.......x...' },
  rockTwo: { name: 'Rock with an extra kick', hat: 'x.x.x.x.x.x.x.x.', kick: 'x.......x.x.....', snare: '....x.......x...' },
  quarterHats: { name: 'Hats on the beat', hat: 'x...x...x...x...', kick: 'x.......x.......', snare: '....x.......x...' },
  fourFloor: { name: 'Four on the floor', hat: '..x...x...x...x.', kick: 'x...x...x...x...', snare: '....x.......x...' },
  stomp: { name: 'Stomp stomp clap', kick: 'x.x.....x.x.....', snare: '....x.......x...' },
  funk: { name: 'Simple funk', hat: 'x.x.x.x.x.x.x.x.', kick: 'x.....x...x.....', snare: '....x.......x...' },
  sixteenHats: { name: 'Busy hats', hat: 'xxxxxxxxxxxxxxxx', kick: 'x.......x.......', snare: '....x.......x...' },
  halfTime: { name: 'Half-time', hat: 'x.x.x.x.x.x.x.x.', kick: 'x.........x.....', snare: '........x.......' },
  shuffle: { name: 'Shuffle', hat: 'x.x.x.x.x.x.x.x.', kick: 'x.......x.......', snare: '....x.......x...', swing: 0.655 },
  oneDrop: { name: 'Reggae one drop', hat: 'x.x.x.x.x.x.x.x.', kick: '....x.......x...', snare: '....x.......x...' },
  kickOnly: { name: 'Just the kick', kick: 'x...x...x...x...' },
};

// Fills cover the last beats of a bar (16 steps, blank where the beat carries on).
export const FILLS = {
  snare: { from: 12, snare: '............xxxx' },
  toms: { from: 8, snare: '........x.x.....', tom1: '............x...', tom3: '..............x.' },
  round: { from: 8, snare: '........xx......', tom1: '..........xx....', tom2: '............xx..', tom3: '..............xx' },
};

export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rnd) {
  return Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
}

const LEVEL = { kick: 0.8, snare: 0.8, hat: 0.55, ride: 0.6, crash: 0.95, tom1: 0.75, tom2: 0.75, tom3: 0.8, hatOpen: 0.6 };

// options:
//   beat       a name in BEATS, or a function (bar) => name
//   bpm        a number, or a function (beat) => bpm
//   bars, start (seconds), jitter (seconds, standard deviation)
//   drop       chance of missing a hit;  extra: stray hits per beat
//   fill       a function (bar) => name in FILLS or null
//   ride       a function (bar) => true to keep time on the ride instead of the hat
//   crash      a function (bar) => true to open the bar with a crash
//   loud       a function (bar) => 0..1 overall loudness (default 0.75)
export function perform(o) {
  const { bars = 8, start = 1, jitter = 0, drop = 0, extra = 0, seed = 1 } = o;
  const rnd = random(seed);
  const bpmAt = typeof o.bpm === 'function' ? o.bpm : () => o.bpm ?? 100;
  const beatName = typeof o.beat === 'function' ? o.beat : () => o.beat ?? 'basicRock';
  const hits = [];
  const beats = [];
  let t = start;
  for (let bar = 0; bar < bars; bar++) {
    const beat = BEATS[beatName(bar)];
    const fill = FILLS[o.fill?.(bar)] ?? null;
    const swing = beat.swing ?? 0.5;
    const loud = o.loud?.(bar) ?? 0.75;
    for (let q = 0; q < 4; q++) {
      const len = 60 / bpmAt(bar * 4 + q);
      beats.push(t);
      for (let s = 0; s < 4; s++) {
        const step = q * 4 + s;
        const frac = [0, swing / 2, swing, (1 + swing) / 2][s];
        const source = fill && step >= fill.from ? fill : beat;
        for (const [lane, pattern] of Object.entries(source)) {
          if (typeof pattern !== 'string' || lane === 'name' || pattern[step] !== 'x') continue;
          let drum = lane;
          if (lane === 'hat' && o.ride?.(bar)) drum = 'ride';
          if (step === 0 && drum !== 'kick' && o.crash?.(bar)) drum = 'crash';
          if (!(bar === 0 && step === 0) && rnd() < drop) continue;
          const accent = step % 4 === 0 ? 1 : 0.85;
          const vel = Math.min(1, Math.max(0.08, (LEVEL[drum] ?? 0.7) * accent * (loud / 0.75) * (1 + 0.1 * normal(rnd))));
          hits.push({ time: t + frac * len + jitter * normal(rnd), drum, vel });
        }
        if (step === 0 && o.crash?.(bar) && !beat.hat) hits.push({ time: t + jitter * normal(rnd), drum: 'crash', vel: 0.95 });
      }
      if (rnd() < extra) hits.push({ time: t + rnd() * len, drum: ['snare', 'hat', 'kick', 'tom1'][Math.floor(rnd() * 4)], vel: 0.3 + 0.4 * rnd() });
      t += len;
    }
  }
  hits.sort((a, b) => a.time - b.time);
  return { hits, beats, end: t };
}
