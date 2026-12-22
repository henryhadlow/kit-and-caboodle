// Listens to how the drummer is playing, once the tempo is known: how loud,
// where the kick and snare fall, fills, crashes, and whether they are keeping
// time on the hi-hat or the ride. Decides when a new section starts.
// Pure logic, no browser APIs.

const mod = (n, m) => ((n % m) + m) % m;
const TOMS = new Set(['tom1', 'tom2', 'tom3']);

export class Listener {
  constructor(tracker) {
    this.tracker = tracker;
    this.onEvent = () => {}; // 'fill' | 'section' | 'crash'
    this.level = 0.7;
    this.reset();
  }

  reset() {
    this.steps = { kick: new Set(), snare: new Set(), time: new Set() }; // sixteenths, counted from beat 0
    this.recent = []; // { drum, beat }
    this.section = 'verse';
    this.sectionStart = 0; // the beat it began on
    this.timekeeper = null; // 'hat' | 'ride'
    this.wanted = null; // a section waiting for the next bar line
    this.lastFillHit = -Infinity;
    this.fill = false;
    this.fillBars = new Set(); // bars (by first step) that were fills, so not the usual pattern
    this.crashedOnOne = false;
    this.tracker.inFill = false;
  }

  // Which sixteenth a hit belongs to.
  stepOf(beat) {
    const whole = Math.floor(beat);
    const f = beat - whole;
    const o = this.tracker.offbeat;
    const places = [0, o / 2, o, (1 + o) / 2, 1];
    let best = 0;
    for (let i = 1; i < 5; i++) if (Math.abs(f - places[i]) < Math.abs(f - places[best])) best = i;
    return whole * 4 + best;
  }

  barStart(beat) { return beat - mod(beat - this.tracker.barOrigin, 4); }

  hit(h, info) {
    this.level += (h.vel - this.level) * (h.drum === 'kick' || h.drum === 'snare' || h.drum === 'crash' ? 0.2 : 0.07);
    if (!info) return;
    const beat = info.beat;
    const step = this.stepOf(beat);
    if (h.drum === 'kick') this.steps.kick.add(step);
    if (h.drum === 'snare') this.steps.snare.add(step);
    if (['hat', 'hatOpen', 'ride'].includes(h.drum)) this.steps.time.add(step);
    this.recent.push({ drum: h.drum, beat });
    while (this.recent.length && beat - this.recent[0].beat > 8.5) this.recent.shift();
    this.checkFill(h, beat);
    this.checkTimekeeper(h, beat);
    if (h.drum === 'crash') this.checkCrash(beat);
  }

  count(drums, beat, within) {
    return this.recent.filter((r) => drums.includes(r.drum) && beat - r.beat < within).length;
  }

  checkFill(h, beat) {
    if (!TOMS.has(h.drum) && h.drum !== 'snare') return;
    // A groove played on the toms is not one long fill.
    const tomBeats = new Set(this.recent.filter((r) => TOMS.has(r.drum)).map((r) => Math.round(r.beat)));
    const groove = tomBeats.size >= 6;
    const toms = this.count([...TOMS], beat, 1.35);
    const snares = this.count(['snare'], beat, 1.1);
    if (!groove && (toms >= 2 || snares >= 3 || (toms >= 1 && snares >= 2))) {
      this.lastFillHit = beat;
      this.fillBars.add(this.barStart(beat) * 4);
      if (!this.fill) {
        this.fill = true;
        this.tracker.inFill = true;
        this.onEvent('fill');
      }
    }
  }

  checkTimekeeper(h, beat) {
    const riding = h.drum === 'ride' || (h.drum === 'crash' && this.count(['crash'], beat, 3.3) >= 3);
    const hatting = h.drum === 'hat' || h.drum === 'hatOpen';
    if (!riding && !hatting) return;
    if (riding) {
      const n = this.count(['ride', 'crash'], beat, 2.3);
      if (n < 3 || this.count(['hat', 'hatOpen'], beat, 1.2) > 0) return;
      this.timekeeper = 'ride';
      if (this.section !== 'chorus') this.want('chorus', beat);
      else if (this.wanted === 'verse') this.wanted = null;
    } else {
      if (this.count(['hat', 'hatOpen'], beat, 2.3) < 3 || this.count(['ride'], beat, 1.2) > 0) return;
      const moved = this.timekeeper === 'ride';
      this.timekeeper = 'hat';
      if (moved && this.section !== 'verse') this.want('verse', beat);
    }
  }

