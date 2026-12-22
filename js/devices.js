// Works out what each MIDI device is, from its name. Pure logic.
//
// A device is 'drums', 'keys', 'off' or 'unknown'. What the person says always
// wins. An unknown device is never guessed from the notes it plays, because a
// keyboard's pads send exactly the same notes as a drum kit: the page asks.

const DRUM_NAMES = /drum|\bkit\b|\btd-?\d|v-?drum|\bdtx|alesis (nitro|surge|strike|crimson|command|turbo|debut|dm)|\bnitro\b|\bsurge\b|\bcrimson\b|\bstrike\b|simmons|\bsd ?\d{3,4}|millenium|\bmps-?\d|\bded-?\d|hampback|\bddrum|2box|\bmedeli|\bef?note|\bvad\d|\bmimic\b|lemon|\bxdrum|aeroband|\bhd-?\d{3}|tour(ing)? pro|\bspd\b|octapad|trigger/i;
const KEY_NAMES = /mini ?lab|key|piano|\bmpk|arturia|launch|novation|nektar|impact|oxygen|\bakai|komplete|kontrol|\bkorg|nano|microkey|synth|\bcasio|\bseaboard|\broli|\bcme|xkey|m-audio|axiom|essential|digital piano|\bsl ?mk/i;
const NOT_PLAYED = /through|iac|virtual|\bbus \d|\bmcu\b|din ?thru|\balv\b|daw/i;

export function guessRole(name = '', maker = '') {
  const text = `${maker} ${name}`;
  if (NOT_PLAYED.test(name)) return 'off';
  if (DRUM_NAMES.test(text)) return 'drums';
  if (KEY_NAMES.test(text)) return 'keys';
  return 'unknown';
}

export class Devices {
  constructor(saved = {}) { this.chosen = { ...saved }; } // name -> role

  role(name, maker) { return this.chosen[name] ?? guessRole(name, maker); }
  choose(name, role) { this.chosen[name] = role; }
  known(name) { return name in this.chosen; }
}
