// The band: a bass player, a keyboard player and strings that join for the
// chorus. Follows the tempo tracker and the listener, and sends notes to any
// number of sinks (the synth, MIDI out, a test). No browser APIs.
//
// A sink is { noteOn(part, note, vel, time), noteOff(part, note, time), allOff() }.
// Times are seconds on the same clock the drum hits are stamped with.

import { TempoTracker } from './tempo.js';
import { Listener } from './listener.js';
import { SONGS, chordInSong } from './songs.js';
import { mod, chordFor, voiceChord, bassNote, snapNote } from './harmony.js';

export const PARTS = ['keys', 'bass', 'pad', 'lead'];
export const LOOKAHEAD = 0.12; // seconds of music handed over ahead of time

// What each style plays. Sixteen steps to the bar.
//   keys:  X strong chord, x chord, o chord only if the hi-hat leaves room,
//          digits: a single note of the chord, low to high
//   long:  how long the chords ring, in beats
//   dodge: the keys leave the snare's steps empty (otherwise they play softly there)
//   bass:  steps played whether or not the kick is there: r root, f fifth, o octave,
//          t third, s sixth, e an eighth-note root
//   tail:  how long bass notes last, in beats
const STYLES = {
  rock: {
    verse: { keys: 'X.....o.x.....o.', bass: 'r...............', long: 1.7 },
    chorus: { keys: 'X.x.x.x.X.x.x.x.', bass: 'r.e.e.e.e.e.e.e.', long: 0.45 },
    tail: 0.9, sounds: { keys: 'organ', bass: 'pick', pad: 'strings' }, centre: 57,
  },
  pop: {
    verse: { keys: 'X...o...x...o...', bass: 'r...............', long: 1.9 },
    chorus: { keys: 'X.o.x.x.o.x.x.o.', bass: 'r.....e.f.....e.', long: 0.6 },
    tail: 1.2, sounds: { keys: 'piano', bass: 'round', pad: 'strings' }, centre: 60,
  },
  stomp: {
    verse: { keys: 'X...............', bass: 'r...............', long: 3.4 },
    chorus: { keys: 'X..x..x.X..x..x.', bass: 'r.....e.r.....f.', long: 0.6 },
    tail: 0.8, sounds: { keys: 'organ', bass: 'pick', pad: 'strings' }, centre: 57,
  },
  funk: {
    verse: { keys: '..x..x....x..x..', bass: 'r.............o.', long: 0.16 },
    chorus: { keys: 'X..x..x...x..x..', bass: 'r.....o.r.....o.', long: 0.2 },
    dodge: true, tail: 0.35, sounds: { keys: 'pluck', bass: 'pick', pad: 'warm' }, centre: 62,
  },
  reggae: {
    verse: { keys: '..x...x...x...x.', bass: 'r.....t.f.......', long: 0.18 },
    chorus: { keys: '..X...X...X...X.', bass: 'r.....t.f...r.f.', long: 0.22 },
    dodge: true, tail: 0.55, sounds: { keys: 'organ', bass: 'sub', pad: 'warm' }, centre: 62,
  },
  blues: {
    verse: { keys: 'X.....x.........', bass: 'r...t...f...s...', long: 0.7 },
    chorus: { keys: '..x...x...x...x.', bass: 'r...t...f...s...', long: 0.4 },
    tail: 0.85, sounds: { keys: 'piano', bass: 'round', pad: 'warm' }, centre: 59,
  },
  disco: {
    verse: { keys: '..x...x...x...x.', bass: 'r...r...r...r...', long: 0.3 },
    chorus: { keys: '..X...X...X...X.', bass: 'r.o.r.o.r.o.r.o.', long: 0.35 },
    tail: 0.4, sounds: { keys: 'tines', bass: 'pick', pad: 'strings' }, centre: 62,
  },
  ballad: {
    verse: { keys: '1.2.3.4.3.2.3.4.', bass: 'r...............', long: 1.2 },
    chorus: { keys: 'X...x.o.x...x.o.', bass: 'r.......f.......', long: 1 },
    tail: 1.8, sounds: { keys: 'tines', bass: 'round', pad: 'strings' }, centre: 62,
  },
};
const SILENCE = '................';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Band {
  constructor(clock) {
    this.clock = clock;
    this.tracker = new TempoTracker();
    this.listener = new Listener(this.tracker);
    this.sinks = [];
    this.watchers = [];
    this.songIndex = 0;
    this.status = 'waiting'; // waiting | listening | ready | playing | ringing
    this.on = { keys: true, bass: true, pad: true };
    this.chordsFrom = 'song'; // 'song' | 'player'
    this.changeAt = 'bar'; // when a chosen chord takes over: 'bar' | 'half' | 'beat'
    this.spice = 1; // 1 plain, 2 sevenths, 3 ninths
    this.playerChord = null;
    this.waitingChord = null;
    this.held = []; // { part, note, off } off is a time in seconds
    this.leadNotes = new Map();
    this.cursor = 0; // the next sixteenth to hand over
    this.joinBeat = 0;
    this.chord = null;
    this.lastBass = -Infinity;
    this.lastKeys = -Infinity;
    this.tracker.onEvent = (type) => this.tempoEvent(type);
    this.listener.onEvent = (type) => this.emit(type);
  }

  addSink(s) { this.sinks.push(s); }
  watch(f) { this.watchers.push(f); }
  emit(type) { for (const f of this.watchers) f(type); }

  get song() { return SONGS[this.songIndex]; }
  get style() { return STYLES[this.song.style]; }

  // ---- songs and chords ----------------------------------------------------

  setSong(i) {
    this.songIndex = mod(i, SONGS.length);
    this.playerChord = null;
    this.waitingChord = null;
    this.chordsFrom = 'song';
    if (this.status === 'playing') {
      // Carry on in time, from the top of the new song at the next bar line.
      this.listener.section = 'verse';
      this.listener.wanted = null;
      this.listener.sectionStart = this.tracker.nextBar(this.cursor / 4);
    } else this.chord = null;
    this.emit('song');
  }

  // A second player picks a chord. key 0 to 11 counts up from the home note.
  chooseChord(key, alt = false, now = this.clock.now()) {
    const chord = chordFor({ tonic: this.song.tonic, minor: this.song.minor, layout: 'static' }, key, { level: this.spice, alt });
    this.chordsFrom = 'player';
    if (this.status !== 'playing') {
      this.playerChord = chord;
      this.waitingChord = null;
      this.chord = chord;
      this.preview(chord, now);
    } else {
      const beat = this.tracker.beatAt(now);
      const size = this.changeSize();
      const late = mod(beat - this.tracker.barOrigin, size);
      if (late < 0.4) { // only just missed it: count it as on time
        this.playerChord = chord;
        this.waitingChord = null;
        this.changeChord(chord, now, true);
      } else this.waitingChord = chord;
    }
    this.emit('chord');
    return chord;
  }

  changeSize() { return { bar: 4, half: 2, beat: 1 }[this.changeAt]; }

  // Let the second player hear a chord while the band is not playing.
  preview(chord, now) {
    this.releasePart('keys', now);
    for (const note of voiceChord(chord, { centre: this.style.centre })) this.play('keys', note, 0.55, now, now + 0.9);
  }

  songHasChords() {
    this.chordsFrom = 'song';
    this.playerChord = null;
    this.waitingChord = null;
    this.emit('chord');
  }

  // A tune over the top, with wrong notes pulled into line.
  leadOn(key, vel, now = this.clock.now()) {
    this.leadOff(key, now);
    const chord = this.chord ?? chordInSong(this.song, 'verse', 0);
    const note = snapNote(key, chord, this.song);
    this.leadNotes.set(key, note);
    for (const s of this.sinks) s.noteOn('lead', note, vel, now);
  }

  leadOff(key, now = this.clock.now()) {
    const note = this.leadNotes.get(key);
    if (note === undefined) return;
    this.leadNotes.delete(key);
    if (![...this.leadNotes.values()].includes(note)) for (const s of this.sinks) s.noteOff('lead', note, now);
  }

  // ---- the drummer ---------------------------------------------------------

  // Every drum hit comes through here, whatever it was played on.
  hit(drum, vel = 0.75, time = this.clock.now()) {
    const info = this.tracker.hit(drum, time, vel);
    this.listener.hit({ drum, vel, time }, info);
    if (this.tracker.state === 'listening' && this.status === 'waiting') this.setStatus('listening');
    if (this.status === 'playing') {
      if (drum === 'kick') this.answerKick(vel, time);
      if (drum === 'crash') this.answerCrash(time);
    }
    this.tick();
    return info;
  }

  setStatus(s) {
    if (this.status === s) return;
    this.status = s;
    this.emit('status');
  }

  tempoEvent(type) {
    const now = this.clock.now();
    const tr = this.tracker;
    const L = this.listener;
    if (type === 'lock') {
      L.reset();
      for (const h of tr.hits) L.hit(h, { beat: tr.beatAt(h.time) });
      // In at the next bar line, or the one after if that is too soon.
      this.joinBeat = tr.nextBar(tr.beatAt(now) + 0.3);
      L.section = 'verse';
      L.wanted = L.timekeeper === 'ride' ? 'chorus' : null;
      L.sectionStart = this.joinBeat;
      this.cursor = this.joinBeat * 4;
      this.setStatus('ready');
    } else if (type === 'hold') {
      this.ringOut(now);
      this.setStatus('ringing');
    } else if (type === 'resume') {
      this.cursor = Math.ceil(tr.beatAt(now) * 4);
      this.setStatus('playing');
    } else if (type === 'stop') {
      this.releaseAll(now);
      L.reset();
      this.chord = null;
      // The next go starts with the song's own chords, in case the keyboard player has wandered off.
      this.songHasChords();
      this.setStatus('waiting');
    } else if (type === 'relock') {
      const barsIn = this.barInSection();
      this.cursor = Math.ceil(tr.beatAt(now) * 4);
      L.relocked(barsIn, tr.beatAt(now));
      if (this.status === 'ready') this.joinBeat = tr.nextBar(tr.beatAt(now) + 0.3);
      else this.joinBeat = -Infinity;
    } else if (type === 'rebar') {
      L.realign();
      if (this.status === 'ready') {
        this.joinBeat = L.sectionStart = tr.nextBar(tr.beatAt(now) + 0.3);
        this.cursor = this.joinBeat * 4;
      }
    }
    this.emit(type);
  }

  barInSection(beat = this.cursor / 4) {
    return Math.max(0, Math.floor((beat - this.listener.sectionStart) / 4 + 1e-6));
  }

  // The bass is already there for the kicks it expected. This is for the rest.
  answerKick(vel, now) {
    if (!this.on.bass || !this.chord || this.style === STYLES.reggae) return;
    if (Math.abs(now - this.lastBass) < 0.3 * this.tracker.period) return;
    const pos = mod(this.tracker.beatAt(now) - this.tracker.barOrigin, 4);
    // A kick just ahead of the bar line belongs to the next bar, which is on its way.
    if (pos > 3.8) return;
    this.playBass(bassNote(this.chord.root), this.loudness(0.85 + 0.15 * vel), now, this.style.tail);
  }

  answerCrash(now) {
    if (!this.on.keys || !this.chord || now - this.lastKeys < 0.25 * this.tracker.period) return;
    this.playKeys(this.loudness(1), now, 1.5);
  }

  // ---- sending notes -------------------------------------------------------

  play(part, note, vel, time, off) {
    // The same note again: finish the old one first.
    for (const h of this.held) if (h.part === part && h.note === note) { h.done = true; this.off(h, time); }
    this.held = this.held.filter((h) => !h.done);
    for (const s of this.sinks) s.noteOn(part, note, clamp(vel, 0.05, 1), time);
    this.held.push({ part, note, on: time, off });
  }

  // Notes are handed over a little early, so one can be cut before it has begun.
  // Its end must still come after its start, or another synth would never let go.
  off(h, time) {
    const at = Math.max(time, h.on + 0.01);
    for (const s of this.sinks) s.noteOff(h.part, h.note, at);
  }

  releasePart(part, time) {
    for (const h of this.held) if (h.part === part) this.off(h, time);
    this.held = this.held.filter((h) => h.part !== part);
  }

  releaseDue(horizon) {
    for (const h of this.held) if (h.off <= horizon) { this.off(h, h.off); h.done = true; }
    this.held = this.held.filter((h) => !h.done);
  }

  releaseAll(now) {
    for (const h of this.held) this.off(h, now);
    this.held = [];
  }

  // The drummer has stopped: let the last chord ring for a moment, then fade.
  ringOut(now) {
    const end = now + 1.3 * this.tracker.period;
    for (const h of this.held) h.off = h.part === 'bass' || h.part === 'keys' ? Math.max(now + 0.1, Math.min(end, Math.max(h.off, now + 0.7 * this.tracker.period))) : end;
  }

  // Everything off at once, for the stop button.
  stop() {
    const now = this.clock.now();
    this.tracker.clear();
    this.listener.reset();
    this.releaseAll(now);
    for (const key of [...this.leadNotes.keys()]) this.leadOff(key, now);
    for (const s of this.sinks) s.allOff();
    this.chord = null;
    this.waitingChord = null;
    this.setStatus('waiting');
  }

  // How loud to play, following the drummer.
  loudness(base) {
    const l = clamp((this.listener.level - 0.25) / 0.6, 0, 1);
    return base * (0.38 + 0.57 * l) + (this.listener.section === 'chorus' ? 0.05 : 0);
  }

  // ---- playing -------------------------------------------------------------

  // Call often (every 25 ms or so). Hands over whatever falls in the next moment.
  tick() {
    const now = this.clock.now();
    const tr = this.tracker;
    tr.update(now);
    this.listener.tick(now);
    if (this.status === 'listening' && tr.state === 'waiting') this.setStatus('waiting');
    const horizon = now + LOOKAHEAD;
    if (tr.state === 'locked' && (this.status === 'playing' || this.status === 'ready')) {
      for (let guard = 0; guard < 64; guard++) {
        const time = this.timeOfStep(this.cursor);
        if (time > horizon) break;
        this.releaseDue(time);
        const step = this.cursor++;
        if (time >= now - 0.04) this.playStep(step, Math.max(now, time));
      }
    }
    this.releaseDue(horizon);
  }

  timeOfStep(step) {
    const o = this.tracker.offbeat;
    return this.tracker.timeAt(Math.floor(step / 4) + [0, o / 2, o, (1 + o) / 2][mod(step, 4)]);
  }

  playStep(step, time) {
    const tr = this.tracker;
    const beat = step / 4;
    if (beat < this.joinBeat) return;
    if (this.status === 'ready') this.setStatus('playing');
    const pos = mod(step - tr.barOrigin * 4, 16);
    if (pos === 0) this.listener.enterBar(beat);

    // Chords change on the bar, or half way if the bar has two.
    const L = this.listener;
    let next = this.chord;
    if (this.chordsFrom === 'player') {
      if (this.waitingChord && mod(pos / 4, this.changeSize()) === 0) {
        this.playerChord = this.waitingChord;
        this.waitingChord = null;
        this.emit('chord');
      }
      next = this.playerChord ?? this.chord;
    } else if (!this.chord || pos % 8 === 0) {
      next = this.songChord(beat, pos >= 8 ? 1 : 0);
    }
    if (next !== this.chord) this.changeChord(next, time, false);

    const plan = this.style[L.section];
    this.bassStep(plan, step, pos, time);
    this.keysStep(plan, step, pos, time);
    this.padStep(pos, time);
  }

  // The blues keeps its place when the section changes; other songs start again.
  songChord(beat, half) {
    const from = this.song.keepPlace ? this.joinBeat : this.listener.sectionStart;
    const bar = Math.floor((beat - (Number.isFinite(from) ? from : this.listener.sectionStart)) / 4 + 1e-6);
    return chordInSong(this.song, this.listener.section, bar, half);
  }

  changeChord(chord, time, sayIt) {
    this.chord = chord;
    this.releasePart('keys', time);
    this.releasePart('pad', time);
    this.releasePart('bass', time);
    if (!sayIt) return;
    // Chosen a touch late: play it now, so the player hears it straight away.
    if (this.on.keys) this.playKeys(this.loudness(0.85), time, 0.9);
    if (this.on.bass) this.playBass(bassNote(chord.root), this.loudness(0.9), time, this.style.tail);
    if (this.listener.section === 'chorus') this.playPad(time);
  }

  playBass(note, vel, time, beats) {
    this.releasePart('bass', time); // one note at a time
    this.play('bass', note, vel, time, time + beats * this.tracker.period);
    this.lastBass = time;
  }

  bassStep(plan, step, pos, time) {
    if (!this.on.bass) return;
    const L = this.listener;
    let mark = (plan.bass ?? SILENCE)[pos];
    const kick = L.likely('kick', step) >= 0.5;
    if (L.fill && pos % 2 === 0 && mark === '.') mark = 'e'; // push along through a fill
    if (mark === '.' && !kick) return;
    if (time - this.lastBass < 0.17 * this.tracker.period) return; // just answered a kick
    const root = bassNote(this.chord.root);
    const third = this.chord.intervals.includes(3) ? 3 : 4;
    const up = { r: 0, e: 0, f: 7, o: 12, t: third, s: 9 }[mark] ?? (kick && pos >= 10 && this.song.style !== 'rock' ? 7 : 0);
    const base = pos === 0 || kick ? 0.95 : mark === 'e' ? 0.62 : 0.8;
    this.playBass(root + up, this.loudness(base), time, this.style.tail);
  }

  keysStep(plan, step, pos, time) {
    if (!this.on.keys) return;
    const L = this.listener;
    const mark = plan.keys[pos];
    if (mark === '.') return;
    if (L.fill && pos !== 0) return; // leave the fill to the drummer
    // With busy hats there is no need to fill the gaps.
    if (mark === 'o' && L.hatRate(step / 4) > 1.5) return;
    const snare = pos !== 0 && L.likely('snare', step) >= 0.5;
    if (snare && this.style.dodge) return;
    const vel = this.loudness((mark === 'X' ? 0.85 : mark === 'o' ? 0.5 : 0.7) * (snare ? 0.75 : 1));
    if (mark >= '1' && mark <= '9') {
      const notes = this.voicing();
      const i = +mark - 1;
      const note = notes[i % notes.length] + 12 * Math.floor(i / notes.length);
      this.play('keys', note, vel, time, time + plan.long * this.tracker.period);
      this.lastKeys = time;
    } else this.playKeys(vel, time, plan.long);
  }

  voicing() { return voiceChord(this.chord, { centre: this.style.centre, spread: this.style === STYLES.funk ? 'close' : 'open' }); }

  playKeys(vel, time, beats) {
    this.releasePart('keys', time);
    for (const note of this.voicing()) this.play('keys', note, vel, time, time + beats * this.tracker.period);
    this.lastKeys = time;
  }

  padStep(pos, time) {
    if (this.listener.section !== 'chorus' || !this.on.pad) return this.releasePart('pad', time);
    if (!this.held.some((h) => h.part === 'pad')) this.playPad(time);
  }

  playPad(time) {
    if (!this.on.pad) return;
    this.releasePart('pad', time);
    for (const note of voiceChord(this.chord, { centre: 67, spread: 'close' })) this.play('pad', note, this.loudness(0.6), time, Infinity);
  }

  // ---- for the screen ------------------------------------------------------

  snapshot(now = this.clock.now()) {
    const tr = this.tracker;
    const L = this.listener;
    const following = tr.following;
    const beat = following ? tr.beatAt(now) : 0;
    const pos = mod(beat - tr.barOrigin, 4);
    const playing = this.status === 'playing';
    let next = null;
    if (this.waitingChord) next = this.waitingChord;
    else if (playing && this.chordsFrom === 'song') next = this.songChord(beat - pos + 4, 0);
    else if (!playing) next = this.playerChord ?? chordInSong(this.song, 'verse', 0);
    return {
      status: this.status, section: L.section, fill: L.fill && following, level: L.level,
      bpm: following ? Math.round(tr.bpm) : null, beat: following ? Math.floor(pos) + 1 : 0, phase: pos % 1,
      barsToGo: this.status === 'ready' ? Math.max(0, this.joinBeat - beat) : 0,
      chord: this.chord, next: next && next !== this.chord && next.symbol !== this.chord?.symbol ? next : null,
      halfTime: L.halfTime, riding: L.timekeeper === 'ride', hatRate: L.hatRate(beat),
    };
  }
}
