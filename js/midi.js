// Web MIDI in and out. Several devices can be plugged in at once: each is a
// drum kit, a keyboard, or left alone, and its messages only ever go one way.
// The browser parts are kept to connect() and bind(), so receive() can be tested.

import { Kit, Lesson } from './kit.js';
import { Devices } from './devices.js';

export const CHANNELS = { keys: 0, bass: 1, pad: 3, lead: 4 }; // MIDI channels 1, 2, 4 and 5, as Notia uses

// What a knob, fader or pad on the keyboard can be tied to.
export const TARGETS = {
  spice: { label: 'Chord spice', knob: true },
  volume: { label: 'Band volume', knob: true },
  bassVol: { label: 'Bass volume', knob: true },
  keysVol: { label: 'Keys volume', knob: true },
  padVol: { label: 'Strings volume', knob: true },
  leadVol: { label: 'Tune volume', knob: true },
  room: { label: 'Echoey room', knob: true },
  second: { label: 'Second chord (hold)' },
  nextSong: { label: 'Next song' },
  prevSong: { label: 'Song before' },
  songChords: { label: 'Song picks the chords' },
  bassOn: { label: 'Bass in or out' },
  keysOn: { label: 'Keys in or out' },
  padOn: { label: 'Strings in or out' },
  stop: { label: 'Stop the band' },
};

// The Arturia MiniLab 3 factory preset, as mapped in Notia and Bum Notes.
// Not checked against the real thing. "cc:<number>" or "note:<channel>:<number>".
export function defaultMap() {
  const map = {
    'cc:1': 'spice', 'cc:7': 'volume', 'cc:64': 'second',
    'cc:82': 'volume', 'cc:83': 'keysVol', 'cc:85': 'padVol', 'cc:17': 'leadVol',
    'cc:74': 'bassVol', 'cc:77': 'room',
  };
  ['second', 'songChords', 'prevSong', 'nextSong', 'bassOn', 'keysOn', 'padOn', 'stop'].forEach((t, i) => { map[`note:10:${36 + i}`] = t; });
  return map;
}

const STORE = 'caboodle.midi.v1';

export class Midi {
  // handlers: drum(drum, vel, time), chord(key, down), lead(note, vel, down),
  //           control(target, value, pressed), change(), activity(name, role), unknown(name), lesson(result)
  constructor(handlers, storage = globalThis.localStorage) {
    this.on = handlers;
    this.storage = storage;
    this.access = null;
    this.output = null;
    this.outputId = '';
    this.map = defaultMap();
    this.base = 48; // the lowest chord key, C3
    this.learning = null;
    this.lesson = null;
    this.lessonDevice = null;
    this.teachDrum = null; // one more sound for this drum
    this.kits = new Map(); // device name -> Kit
    this.learned = {}; // device name -> { note: drum }
    this.held = new Map();
    this.devices = new Devices();
    this.now = () => performance.now() / 1000;
    try {
      const s = JSON.parse(storage?.getItem(STORE) || 'null');
      if (s?.map) this.map = s.map;
      if (s?.roles) this.devices = new Devices(s.roles);
      if (s?.learned) this.learned = s.learned;
      if (Number.isInteger(s?.base)) this.base = s.base;
      if (typeof s?.outputId === 'string') this.outputId = s.outputId;
    } catch { /* nothing saved: use the defaults */ }
  }

  save() {
    try {
      this.storage?.setItem(STORE, JSON.stringify({ map: this.map, roles: this.devices.chosen, learned: this.learned, base: this.base, outputId: this.outputId }));
    } catch { /* fine without it */ }
  }

  get supported() { return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator; }

  // Call from a click. Resolves to an error message, or null.
  async connect() {
    if (!this.supported) return 'This browser cannot talk to drum kits. Chrome, Edge and Firefox on a computer can. Until then, tap the drums or type.';
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (err) {
      return window.top !== window
        ? 'MIDI is blocked inside this preview. Open the page at its own address to plug in a kit.'
        : `The browser said no to MIDI (${err.name}). Allow it in the site settings (the icon left of the address), then press Connect.`;
    }
    this.access.onstatechange = () => this.bind();
    this.bind();
    return null;
  }

