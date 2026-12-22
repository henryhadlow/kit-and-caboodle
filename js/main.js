// The page: joins the drums, the band, the sound and the screen together.

import { Band } from './band.js';
import { Sound } from './audio.js';
import { Midi, TARGETS } from './midi.js';
import { Demo } from './demo.js';
import { DRUMS, LESSON } from './kit.js';
import { chordFor } from './harmony.js';
import { SONGS } from './songs.js';

const $ = (s) => document.querySelector(s);
const now = () => performance.now() / 1000;
const band = new Band({ now });
const sound = new Sound();
band.addSink(sound);

// ---- settings, remembered ------------------------------------------------------

const STORE = 'caboodle.settings.v1';
const settings = { song: 'busstop', midiDrums: false, changeAt: 'bar', spice: 1, levels: { ...sound.levels }, on: { ...band.on } };
try {
  const s = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (s) Object.assign(settings, s, { levels: { ...settings.levels, ...s.levels }, on: { ...settings.on, ...s.on } });
} catch { /* start fresh */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* fine without it */ } };

// ---- hitting drums ---------------------------------------------------------------

const lit = new Map(); // drum -> when it was hit
let lastDrum = null;
let crashes = [];

function show(drum) {
  lit.set(drum, now());
  lastDrum = drum;
}

// A person hit something. source is 'screen' or 'midi'.
function strike(drum, vel, time, source) {
  if (demo.running) endDemo();
  if (source === 'screen' || settings.midiDrums) sound.drum(drum, vel);
  show(drum);
  if (countCrashes(drum, time)) return;
  band.hit(drum, vel, time);
}

// Three crashes and nothing else, while the band is resting: next song.
function countCrashes(drum, time) {
  if (drum !== 'crash' || band.status === 'playing' || band.status === 'ready') { crashes = []; return false; }
  crashes = [...crashes.filter((t) => time - t < 2.5), time];
  if (crashes.length < 3) return false;
  crashes = [];
  band.stop();
  pickSong(band.songIndex + 1);
  return true;
}

// ---- demo --------------------------------------------------------------------------

const demo = new Demo({
  now,
  play: (drum, vel, time) => sound.drum(drum, vel, time),
  hit: (drum, vel, time) => { show(drum); band.hit(drum, vel, time); },
  ended: () => paintDemo(),
});
function paintDemo() {
  $('#demoBtn').setAttribute('aria-pressed', demo.running);
  $('#demoBtn').textContent = demo.running ? 'Stop' : 'Demo';
}
function startDemo() { band.stop(); demo.start(band.song); paintDemo(); }
function endDemo() { demo.stop(); band.stop(); paintDemo(); }

// ---- songs and chords ------------------------------------------------------------------

function pickSong(i) {
  const demoing = demo.running;
  band.setSong(i);
  settings.song = band.song.id;
  save();
  sound.setSounds(band.style.sounds);
  if (demoing) startDemo();
  paintSong();
}

let second = false; // Shift, or the "second chord" pad
const degrees = () => (band.song.minor ? [0, 3, 5, 7, 8, 10, 2] : [0, 2, 4, 5, 7, 9, 10]);
const chordOn = (key, alt = second) => chordFor({ tonic: band.song.tonic, minor: band.song.minor, layout: 'static' }, key, { level: band.spice, alt });

const chordHTML = (c) => {
  if (!c) return '';
  const rest = c.symbol.slice(c.rootName.length);
  return `${c.rootName}${rest ? `<small>${rest}</small>` : ''}`;
};

function paintSong() {
  $('#songTitle').textContent = band.song.title;
  $('#songKind').textContent = band.song.kind;
  $('#chordKeys').innerHTML = degrees().map((key, i) => `<button class="chord-key" type="button" data-key="${key}">${chordOn(key).symbol}<small>key ${i + 1}</small></button>`).join('');
}
$('#chordKeys').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-key]');
  if (b) band.chooseChord(+b.dataset.key, second);
});
$('#chordKeys').addEventListener('click', (e) => {
  const b = e.target.closest('[data-key]');
  if (b && e.detail === 0) band.chooseChord(+b.dataset.key, second); // pressed with Enter
});
function setSecond(on) { if (second !== on) { second = on; paintSong(); } }

// ---- MIDI --------------------------------------------------------------------------------

