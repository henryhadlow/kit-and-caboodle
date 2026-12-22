// The demo: a pretend drummer who plays the current song through the same door
// as a real one, wobbles and all, so the band really is listening and following.

import { perform } from './drummer.js';

const BARS = 21;

export function demoFor(song, start, seed = 1) {
  return perform({
    beat: song.beat, bpm: (beat) => song.bpm * (1 + 0.025 * Math.sin(beat / 15)), bars: BARS, start, jitter: 0.009, seed,
    ride: (bar) => bar >= 8 && bar < 16,
    crash: (bar) => bar === 8 || bar === 16 || bar === 20,
    fill: (bar) => ({ 7: 'toms', 15: 'round', 19: 'toms' })[bar] ?? null,
    loud: (bar) => (bar < 4 ? 0.6 : bar < 8 ? 0.7 : bar < 16 ? 0.92 : 0.7),
  });
}

export class Demo {
  // play(drum, vel, time) makes the sound, a moment early; hit(drum, vel, time) tells the band.
  constructor({ now, play, hit, ended }) {
    Object.assign(this, { now, play, hit, ended });
    this.hits = null;
  }

  get running() { return !!this.hits; }

  start(song) {
    const show = demoFor(song, this.now() + 0.5, Math.floor(Math.random() * 1000));
    // Finish on the crash that opens the last bar.
    const lastOne = show.beats[(BARS - 1) * 4];
    this.hits = show.hits.filter((h) => h.time < lastOne + 0.1);
    this.sounded = 0;
    this.told = 0;
    this.end = lastOne + 4;
  }

  stop() { this.hits = null; }

  tick() {
    if (!this.hits) return;
    const now = this.now();
    while (this.sounded < this.hits.length && this.hits[this.sounded].time < now + 0.12) {
      const h = this.hits[this.sounded++];
      this.play(h.drum, h.vel, h.time);
    }
    while (this.hits && this.told < this.hits.length && this.hits[this.told].time <= now) {
      const h = this.hits[this.told++];
      this.hit(h.drum, h.vel, h.time);
    }
    if (this.hits && now > this.end) { this.stop(); this.ended(); }
  }
}
