// Chords from keys.json ("cmd-shift-]"), OMP ("Ctrl+Shift+O") and typed text ("⌘⇧]",
// "cmd shift ]") share one canonical form, so search and conflict checks agree.

const modifierNames = {
  cmd: 'cmd', command: 'cmd', super: 'cmd', meta: 'cmd', '⌘': 'cmd',
  ctrl: 'ctrl', control: 'ctrl', '⌃': 'ctrl',
  alt: 'alt', opt: 'alt', option: 'alt', '⌥': 'alt',
  shift: 'shift', '⇧': 'shift',
  fn: 'fn',
};
const order = ['cmd', 'ctrl', 'alt', 'shift', 'fn'];
const keyAliases = {
  esc: 'escape', '⎋': 'escape', return: 'enter', '↩': 'enter', '⏎': 'enter', '⌫': 'backspace', '⌦': 'delete', '⇥': 'tab',
  '←': 'left', '→': 'right', '↑': 'up', '↓': 'down', page_up: 'pageup', page_down: 'pagedown', pgup: 'pageup', pgdn: 'pagedown',
};
const namedKeys = new Set(['enter', 'escape', 'tab', 'space', 'backspace', 'delete', 'insert', 'left', 'right', 'up', 'down',
  'home', 'end', 'pageup', 'pagedown', ...Array.from({ length: 24 }, (_, i) => `f${i + 1}`)]);

/** { mods: string[], key: string } or null when the text is not one chord. */
export function parseChord(text) {
  let rest = String(text).trim().toLowerCase();
  const mods = new Set();
  for (;;) {
    const match = rest.match(/^(⌘|⌃|⌥|⇧)\s*/) ?? rest.match(/^(command|cmd|super|meta|control|ctrl|option|opt|alt|shift|fn)\s*[-+ ]\s*/);
    if (!match || match[0].length === rest.length) break;
    mods.add(modifierNames[match[1]]);
    rest = rest.slice(match[0].length);
  }
  const key = keyAliases[rest] ?? rest;
  if (!key || (key.length > 1 && !namedKeys.has(key)) || /\s/.test(key)) return null;
  return { mods: order.filter((mod) => mods.has(mod)), key };
}

/** Stable comparison id. Unparsed text compares as itself. */
export function chordId(text) {
  const chord = parseChord(text);
  return chord ? [...chord.mods, chord.key].join('-') : String(text).trim().toLowerCase();
}

const symbols = { ctrl: '⌃', alt: '⌥', shift: '⇧', cmd: '⌘', fn: 'fn ' };
const keyLabels = {
  enter: '↩', escape: 'Esc', tab: '⇥', space: 'Space', backspace: '⌫', delete: '⌦', insert: 'Ins',
  left: '←', right: '→', up: '↑', down: '↓', home: 'Home', end: 'End', pageup: 'PgUp', pagedown: 'PgDn',
};

/** Mac-style label (⌃⌥⇧⌘ order). Unparsed text is returned as written. */
export function formatChord(text) {
  const chord = parseChord(text);
  if (!chord) return String(text);
  const prefix = ['ctrl', 'alt', 'shift', 'cmd', 'fn'].filter((mod) => chord.mods.includes(mod)).map((mod) => symbols[mod]).join('');
  const key = keyLabels[chord.key] ?? (chord.key.length === 1 || /^f\d+$/.test(chord.key) ? chord.key.toUpperCase() : chord.key);
  return prefix + key;
}

const controlUse = {
  a: 'Usually: go to the start of the line (also the tmux or screen prefix).',
  b: 'Usually: move back one character (also the tmux prefix).',
  c: 'Usually: interrupt the running program.',
  d: 'Usually: end input, or delete the next character.',
  e: 'Usually: go to the end of the line.',
  f: 'Usually: move forward one character.',
  k: 'Usually: delete to the end of the line.',
  l: 'Usually: clear or redraw the screen.',
  n: 'Usually: next history entry.',
  p: 'Usually: previous history entry.',
  r: 'Usually: search history backwards.',
  u: 'Usually: delete to the start of the line (zsh deletes the whole line).',
  w: 'Usually: delete the previous word.',
  y: 'Usually: paste the last deleted text.',
  z: 'Usually: suspend the running program.',
};
const metaUse = {
  b: 'Usually: move back one word.',
  f: 'Usually: move forward one word.',
  d: 'Usually: delete the next word.',
  '.': 'Usually: insert the last argument of the previous command.',
};
const csiFinal = { A: 'up', B: 'down', C: 'right', D: 'left', H: 'home', F: 'end' };
const csiTilde = { 2: 'insert', 3: 'delete', 5: 'pageup', 6: 'pagedown' };
const csiCode = { 9: 'tab', 13: 'enter', 27: 'escape', 32: 'space', 127: 'backspace' };