const busy = { drums: 0, keys: 0 };
const midi = new Midi({
  drum: (drum, vel, time) => strike(drum, vel, Math.min(time, now()), 'midi'),
  chord: (key, down) => { if (down) band.chooseChord(key, second); },
  lead: (note, vel, down) => (down ? band.leadOn(note, vel) : band.leadOff(note)),
  control,
  change: () => paintSetup(),
  activity: (name, role) => { if (role in busy) busy[role] = now(); },
  unknown: (name) => { if ($('#ask').hidden) { $('#askName').textContent = name; $('#ask').hidden = false; } },
  lesson: (result, drum) => {
    if (drum) show(drum);
    const name = DRUMS[drum];
    if (result === 'extra') $('#extraSay').textContent = `Got it. That is your ${name.toLowerCase()} too.`;
    else {
      $('#lessonSay').textContent = result === 'learned' ? `Got it: ${name.toLowerCase()}.` : result === 'skipped' ? 'Skipped. On we go.' : drum === 'hatOpen' ? 'Same sound open and closed. That is fine.' : 'I know that one already. Try the next drum.';
      if (!midi.lesson) finishLesson();
    }
  },
});
band.addSink(midi);

const LEVEL_TARGETS = { volume: 'volume', bassVol: 'bass', keysVol: 'keys', padVol: 'pad', leadVol: 'lead', room: 'room' };
function control(target, value, pressed) {
  if (target in LEVEL_TARGETS) setLevel(LEVEL_TARGETS[target], value);
  else if (target === 'spice') setSpice(1 + Math.min(2, Math.floor(value * 3)));
  else if (target === 'second') setSecond(pressed);
  else if (!pressed) return;
  else if (target === 'nextSong') pickSong(band.songIndex + 1);
  else if (target === 'prevSong') pickSong(band.songIndex - 1);
  else if (target === 'songChords') band.songHasChords();
  else if (target === 'stop') { if (demo.running) endDemo(); else band.stop(); }
  else if (target === 'bassOn' || target === 'keysOn' || target === 'padOn') setPart(target.slice(0, -2), !band.on[target.slice(0, -2)]);
}

function setLevel(name, value) { settings.levels[name] = value; sound.setLevel(name, value); save(); const el = $(`#vol-${name}`); if (el) el.value = value; }
function setSpice(n) { if (band.spice === n) return; band.spice = settings.spice = n; save(); $('#spice').value = n; paintSong(); }
function setPart(part, on) {
  band.on[part] = settings.on[part] = on;
  if (!on) band.releasePart(part, now());
  $(`#${part}On`).checked = on;
  save();
}

let trouble = null;
async function connect() { trouble = await midi.connect(); paintSetup(); }

document.querySelectorAll('#ask [data-role]').forEach((b) => b.addEventListener('click', () => {
  midi.setRole($('#askName').textContent, b.dataset.role);
  $('#ask').hidden = true;
}));

// ---- set up ----------------------------------------------------------------------------------

const setup = $('#setup');
const openSetup = () => { paintSetup(); setup.showModal(); };
$('#setupBtn').addEventListener('click', openSetup);
$('#drumLight').addEventListener('click', openSetup);
$('#keysLight').addEventListener('click', openSetup);
$('#setupClose').addEventListener('click', () => setup.close());
setup.addEventListener('close', () => { if (midi.lesson) midi.endLesson(false); midi.teachDrum = null; midi.learning = null; $('#extraSay').textContent = ''; paintLesson(); });
$('#connectBtn').addEventListener('click', connect);

