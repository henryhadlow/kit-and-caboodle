// Built-in sounds: a small synth for the band and a drum machine for the
// on-screen drums. Plain Web Audio nodes. The synth is adapted from Notia.
//
// The rest of the program keeps time with performance.now(), because that is
// what MIDI hits are stamped with. context time is worked out from it here so
// that a note is HEARD at the moment asked for, allowing for the delay between
// the browser and the speakers.

const midiToHz = (n) => 440 * 2 ** ((n - 69) / 12);

const SOUNDS = {
  keys: {
    piano: {
      oscs: [{ type: 'triangle', gain: 1 }, { type: 'sine', ratio: 2, gain: 0.3 }, { type: 'sine', ratio: 3, gain: 0.1 }],
      filter: { cutoff: 1300, env: 2600, decay: 0.5, q: 0.4 },
      env: { a: 0.004, d: 2, s: 0, r: 0.2 }, gain: 0.5,
    },
    tines: {
      oscs: [{ type: 'sine', gain: 1 }, { type: 'sine', ratio: 2, gain: 0.14 }, { type: 'sine', ratio: 4, gain: 0.03 }],
      fm: { ratio: 1, index: 0.7, decay: 0.4, sustain: 0.5 },
      env: { a: 0.006, d: 2.4, s: 0, r: 0.22 }, gain: 0.5,
    },
    pluck: {
      oscs: [{ type: 'sawtooth', gain: 0.6 }, { type: 'square', detune: 7, gain: 0.3 }],
      filter: { cutoff: 480, env: 4200, decay: 0.16, q: 2 },
      env: { a: 0.002, d: 0.55, s: 0, r: 0.1 }, gain: 0.42,
    },
    organ: {
      oscs: [{ type: 'sine', gain: 1 }, { type: 'sine', ratio: 2, gain: 0.5 }, { type: 'sine', ratio: 3, gain: 0.28 }, { type: 'sine', ratio: 4, gain: 0.12 }],
      env: { a: 0.006, d: 0.1, s: 1, r: 0.07 }, gain: 0.26,
    },
  },
  bass: {
    round: {
      oscs: [{ type: 'sawtooth', gain: 0.7 }, { type: 'sine', gain: 0.6 }],
      filter: { cutoff: 260, env: 420, decay: 0.3, q: 1 },
      env: { a: 0.006, d: 0.4, s: 0.75, r: 0.12 }, gain: 0.8,
    },
    sub: {
      oscs: [{ type: 'sine', gain: 1 }, { type: 'triangle', gain: 0.35 }],
      env: { a: 0.01, d: 0.3, s: 0.9, r: 0.14 }, gain: 0.55,
    },
    pick: {
      oscs: [{ type: 'square', gain: 0.5 }, { type: 'sawtooth', gain: 0.4 }],
      filter: { cutoff: 260, env: 2000, decay: 0.14, q: 2 },
      env: { a: 0.002, d: 0.5, s: 0.4, r: 0.08 }, gain: 0.7,
    },
  },
  pad: {
    warm: {
      oscs: [{ type: 'sawtooth', detune: -9, gain: 0.5 }, { type: 'sawtooth', detune: 9, gain: 0.5 }, { type: 'sine', ratio: 0.5, gain: 0.3 }],
      filter: { cutoff: 900, env: 0, decay: 1, q: 0.7 },
      env: { a: 0.18, d: 1, s: 0.85, r: 0.7 }, gain: 0.2,
    },
    strings: {
      oscs: [{ type: 'sawtooth', detune: -13, gain: 0.45 }, { type: 'sawtooth', detune: 12, gain: 0.45 }, { type: 'sawtooth', ratio: 2, detune: 4, gain: 0.18 }],
      filter: { cutoff: 2400, env: 0, decay: 1, q: 0.5 },
      env: { a: 0.12, d: 1, s: 0.9, r: 0.5 }, gain: 0.17,
    },
  },
  lead: {
    reed: {
      oscs: [{ type: 'square', gain: 0.5 }, { type: 'sine', gain: 0.5 }],
      filter: { cutoff: 1300, env: 900, decay: 0.25, q: 1.2 },
      env: { a: 0.012, d: 0.5, s: 0.85, r: 0.18 }, gain: 0.42,
    },
  },
};

const MAX_VOICES = 48;

export class Sound {
  constructor() {
    this.ctx = null;
    this.voices = new Map(); // "part:note" -> voices, oldest first
    this.all = new Set();
    this.sounds = { keys: 'piano', bass: 'round', pad: 'strings', lead: 'reed' };
    this.levels = { volume: 0.8, bass: 0.8, keys: 0.75, pad: 0.6, lead: 0.7, drums: 0.8, room: 0.35 };
    this.offset = null;
  }

