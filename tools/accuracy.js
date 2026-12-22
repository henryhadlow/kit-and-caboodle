// Prints how well the tempo tracker does: `npm run accuracy`.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { perform, BEATS } from '../js/drummer.js';
import { mark } from '../js/accuracy.js';
import { Listener } from '../js/listener.js';

const SEEDS = 25;
const DRUMMERS = {
  'Steady (5 ms wobble)': { jitter: 0.005 },
  'Beginner (25 ms wobble)': { jitter: 0.025 },
  'Very wobbly (40 ms wobble)': { jitter: 0.04 },
  'Speeds up, 90 to 115 over 24 bars': { jitter: 0.02, bpm: (b) => 90 + Math.min(1, b / 96) * 25, bars: 24 },
  'Slows down, 115 to 90 over 24 bars': { jitter: 0.02, bpm: (b) => 115 - Math.min(1, b / 96) * 25, bars: 24 },
  'Misses 1 hit in 8, 20 ms wobble': { jitter: 0.02, drop: 0.125 },
  'Stray hit every 5 beats, 20 ms wobble': { jitter: 0.02, extra: 0.2 },
  'Fill every 4 bars, 20 ms wobble': { jitter: 0.02, fill: (b) => (b % 4 === 3 ? ['toms', 'snare', 'round'][(b >> 2) % 3] : null) },
  'All of it at once': { jitter: 0.028, drop: 0.08, extra: 0.1, bpm: (b) => 100 + 8 * Math.sin(b / 14), fill: (b) => (b % 8 === 7 ? 'toms' : null) },
};
const SPEEDS = [75, 100, 130];

// Every row is separate, so rows are shared out between threads.
const ROWS = [
  ...Object.entries(DRUMMERS).map(([name, d]) => ({ table: 0, name, plan: ['boomClap', 'basicRock', 'rockTwo'].flatMap((beat) => (d.bpm ? [null] : SPEEDS).map((bpm) => ({ bars: 16, bpm, ...d, beat }))) })),
  ...Object.keys(BEATS).map((beat) => ({ table: 1, name: BEATS[beat].name, plan: [75, 95, 120, 140].map((bpm) => ({ bars: 16, beat, bpm, jitter: 0.025 })) })),
  ...[60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160].map((bpm) => ({ table: 2, name: `${bpm} bpm`, plan: ['boomClap', 'basicRock', 'rockTwo', 'quarterHats'].map((beat) => ({ bars: 12, beat, bpm, jitter: 0.02 })) })),
];

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
function row({ name, plan }) {
  const rs = [];
  for (const p of plan) for (let seed = 1; seed <= SEEDS; seed++) rs.push(mark(perform({ ...p, seed }), { listener: (tracker) => new Listener(tracker) }));
  const ok = rs.filter((r) => Number.isFinite(r.lockBeats));
  const avg = (f, digits = 0) => (ok.length ? mean(ok.map(f)).toFixed(digits) : '-');
  return [name.padEnd(38), `${ok.length}/${rs.length}`, avg((r) => r.lockBeats, 1), avg((r) => r.typical), avg((r) => r.worst95),
    `${avg((r) => 100 * r.wrongSpeed, 1)}%`, `${avg((r) => 100 * r.wrongOne, 1)}%`, avg((r) => r.count('relock'), 2), avg((r) => r.count('hold') - 1, 2)]
    .map((x, i) => (i ? x.padStart(9) : x)).join('');
}

if (!isMainThread) {
  parentPort.on('message', (i) => parentPort.postMessage([i, row(ROWS[i])]));
} else {
  const out = [];
  let next = 0;
  // Leave half the machine free for whatever else is running.
  const threads = Math.max(1, Math.min(ROWS.length, Math.floor(availableParallelism() / 2)));
  await Promise.all(Array.from({ length: threads }, () => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url));
    const give = () => (next < ROWS.length ? w.postMessage(next++) : w.terminate().then(resolve));
    w.on('message', ([i, text]) => { out[i] = text; give(); });
    w.on('error', reject);
    give();
  })));
  const HEADS = ['By drummer (3 basic beats at 3 speeds)', 'By beat (25 ms wobble, 4 speeds)', 'By speed (20 ms wobble, 4 beats)'];
  HEADS.forEach((head, t) => {
    console.log(`\n${head.padEnd(38)}${['found', 'beats', 'typ ms', '95% ms', 'x2 wrong', '1 wrong', 'jumps', 'gaps'].map((h) => h.padStart(9)).join('')}`);
    ROWS.forEach((r, i) => { if (r.table === t) console.log(out[i]); });
  });
}