const ROLES = { drums: 'Drum kit', keys: 'Keyboard', off: 'Ignore it', unknown: 'Not sure yet' };
function paintSetup() {
  const list = midi.list();
  for (const [role, id, word] of [['drums', '#drumLight', 'Drums'], ['keys', '#keysLight', 'Keyboard']]) {
    const names = list.filter((d) => d.role === role).map((d) => d.name);
    $(id).classList.toggle('on', names.length > 0);
    $(`${id} .light-text`).textContent = names[0] ?? word;
    $(id).title = names.length ? `${names.join(', ')} is plugged in` : `No ${role === 'drums' ? 'drum kit' : 'keyboard'} plugged in`;
  }
  $('#midiSay').textContent = trouble ?? (!midi.supported ? 'This browser cannot talk to drum kits. Use Chrome, Edge or Firefox on a computer. You can still tap the drums or type.'
    : !midi.access ? 'Plug in your kit and press Connect. Say yes if the browser asks about MIDI.'
      : list.length ? 'Tell me what each one is, so a keyboard never plays the drums by mistake.' : 'I am listening, but nothing is plugged in yet. Check the cable, and that the kit is switched on.');
  $('#connectBtn').hidden = !midi.supported || !!midi.access;
  $('#devices').replaceChildren(...list.map((d) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = d.name;
    const pick = document.createElement('select');
    pick.setAttribute('aria-label', `What is ${d.name}?`);
    for (const [v, text] of Object.entries(ROLES)) if (v !== 'unknown' || d.role === 'unknown') pick.add(new Option(text, v, false, v === d.role));
    pick.addEventListener('change', () => midi.setRole(d.name, pick.value));
    li.append(name, pick);
    return li;
  }));
  $('#output').replaceChildren(new Option('Nothing else', ''), ...midi.ports('outputs').map((p) => new Option(p.name, p.id, false, p.id === midi.outputId)));
  $('#base').value = midi.base;
  $('#learnSay').textContent = midi.learning ? `Now ${TARGETS[midi.learning].knob ? 'move a knob' : 'hit a pad'} on the keyboard for "${TARGETS[midi.learning].label}".` : 'Press Teach, then move a knob or hit a pad on the keyboard.';
  $('#learn').replaceChildren(...Object.entries(TARGETS).map(([target, { label }]) => {
    const li = document.createElement('li');
    li.classList.toggle('waiting', midi.learning === target);
    const has = midi.controlFor(target)?.replace(/^cc:/, 'knob ').replace(/^note:(\d+):(\d+)$/, 'pad, note $2');
    li.append(`${label}${has ? ` (${has})` : ''}`);
    const b = document.createElement('button');
    b.className = 'btn tiny';
    b.type = 'button';
    b.textContent = midi.learning === target ? 'Listening' : 'Teach';
    b.setAttribute('aria-label', `Teach ${label}`);
    b.addEventListener('click', () => midi.learn(midi.learning === target ? null : target));
    li.append(b);
    return li;
  }));
  $('#extraBtn').textContent = midi.teachDrum ? 'Hit it now' : 'Listen';
  paintLesson();
}

function paintLesson() {
  const on = !!midi.lesson;
  $('#lesson').hidden = !on;
  $('#setupMain').hidden = on;
  if (!on) return;
  $('#lessonCount').textContent = `Drum ${midi.lesson.step + 1} of ${LESSON.length}`;
  $('#lessonAsk').textContent = midi.lesson.asking?.ask ?? '';
  $('#lessonBack').disabled = midi.lesson.step === 0;
}
function finishLesson() { $('#extraSay').textContent = 'All learned. I will remember this kit.'; paintLesson(); }
$('#teachBtn').addEventListener('click', async () => {
  if (!midi.access) await connect();
  if (!midi.access) return;
  band.stop();
  $('#lessonSay').textContent = midi.list().some((d) => d.role !== 'keys' && d.role !== 'off') ? '' : 'I cannot see a drum kit yet. Plug it in and it will join by itself.';
  midi.startLesson();
});
$('#lessonSkip').addEventListener('click', () => { midi.lesson.skip(); $('#lessonSay').textContent = ''; if (midi.lesson.done) { midi.endLesson(); finishLesson(); } else paintLesson(); });
$('#lessonBack').addEventListener('click', () => { midi.lesson.back(); $('#lessonSay').textContent = ''; paintLesson(); });
$('#lessonStop').addEventListener('click', () => midi.endLesson(false));
$('#forgetBtn').addEventListener('click', () => { midi.forgetKits(); $('#extraSay').textContent = 'Forgotten. Back to the usual drum notes.'; });
for (const [d, name] of Object.entries(DRUMS)) if (d !== 'perc') $('#extraDrum').add(new Option(name.toLowerCase(), d));
$('#extraBtn').addEventListener('click', () => {
  midi.startTeach($('#extraDrum').value);
  $('#extraSay').textContent = `Hit the part of your kit that should count as ${DRUMS[midi.teachDrum].toLowerCase()}.`;
});