function csiMods(value) {
  const bits = Number(value || 1) - 1;
  return [bits & 4 && 'ctrl', bits & 2 && 'alt', bits & 1 && 'shift', bits & 8 && 'cmd'].filter(Boolean);
}

function escapedSequence(text) {
  return [...text].map((char) => {
    const code = char.charCodeAt(0);
    if (char === '\x1b') return 'Esc ';
    if (code < 32) return `⌃${String.fromCharCode(code + 64)}`;
    return code === 127 ? '⌫' : char;
  }).join('');
}

/**
 * What a `send:` binding types. `keys` is a recognizable key label, or null for plain
 * text. The meaning stays "Usually" wherever the terminal program decides it.
 */
export function decodeSend(text) {
  const label = (mods, key) => formatChord([...mods, key].join('-'));
  if (text === '\r') return { keys: '↩', meaning: 'Presses Enter.' };
  if (text === '\t') return { keys: '⇥', meaning: 'Presses Tab. The program decides what it completes.' };
  if (text === '\x1b') return { keys: 'Esc', meaning: 'Presses Escape.' };
  if (text === '\x7f') return { keys: '⌫', meaning: 'Presses Backspace.' };
  if (text === '\x1b\x7f') return { keys: '⌥⌫', meaning: 'Usually: delete the previous word.' };
  if (text === '\0') return { keys: '⌃Space', meaning: 'The program decides what it does.' };
  if (text.length === 1 && text.charCodeAt(0) < 27) {
    const letter = String.fromCharCode(text.charCodeAt(0) + 96);
    return { keys: label(['ctrl'], letter), meaning: controlUse[letter] ?? 'The terminal program decides what it does.' };
  }
  let match;
  if (text.length === 2 && text[0] === '\x1b' && text[1] >= ' ' && text[1] !== '[' && text[1] !== 'O') {
    const shifted = /[A-Z]/.test(text[1]) ? ['alt', 'shift'] : ['alt'];
    return { keys: label(shifted, text[1].toLowerCase()), meaning: metaUse[text[1]] ?? 'The terminal program decides what it does.' };
  }
  if ((match = text.match(/^\x1b(?:\[|O)(?:1;(\d+))?([ABCDHF])$/))) {
    return { keys: label(csiMods(match[1]), csiFinal[match[2]]), meaning: 'The terminal program decides what it does.' };
  }
  if ((match = text.match(/^\x1b\[(\d+)(?:;(\d+))?~$/)) && csiTilde[match[1]]) {
    return { keys: label(csiMods(match[2]), csiTilde[match[1]]), meaning: 'The terminal program decides what it does.' };
  }
  match = text.match(/^\x1b\[(\d+)(?:;(\d+))?u$/);
  const other = match ? null : text.match(/^\x1b\[27;(\d+);(\d+)~$/);
  if (match || other) {
    const code = Number(match ? match[1] : other[2]);
    const key = csiCode[code] ?? (code > 32 && code < 127 ? String.fromCharCode(code).toLowerCase() : null);
    if (key) return { keys: label(csiMods(match ? match[2] : other[1]), key), meaning: 'Sends this key in the extended keyboard encoding.' };
  }
  if (!/[\x00-\x1f\x7f]/.test(text)) return { keys: null, meaning: `Types “${text}”.` };
  if (/^[^\x00-\x1f\x7f]+\r$/.test(text)) return { keys: null, meaning: `Types “${text.slice(0, -1)}” and presses Enter.` };
  return { keys: escapedSequence(text), meaning: 'A key sequence. The terminal program decides what it does.' };
}
