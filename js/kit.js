// Understands electronic drum kits: which note is which drum, open and closed
// hi-hats, double triggers, and learning a new kit by hitting each drum once.
// Pure logic, no browser APIs.

export const DRUMS = {
  kick: 'Kick drum', snare: 'Snare', hat: 'Hi-hat', hatOpen: 'Open hi-hat', hatFoot: 'Hi-hat pedal',
  tom1: 'High tom', tom2: 'Middle tom', tom3: 'Floor tom', crash: 'Crash', ride: 'Ride', perc: 'Something else',
};

// General MIDI drum notes, plus the extra ones common kits send for rims,
// edges and bells. The channel does not matter.
export const GM = {
  35: 'kick', 36: 'kick',
  38: 'snare', 40: 'snare', 37: 'snare', 39: 'snare', // head, rim, side stick, clap
  42: 'hat', 22: 'hat', 46: 'hatOpen', 26: 'hatOpen', 44: 'hatFoot', 21: 'hatFoot', 23: 'hatOpen',
  50: 'tom1', 48: 'tom1', 47: 'tom2', 45: 'tom2', 43: 'tom3', 58: 'tom3', 41: 'tom3',
  49: 'crash', 55: 'crash', 57: 'crash', 52: 'crash',
  51: 'ride', 59: 'ride', 53: 'ride',
};

// The order drums are asked for in "Teach me your kit".
export const LESSON = [
  { drum: 'kick', ask: 'Stamp on the kick drum' },
  { drum: 'snare', ask: 'Hit the snare' },
  { drum: 'hat', ask: 'Hit the hi-hat, with the pedal down' },
  { drum: 'hatOpen', ask: 'Hit the hi-hat, with the pedal up' },
  { drum: 'tom1', ask: 'Hit the highest tom' },
  { drum: 'tom2', ask: 'Hit the middle tom' },
  { drum: 'tom3', ask: 'Hit the lowest tom' },
  { drum: 'crash', ask: 'Hit the crash cymbal' },
  { drum: 'ride', ask: 'Hit the ride cymbal' },
];

const FAMILY = { hat: 'hihat', hatOpen: 'hihat', hatFoot: 'hihatFoot' };
const DOUBLE = 0.045; // the same drum twice within this is one hit that bounced
const ECHO = 0.09; // a much quieter second hit within this is also a bounce
const SHAKE = 0.012; // a faint hit on another drum this close to a loud one is the stand shaking
const PEDAL_OPEN = 50; // CC 4 below this means the hi-hat is open

// One drum kit's worth of incoming MIDI. Turns raw messages into
// { drum, vel } or null.
export class Kit {
  constructor(learned = {}) {
    this.learned = { ...learned }; // note -> drum
    this.pedal = null; // the last CC 4 value, or null if the kit never sends it
    this.last = {}; // family -> { time, vel }
    this.loudest = { time: -1, vel: 0, family: '' };
  }

  drumFor(note) { return this.learned[note] ?? GM[note] ?? 'perc'; }

  // Does this kit use one note for the hi-hat, open or closed?
  get oneHatNote() {
    const drums = Object.values(this.learned);
    return !drums.includes('hatOpen') && drums.includes('hat');
  }

  receive(data, time) {
    const [status, d1, d2 = 0] = data;
    const kind = status & 0xf0;
    if (kind === 0xb0 && d1 === 4) { this.pedal = d2; return null; }
    if (kind !== 0x90 || d2 === 0) return null; // note-offs mean nothing to a drum
    return this.strike(d1, d2 / 127, time);
  }

  strike(note, vel, time) {
    let drum = this.drumFor(note);
    if (drum === 'hat' && this.oneHatNote && this.pedal !== null && this.pedal < PEDAL_OPEN) drum = 'hatOpen';
    const family = FAMILY[drum] ?? drum;
    const last = this.last[family];
    if (last) {
      const gap = time - last.time;
      if (gap < DOUBLE || (gap < ECHO && vel < last.vel * 0.45)) return null;
    }
    if (family !== this.loudest.family && time - this.loudest.time < SHAKE && vel < 0.14 && vel < this.loudest.vel * 0.25) return null;
    this.last[family] = { time, vel };
    if (time - this.loudest.time > SHAKE || vel > this.loudest.vel) this.loudest = { time, vel, family };
    return { drum, vel, note };
  }
}

// "Hit each drum once." Feed it notes; it builds the note -> drum list.
export class Lesson {
  constructor() {
    this.step = 0;
    this.learned = {};
    this.times = {};
    this.said = '';
  }

  get done() { return this.step >= LESSON.length; }
  get asking() { return this.done ? null : LESSON[this.step]; }

  // Returns 'learned', 'same', 'skipped', 'bounce' or 'finished'.
  hit(note, time) {
    if (this.done) return 'finished';
    const since = time - (this.lastTime ?? -Infinity);
    this.lastTime = time;
    // Give the last drum time to stop ringing before listening for the next.
    if (since < 0.25) return 'bounce';
    const { drum } = this.asking;
    const already = this.learned[note];
    if (already === 'kick' && drum !== 'kick') { this.step++; return 'skipped'; } // no such drum: stamp the kick
    if (already) {
      // Some kits send one note for the hi-hat, open or closed, and use CC 4 to tell them apart.
      if (already === 'hat' && drum === 'hatOpen') { this.step++; return 'same'; }
      return 'same';
    }
    this.learned[note] = drum;
    this.step++;
    return 'learned';
  }

  skip() { if (!this.done) this.step++; }
  back() {
    if (!this.step) return;
    this.step--;
    const { drum } = LESSON[this.step];
    for (const [n, d] of Object.entries(this.learned)) if (d === drum) delete this.learned[n];
  }
}