const LEVEL_NAMES = { volume: 'Everything', bass: 'Bass', keys: 'Keys', pad: 'Strings', lead: 'Tune', drums: 'Drums from here', room: 'Echoey room' };
for (const [k, name] of Object.entries(LEVEL_NAMES)) {
  const label = document.createElement('label');
  label.innerHTML = `${name}<input type="range" min="0" max="1" step="0.01" id="vol-${k}">`;
  $('#sliders').append(label);
  const input = label.querySelector('input');
  input.value = settings.levels[k];
  input.addEventListener('input', () => setLevel(k, +input.value));
  sound.setLevel(k, settings.levels[k]);
}
for (const part of ['bass', 'keys', 'pad']) {
  setPart(part, settings.on[part]);
  $(`#${part}On`).addEventListener('change', (e) => setPart(part, e.target.checked));
}
$('#midiDrums').checked = settings.midiDrums;
$('#midiDrums').addEventListener('change', (e) => { settings.midiDrums = e.target.checked; save(); });
band.changeAt = $('#changeAt').value = settings.changeAt;
$('#changeAt').addEventListener('change', (e) => { band.changeAt = settings.changeAt = e.target.value; save(); });
band.spice = settings.spice;
$('#spice').value = settings.spice;
$('#spice').addEventListener('change', (e) => setSpice(+e.target.value));
$('#base').addEventListener('change', (e) => midi.setBase(+e.target.value));
$('#output').addEventListener('change', (e) => midi.setOutput(e.target.value));
$('#resetMap').addEventListener('click', () => midi.resetMap());

// ---- the drums on the screen ---------------------------------------------------------------------

const PADS = [
  // drum, x, y, radius, key, label
  ['crash', 236, 84, 78, 'L', 'Crash'], ['hatOpen', 88, 66, 46, 'H', 'Open'], ['hat', 98, 208, 76, 'J', 'Hi-hat'],
  ['snare', 288, 246, 80, 'F', 'Snare'], ['tom1', 398, 84, 62, 'D', 'High tom'], ['tom2', 540, 84, 62, 'S', 'Mid tom'],
  ['kick', 470, 246, 86, 'space bar', 'Kick'], ['tom3', 654, 240, 80, 'A', 'Floor tom'], ['ride', 790, 118, 96, 'K', 'Ride'],
];
const KEYS = { Space: 'kick', KeyF: 'snare', KeyJ: 'hat', KeyH: 'hatOpen', KeyD: 'tom1', KeyS: 'tom2', KeyA: 'tom3', KeyL: 'crash', KeyK: 'ride' };
const METAL = new Set(['crash', 'hat', 'hatOpen', 'ride']);
$('#kit').innerHTML = PADS.map(([d, x, y, r, key, label]) => `
  <g class="drum ${METAL.has(d) ? 'metal' : 'skin'}" data-drum="${d}" role="button" tabindex="0" aria-label="${DRUMS[d]}">
    <g class="face"><circle class="rim" cx="${x}" cy="${y}" r="${r}"/>${METAL.has(d) ? `<circle class="groove" cx="${x}" cy="${y}" r="${r * 0.72}"/>` : ''}</g>
    <text x="${x}" y="${y + 4}">${label}</text><text class="key" x="${x}" y="${y + 24}">${key}</text>
  </g>`).join('');
const pads = new Map([...document.querySelectorAll('.drum')].map((g) => [g.dataset.drum, g]));
$('#kit').addEventListener('pointerdown', (e) => {
  const g = e.target.closest('.drum');
  if (!g) return;
  e.preventDefault();
  strike(g.dataset.drum, 0.75, e.timeStamp / 1000, 'screen');
});
$('#kit').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.repeat) strike(e.target.dataset.drum, 0.75, e.timeStamp / 1000, 'screen');
});