  // Early in a bar, change at once. Later on, wait for the next bar line.
  want(section, beat) {
    const start = this.barStart(beat + 0.05);
    if (beat - start < 2.3) this.begin(section, start);
    else this.wanted = section;
  }

  begin(section, beat) {
    this.section = section;
    this.sectionStart = beat;
    this.wanted = null;
    this.onEvent('section');
  }

  checkCrash(beat) {
    const at = Math.round(beat);
    if (Math.abs(beat - at) > 0.3) return;
    const pos = mod(at - this.tracker.barOrigin, 4);
    const afterFill = beat - this.lastFillHit < 2.2;
    if (pos === 0) this.crashedOnOne = true;
    else if (afterFill || (pos === 2 && !this.crashedOnOne)) {
      // The crash says where "one" is. Beginners' fills are often a beat long or short.
      this.crashedOnOne = true;
      this.tracker.rebar(at);
      if (afterFill && at - this.sectionStart > 6) this.begin(this.section === 'verse' ? 'chorus' : 'verse', at);
      else if (afterFill) this.sectionStart = at;
    }
    if (afterFill) this.endFill();
    this.onEvent('crash');
  }

  endFill() {
    this.fill = false;
    this.tracker.inFill = false;
  }

  // The band is about to play this bar line (a little before it happens).
  enterBar(beat) {
    this.realign();
    const filling = beat - this.lastFillHit < 1.35;
    if (filling && beat - this.sectionStart >= 7.5) this.begin(this.section === 'verse' ? 'chorus' : 'verse', beat);
    else if (this.wanted) this.begin(this.wanted, beat);
    const old = beat * 4 - 64;
    for (const set of Object.values(this.steps)) for (const s of set) if (s < old) set.delete(s);
    for (const s of this.fillBars) if (s < old) this.fillBars.delete(s);
  }

  // After "one" has moved, keep the section starting on a bar line.
  realign() {
    const o = this.tracker.barOrigin;
    this.sectionStart = o + Math.round((this.sectionStart - o) / 4) * 4;
  }

  tick(now) {
    if (this.fill && this.tracker.beatAt(now) - this.lastFillHit > 1.4) this.endFill();
  }

  // Beat numbers have changed meaning: forget the pattern, keep the place in the song.
  relocked(barsIn, beat) {
    for (const set of Object.values(this.steps)) set.clear();
    this.fillBars.clear();
    this.recent = [];
    this.lastFillHit = -Infinity;
    this.sectionStart = this.barStart(beat) - barsIn * 4;
    this.endFill();
  }

  // Is this drum likely on this sixteenth, going by the last ordinary bars? 0 to 1.
  likely(drum, step) {
    const start = this.barStart(step / 4) * 4;
    let sum = 0;
    let weight = 0;
    let w = 0.65;
    for (let back = 1; back <= 3 && w > 0.1; back++) {
      if (this.fillBars.has(start - 16 * back)) continue;
      weight += w;
      if (this.steps[drum].has(step - 16 * back)) sum += w;
      w = 1 - weight;
    }
    return weight ? sum / weight : 0;
  }

  // Hits per beat on the hat or ride, over the last two bars.
  hatRate(beat) {
    let n = 0;
    for (const s of this.steps.time) if (s >= beat * 4 - 32 && s < beat * 4) n++;
    return n / 8;
  }

  // Snare on three instead of two and four.
  get halfTime() {
    const at = new Set([...this.steps.snare].slice(-4).map((s) => mod(s - this.tracker.barOrigin * 4, 16)));
    return at.has(8) && !at.has(4) && !at.has(12);
  }
}