  bind() {
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = (e) => this.receive({ name: input.name, maker: input.manufacturer }, e.data, e.timeStamp ? e.timeStamp / 1000 : this.now());
    }
    this.output = this.access.outputs.get(this.outputId) ?? null;
    this.on.change?.();
  }

  ports(kind) {
    return this.access ? [...this.access[kind].values()].filter((p) => p.state === 'connected') : [];
  }

  // Everything plugged in: [{ name, role }]
  list() {
    return this.ports('inputs').map((p) => ({ name: p.name, role: this.devices.role(p.name, p.manufacturer) }));
  }

  setRole(name, role) {
    this.devices.choose(name, role);
    this.letGo(name);
    this.save();
    this.on.change?.();
  }

  setBase(note) { this.base = note; this.save(); this.on.change?.(); }

  // ---- in --------------------------------------------------------------------

  kit(name) {
    if (!this.kits.has(name)) this.kits.set(name, new Kit(this.learned[name]));
    return this.kits.get(name);
  }

  // Every message from every device arrives here. time is in seconds.
  receive({ name, maker }, data, time = this.now()) {
    if (data[0] >= 0xf0) return; // clock and "still here" messages
    const role = this.devices.role(name, maker);
    const struck = (data[0] & 0xf0) === 0x90 && data[2] > 0;
    if (struck && (this.lesson || this.teachDrum) && role !== 'keys' && role !== 'off') return this.teach(name, data[1], time);
    if (role === 'off') return;
    this.on.activity?.(name, role);
    if (role === 'drums') {
      const hit = this.kit(name).receive(data, time);
      if (hit) this.on.drum(hit.drum, hit.vel, time);
    } else if (role === 'keys') this.keyboard(name, data);
    else if (struck) this.on.unknown?.(name);
  }

  // ---- teaching --------------------------------------------------------------

  startLesson() {
    this.lesson = new Lesson();
    this.lessonDevice = null;
    this.teachDrum = null;
    this.on.change?.();
  }

  endLesson(keep = true) {
    if (keep && this.lesson && this.lessonDevice && Object.keys(this.lesson.learned).length) {
      this.learned[this.lessonDevice] = this.lesson.learned;
      this.kits.delete(this.lessonDevice);
      this.devices.choose(this.lessonDevice, 'drums');
      this.save();
    }
    this.lesson = null;
    this.on.change?.();
  }

  // The next thing hit also counts as this drum: a rim, an edge, a second crash.
  startTeach(drum) { this.lesson = null; this.teachDrum = drum; this.on.change?.(); }

  teach(name, note, time) {
    if (this.teachDrum) {
      this.learned[name] = { ...this.learned[name], [note]: this.teachDrum };
      this.kits.delete(name);
      this.devices.choose(name, 'drums');
      const drum = this.teachDrum;
      this.teachDrum = null;
      this.save();
      this.on.lesson?.('extra', drum);
      this.on.change?.();
      return;
    }
    // The first device to answer is the kit; ignore anything else until the end.
    this.lessonDevice ??= name;
    if (name !== this.lessonDevice) return;
    const drum = this.lesson.asking?.drum;
    const result = this.lesson.hit(note, time);
    if (result === 'bounce') return;
    if (this.lesson.done) this.endLesson();
    this.on.lesson?.(result, drum);
    this.on.change?.();
  }

  forgetKits() {
    this.learned = {};
    this.kits.clear();
    this.save();
    this.on.change?.();
  }

  // ---- the second player's keyboard --------------------------------------------

  keyboard(name, data) {
    const [status, d1, d2 = 0] = data;
    const kind = status & 0xf0;
    const ch = (status & 0x0f) + 1;
    if (kind === 0x90 && d2 > 0) this.keyDown(name, ch, d1, d2 / 127);
    else if (kind === 0x80 || kind === 0x90) this.keyUp(`${name}:${ch}:${d1}`);
    else if (kind === 0xb0) {
      const control = `cc:${d1}`;
      if (this.learning) return this.tie(control);
      const target = this.map[control];
      if (target) this.on.control(target, d2 / 127, d2 >= 64);
    }
  }

  keyDown(name, ch, note, vel) {
    const id = `${name}:${ch}:${note}`;
    const control = `note:${ch}:${note}`;
    if (this.learning && !TARGETS[this.learning].knob) return this.tie(control);
    const target = this.map[control];
    if (target) {
      this.on.control(target, 1, true);
      this.held.set(id, () => this.on.control(target, 0, false));
      return;
    }
    if (ch === 10) return; // a pad with nothing on it is not a drum
    const key = note - this.base;
    if (key >= 0 && key < 12) {
      this.on.chord(key, true);
      this.held.set(id, () => this.on.chord(key, false));
    } else if (key >= 12) {
      this.on.lead(note, vel, true);
      this.held.set(id, () => this.on.lead(note, 0, false));
    } else this.on.bassKey?.(note);
  }

  keyUp(id) {
    const release = this.held.get(id);
    this.held.delete(id);
    release?.();
  }

  letGo(name) { for (const id of [...this.held.keys()]) if (id.startsWith(`${name}:`)) this.keyUp(id); }

  learn(target) { this.learning = target; this.on.change?.(); }

  tie(control) {
    for (const [k, t] of Object.entries(this.map)) if (t === this.learning) delete this.map[k];
    this.map[control] = this.learning;
    this.learning = null;
    this.save();
    this.on.change?.();
  }

  resetMap() { this.map = defaultMap(); this.learning = null; this.save(); this.on.change?.(); }

  controlFor(target) { return Object.keys(this.map).find((k) => this.map[k] === target) ?? null; }

  // ---- out: this object is also a sink for the band ------------------------------

  setOutput(id) {
    this.allOff();
    this.outputId = id || '';
    this.output = this.access?.outputs.get(this.outputId) ?? null;
    this.save();
    this.on.change?.();
  }

  send(status, note, vel, time) {
    if (this.output && note >= 0 && note < 128) this.output.send([status, note, vel], Math.max(performance.now(), time * 1000));
  }

  noteOn(part, note, vel, time) { this.send(0x90 | CHANNELS[part], note, Math.max(1, Math.min(127, Math.round(vel * 127))), time); }
  noteOff(part, note, time) { this.send(0x80 | CHANNELS[part], note, 0, time); }

  allOff() {
    if (!this.output) return;
    // Now, and again once anything already on its way has arrived.
    for (const ch of Object.values(CHANNELS)) {
      this.output.send([0xb0 | ch, 123, 0]);
      this.output.send([0xb0 | ch, 123, 0], performance.now() + 200);
    }
  }
}