let tabbing = false;
window.addEventListener('pointerdown', () => { tabbing = false; }, true);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') tabbing = true;
  if (e.key === 'Shift') setSecond(true);
  if (e.ctrlKey || e.metaKey || e.altKey || setup.open || !$('#start').hidden || e.target.matches?.('select, input')) return;
  if (e.code === 'Escape') { if (demo.running) endDemo(); else band.stop(); return; }
  if (e.code === 'ArrowRight') return pickSong(band.songIndex + 1);
  if (e.code === 'ArrowLeft') return pickSong(band.songIndex - 1);
  const drum = KEYS[e.code];
  if (drum) {
    if (e.code === 'Space') { if (tabbing) return; e.preventDefault(); }
    if (!e.repeat) strike(drum, 0.75, e.timeStamp / 1000, 'screen');
    return;
  }
  const n = /^Digit([1-7])$/.exec(e.code);
  if (n && !e.repeat) band.chooseChord(degrees()[n[1] - 1], second);
  if (e.code === 'Digit0') band.songHasChords();
});
window.addEventListener('keyup', (e) => { if (e.key === 'Shift') setSecond(false); });
// Space plays the kick, so do not leave a clicked button waiting for it.
document.addEventListener('click', (e) => { if (e.detail > 0 && !setup.open) e.target.closest('button')?.blur(); });

$('#prevSong').addEventListener('click', () => pickSong(band.songIndex - 1));
$('#nextSong').addEventListener('click', () => pickSong(band.songIndex + 1));
$('#songPicks').addEventListener('click', () => band.songHasChords());
$('#demoBtn').addEventListener('click', () => (demo.running ? endDemo() : startDemo()));
$('#halfBtn').addEventListener('click', () => band.tracker.rescale(0.5));
$('#doubleBtn').addEventListener('click', () => band.tracker.rescale(2));

// ---- the wall ----------------------------------------------------------------------------------------

const SHORT = { kick: 'Kick', hatOpen: 'Open hat', hatFoot: 'Hat pedal', tom2: 'Mid tom', perc: 'Bonk!' };
const last = {};
function put(key, value, how) { if (last[key] !== value) { last[key] = value; how(value); } }
const text = (id, value) => put(id, value, (v) => { $(id).textContent = v; });
const beatEls = [...$('#beats').children];
let encore = 0; // when the band last stopped, for a kind word
band.watch((type) => { if (type === 'stop') encore = now(); });

function words(s, t) {
  if (s.status === 'waiting') {
    return t - encore < 3 && encore ? ['Nice one!', 'Play again whenever you like.'] : ['Play a beat', 'Any beat, any speed. Three crashes for a new song.'];
  }
  if (s.status === 'listening') return ['Listening', 'Keep going. We are finding your speed.'];
  if (s.status === 'ready') return ['Ready…', `In at the next bar: ${Math.max(1, Math.ceil(s.barsToGo))}`];
  if (s.status === 'ringing') return ['And… stop', 'Carry on to bring us straight back.'];
  if (s.fill) return ['Fill!', 'Something new is coming at the next bar.'];
  return s.section === 'chorus' ? ['Chorus', 'Play a fill, or go back to the hi-hat, for the verse.'] : ['Verse', 'Move to the ride, or play a fill, for the chorus.'];
}

function cabSays(s) {
  if (!band.on.bass) return 'Having a rest';
  if (s.status === 'waiting') return 'Asleep. Wake me with a beat.';
  if (s.status === 'listening') return 'Listening for your kick';
  if (s.status === 'ready') return 'Fingers ready';
  if (s.status === 'ringing') return 'Letting it ring';
  return s.fill ? 'Pushing along with your fill' : 'Playing along with your kick';
}
function oodleSays(s) {
  if (!band.on.keys) return 'Having a rest';
  if (s.status === 'waiting') return 'Snoring in tune';
  if (s.status === 'listening') return 'Working out your speed';
  if (s.status === 'ready') return 'Deep breath';
  if (s.status === 'ringing') return 'Letting it ring';
  if (s.fill) return 'All yours!';
  if (s.section === 'chorus') return band.on.pad ? 'Big chords, with strings' : 'Big chords for the chorus';
  return s.hatRate > 1.5 ? 'Leaving room for your cymbals' : 'Filling in the gaps';
}