  get running() { return !!this.ctx && this.ctx.state === 'running'; }

  // Must be called from a click or key press.
  async start() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.build();
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    return this.running;
  }

  build() {
    const ctx = this.ctx;
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.mix = g();
    this.send = g();
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(1.9);
    this.buses = {};
    for (const part of ['keys', 'bass', 'pad', 'lead', 'drums']) {
      this.buses[part] = g();
      this.buses[part].connect(this.mix);
      // Low notes make a room muddy, so the bass stays out of it.
      if (part !== 'bass') { const s = g(part === 'drums' ? 0.35 : 1); this.buses[part].connect(s).connect(this.send); }
    }
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -10;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.15;
    this.master = g(0.8);
    this.mix.connect(this.limiter);
    this.send.connect(this.reverb).connect(this.limiter);
    this.limiter.connect(this.master).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    for (const [k, v] of Object.entries(this.levels)) this.setLevel(k, v);
  }

  impulse(seconds) {
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let smooth = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Noise that darkens as it decays.
        smooth += (Math.random() * 2 - 1 - smooth) * (0.7 - 0.55 * t);
        data[i] = smooth * (1 - t) ** 2.6 * (i < 400 ? i / 400 : 1);
      }
    }
    return buffer;
  }

  setLevel(name, value) {
    this.levels[name] = value;
    if (!this.ctx) return;
    const glide = (p, v) => p.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    if (name === 'volume') glide(this.master.gain, value * value * 1.3);
    else if (name === 'room') glide(this.send.gain, value * value * 1.4);
    else glide(this.buses[name].gain, value * value * 1.5);
  }

  // Pick the band's sounds to suit the song.
  setSounds(sounds) { Object.assign(this.sounds, sounds); }

  // Context time minus performance time, for sound to be heard on time.
  measure() {
    const now = performance.now() / 1000;
    const plain = this.ctx.currentTime - now;
    let heard = plain - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
    const stamp = this.ctx.getOutputTimestamp?.();
    if (stamp?.performanceTime > 0 && stamp.contextTime > 0) {
      const exact = stamp.contextTime - stamp.performanceTime / 1000;
      if (exact <= plain + 0.02 && exact > plain - 0.35) heard = exact;
    }
    // Smooth out the small jumps in the browser's clock, but follow big ones.
    this.offset = this.offset === null || Math.abs(heard - this.offset) > 0.08 ? heard : this.offset + (heard - this.offset) * 0.05;
  }

  at(time) {
    const now = this.ctx.currentTime;
    if (time === undefined) return now;
    return Math.max(now, time + this.offset);
  }

  noteOn(part, note, vel, time) {
    if (!this.running) return;
    this.measure();
    const key = `${part}:${note}`;
    const voice = this.voice(part, SOUNDS[part][this.sounds[part]], note, vel, this.at(time));
    if (!this.voices.has(key)) this.voices.set(key, []);
    this.voices.get(key).push(voice);
    this.all.add(voice);
    if (this.all.size > MAX_VOICES) this.all.values().next().value.release(this.ctx.currentTime, 0.03);
  }

  noteOff(part, note, time) {
    if (!this.ctx || this.offset === null) return;
    this.voices.get(`${part}:${note}`)?.find((v) => !v.released)?.release(this.at(time));
  }

  allOff() {
    if (!this.ctx) return;
    for (const v of this.all) v.release(this.ctx.currentTime, 0.05);
  }

  // ---- drums -------------------------------------------------------------------

  // Straight away, or at a time for the demo.
  drum(name, vel = 0.8, time) {
    if (!this.running) return;
    this.measure();
    const t = this.at(time);
    const v = 0.2 + 0.8 * vel * vel;
    if (name === 'kick') {
      this.thump(t, 150, 46, 0.09, 0.42, v * 1.25);
      this.hiss(t, 'lowpass', 1800, 0.012, v * 0.4);
    } else if (name === 'snare') {
      this.thump(t, 240, 175, 0.03, 0.16, v * 0.6);
      this.hiss(t, 'highpass', 1600, 0.17, v * 0.75);
    } else if (name === 'hat') this.hiss(t, 'highpass', 8000, 0.05, v * 0.42);
    else if (name === 'hatFoot') this.hiss(t, 'highpass', 6500, 0.035, v * 0.3);
    else if (name === 'hatOpen') this.hiss(t, 'highpass', 7200, 0.34, v * 0.4);
    else if (name === 'tom1') this.thump(t, 260, 165, 0.08, 0.32, v * 0.95);
    else if (name === 'tom2') this.thump(t, 200, 120, 0.09, 0.38, v * 0.95);
    else if (name === 'tom3') this.thump(t, 140, 80, 0.1, 0.5, v * 1.05);
    else if (name === 'crash') { this.hiss(t, 'highpass', 4200, 1.5, v * 0.5); this.hiss(t, 'bandpass', 6200, 0.7, v * 0.4); }
    else if (name === 'ride') { this.hiss(t, 'highpass', 8200, 0.45, v * 0.2); this.ting(t, 0.5, v * 0.13); }
    else this.thump(t, 700, 520, 0.02, 0.1, v * 0.5);
  }

  thump(t, from, to, drop, length, level) {
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + drop);
    amp.gain.setValueAtTime(level, t);
    amp.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(amp).connect(this.buses.drums);
    osc.start(t);
    osc.stop(t + length + 0.02);
    osc.onended = () => amp.disconnect();
  }

  hiss(t, type, hz, length, level) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(level, t);
    amp.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(filter).connect(amp).connect(this.buses.drums);
    src.start(t, Math.random());
    src.stop(t + length + 0.02);
    src.onended = () => amp.disconnect();
  }

  // The ring of a ride cymbal: a few high tones that do not agree.
  ting(t, length, level) {
    for (const hz of [3127, 4210, 5441]) {
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = hz;
      amp.gain.setValueAtTime(level * 0.5, t);
      amp.gain.exponentialRampToValueAtTime(0.0005, t + length);
      osc.connect(amp).connect(this.buses.drums);
      osc.start(t);
      osc.stop(t + length + 0.02);
      osc.onended = () => amp.disconnect();
    }
  }

  // ---- synth voices --------------------------------------------------------------

  voice(part, p, note, vel, t) {
    const ctx = this.ctx;
    const hz = midiToHz(note);
    const level = p.gain * (0.25 + 0.75 * vel * vel);
    const { a, d, s, r } = p.env;

    const vca = ctx.createGain();
    vca.gain.setValueAtTime(0, t);
    vca.gain.linearRampToValueAtTime(level, t + a);
    vca.gain.setTargetAtTime(level * s, t + a, d / 3);

    let input = vca;
    let filter = null;
    if (p.filter) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = p.filter.q;
      const base = Math.min(18000, p.filter.cutoff * (1 + hz / 900));
      const peak = Math.min(19000, base + p.filter.env * (0.35 + 0.65 * vel));
      filter.frequency.setValueAtTime(peak, t);
      filter.frequency.setTargetAtTime(base, t, p.filter.decay / 3);
      filter.connect(vca);
      input = filter;
    }

    const sources = [];
    p.oscs.forEach((o, i) => {
      const osc = ctx.createOscillator();
      osc.type = o.type;
      osc.frequency.value = hz * (o.ratio || 1);
      osc.detune.value = o.detune || 0;
      const amp = ctx.createGain();
      amp.gain.value = o.gain;
      osc.connect(amp).connect(input);
      osc.start(t);
      sources.push(osc);
      if (i === 0 && p.fm) {
        const m = ctx.createOscillator();
        m.frequency.value = hz * p.fm.ratio;
        const depth = ctx.createGain();
        const index = p.fm.index * hz * p.fm.ratio * (0.3 + 0.7 * vel);
        depth.gain.setValueAtTime(index, t);
        depth.gain.setTargetAtTime(index * p.fm.sustain, t, p.fm.decay / 3);
        m.connect(depth).connect(osc.frequency);
        m.start(t);
        sources.push(m);
      }
    });
    vca.connect(this.buses[part]);

    const voice = {
      released: false,
      release: (when, fast) => {
        if (voice.released) return;
        voice.released = true;
        const rel = fast ?? r;
        const tr = Math.max(when, t + a + 0.002); // let the attack finish first
        vca.gain.setTargetAtTime(0, tr, rel / 3);
        for (const src of sources) src.stop(tr + rel * 2.5 + 0.05);
      },
    };
    sources[0].onended = () => {
      vca.disconnect();
      this.all.delete(voice);
      const key = `${part}:${note}`;
      const list = this.voices.get(key);
      if (list) {
        const i = list.indexOf(voice);
        if (i >= 0) list.splice(i, 1);
        if (!list.length) this.voices.delete(key);
      }
    };
    // Sounds that die away by themselves free their voice even if still held.
    if (s === 0) for (const src of sources) src.stop(t + a + d * 2.5);
    return voice;
  }
}