function paint() {
  const t = now();
  const s = band.snapshot(t);
  const mood = s.status === 'playing' || s.status === 'ringing' ? s.section : 'waiting';
  put('mood', mood, (v) => { document.body.dataset.mood = v; });
  put('fill', s.status === 'playing' && s.fill, (v) => { document.body.dataset.fill = v; });
  const [big, small] = words(s, t);
  text('#section', big);
  text('#hint', small);
  put('chord', chordHTML(s.chord ?? s.next), (v) => { $('#chord').innerHTML = v; });
  text('#nextLabel', s.status === 'playing' || s.status === 'ringing' ? (s.next ? 'then' : '') : 'first chord');
  put('next', s.status === 'playing' ? chordHTML(s.next) : '', (v) => { $('#next').innerHTML = v; });
  beatEls.forEach((el, i) => put(`beat${i}`, s.beat === i + 1 && s.status !== 'ringing', (v) => el.classList.toggle('on', v)));
  text('#bpm', s.bpm ?? '–');
  put('speed', s.bpm === null, (v) => { $('.speed').style.visibility = v ? 'hidden' : ''; });
  text('#lastDrum', lastDrum ? SHORT[lastDrum] ?? DRUMS[lastDrum] : '–');
  put('level', s.status === 'waiting' ? 0 : Math.round(s.level * 40) / 40, (v) => { $('#level').style.transform = `scaleX(${v})`; });
  text('#levelSay', s.status === 'waiting' ? 'how loud' : s.level < 0.45 ? 'nice and soft' : s.level < 0.75 ? 'just right' : 'loud!');
  for (const [d, g] of pads) put(`pad${d}`, t - (lit.get(d) ?? -9) < 0.12, (v) => g.classList.toggle('hit', v));
  put('foot', t - (lit.get('hatFoot') ?? -9) < 0.12, (v) => pads.get('hat').classList.toggle('hit', v));

  const awake = s.status !== 'waiting';
  const playing = s.status === 'playing';
  put('cabAwake', awake && band.on.bass, (v) => $('#cab').classList.toggle('awake', v));
  put('oodleAwake', awake && band.on.keys, (v) => $('#oodle').classList.toggle('awake', v));
  put('cabHop', playing && t > band.lastBass && t - band.lastBass < 0.1, (v) => $('#cab').classList.toggle('hop', v));
  put('oodleHop', playing && t > band.lastKeys && t - band.lastKeys < 0.1, (v) => $('#oodle').classList.toggle('hop', v));
  put('cabAway', !band.on.bass, (v) => $('#cab').classList.toggle('away', v));
  put('oodleAway', !band.on.keys, (v) => $('#oodle').classList.toggle('away', v));
  text('#cabSay', cabSays(s));
  text('#oodleSay', oodleSays(s));

  put('picks', band.chordsFrom === 'song', (v) => $('#songPicks').setAttribute('aria-pressed', v));
  const current = s.chord && `${s.chord.root}${s.chord.type}`;
  const soon = band.waitingChord && `${band.waitingChord.root}${band.waitingChord.type}`;
  put('keys', `${current} ${soon} ${second} ${band.spice} ${band.song.id}`, () => {
    for (const b of $('#chordKeys').children) {
      const c = chordOn(+b.dataset.key);
      const id = `${c.root}${c.type}`;
      b.classList.toggle('now', id === current);
      b.classList.toggle('soon', id === soon);
    }
  });
  for (const [role, id] of [['drums', '#drumLight'], ['keys', '#keysLight']]) put(`busy${role}`, busy[role] && t - busy[role] < 0.12, (v) => $(id).classList.toggle('busy', !!v));
}

// ---- off we go -----------------------------------------------------------------------------------------

function tick() {
  demo.tick();
  band.tick();
  paint();
}
// A worker keeps time even when the tab is in the background.
try {
  const worker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 20);'], { type: 'text/javascript' })));
  worker.onmessage = tick;
} catch { setInterval(tick, 20); }

// Keep the screen on: nobody touches the computer while drumming.
async function stayAwake() { try { await navigator.wakeLock?.request('screen'); } catch { /* not allowed: never mind */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && $('#start').hidden) stayAwake(); });

// Browsers only allow sound after a click or key press.
window.addEventListener('pointerdown', () => { if ($('#start').hidden) sound.start(); }, true);
window.addEventListener('keydown', () => { if ($('#start').hidden) sound.start(); }, true);

async function begin(withDemo) {
  $('#start').hidden = true;
  stayAwake();
  await sound.start().catch(() => {});
  if (withDemo) startDemo();
  if (midi.supported) connect();
  else paintSetup();
}
$('#startBtn').addEventListener('click', () => begin(false));
$('#startDemo').addEventListener('click', () => begin(true));

const saved = SONGS.findIndex((s) => s.id === settings.song);
pickSong(Math.max(0, saved));
paintSetup();
paint();

// Handy from the browser console, and for testing without a kit.
window.caboodle = { band, midi, sound, demo, strike };
