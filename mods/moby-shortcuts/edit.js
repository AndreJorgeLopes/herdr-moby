// Pure change plans. A plan states the exact keys.json or keybindings.yml change,
// what else holds the chord and what applies after a removal. Nothing here writes.
import { chordId, formatChord, parseChord } from './chords.js';
import { describe, isLocked, lockedChord } from './model.js';
import { legacy, ompRows } from './omp.js';

const sorted = (value) => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value;
function canonicalAction(value) {
  if (typeof value === 'string' && !value.startsWith('{')) return value;
  try { return JSON.stringify(sorted(typeof value === 'string' ? JSON.parse(value) : value)); } catch { return String(value); }
}
const sameAction = (left, right) => canonicalAction(left) === canonicalAction(right);

/** keys.json text in the shape of the host's keys(), including the binding the app adds itself. */
export function bindingsOf(text) {
  const rows = Object.entries(JSON.parse(text)).flatMap(([section, bindings]) => Object.entries(bindings)
    .map(([keys, action]) => ({ section, keys, action: typeof action === 'string' ? action : JSON.stringify(action) })));
  return [...rows, { section: 'global', keys: 'ctrl-alt-shift-escape', action: 'app.reset' }];
}

function find(section, id) {
  for (const [key, value] of Object.entries(section ?? {})) if (chordId(key) === id) return { key, value };
  return null;
}

const noFallback = (id) => id.split('-').includes('cmd') ? 'does nothing' : 'goes to the terminal program';

/**
 * context: { text, commands, customs }
 * change: { op: 'add'|'edit'|'delete'|'disable'|'enable', sections, primary, row?: {key, raw, off}, chord?, action? }
 * "add" needs chord and action, "edit" a new chord. The other ops change the row's own
 * binding only, and keep any section that now holds something else. A section whose
 * binding on the new chord differs from `primary`'s is a local override and stays.
 */
export function planHerdr(context, change) {
  const plan = { source: 'Herdr', base: context.text, next: null, changes: [], kept: [], replaced: [], notes: [], errors: [] };
  const fail = (message) => { plan.errors.push(message); return plan; };
  let file;
  try { file = JSON.parse(context.text); } catch { return fail('keys.json is not valid JSON. Fix it first.'); }
  if (!file || typeof file !== 'object' || Array.isArray(file)) return fail('keys.json must hold an object.');

  const { op, row, sections } = change;
  if (!sections?.length) return fail('No layout matches.');
  const catalog = new Map(context.commands.map((command) => [command.name, command]));
  const title = (value) => describe(typeof value === 'string' ? value : JSON.stringify(value), catalog, context.customs).title;
  const moves = op === 'add' || op === 'edit';

  let id = null;
  if (moves) {
    const chord = parseChord(change.chord ?? '');
    if (!chord) return fail('Record a keybind, or type one such as cmd-shift-k.');
    id = [...chord.mods, chord.key].join('-');
    if (id === lockedChord) return fail('Herdr keeps this keybind for its reset command.');
  }
  if (row && isLocked(row.key, row.raw)) return fail('Herdr adds this keybind itself. It cannot change.');
  const action = op === 'add' ? change.action : row.raw;
  const stored = typeof action === 'string' && action.startsWith('{') ? JSON.parse(action) : action;
  const oldId = row ? chordId(row.key) : null;

  // Read before any change: what the shown layout holds on the new chord.
  const common = moves ? find(file[change.primary], id) : null;
  const replaced = new Map();
  const set = (section, key, value) => {
    const before = find(file[section], chordId(key));
    file[section] ??= {};
    file[section][before?.key ?? key] = value;
    plan.changes.push({ section, key: before?.key ?? key, before: before?.value, after: value });
    if (before && moves) replaced.set(title(before.value), chordId(key));
  };
  const keep = (section, reason) => plan.kept.push(`${section} ${reason}.`);
  const override = (section, target) => section !== change.primary && target && !(common && sameAction(target.value, common.value));

  for (const section of sections) {
    const target = moves ? find(file[section], id) : null;
    if (op === 'add') {
      if (target && sameAction(target.value, action)) keep(section, 'already has this keybind');
      else if (override(section, target)) keep(section, `keeps its own ${formatChord(id)}: ${title(target.value)}`);
      else set(section, id, stored);
      continue;
    }
    const old = find(file[section], oldId);
    const expected = op === 'enable' || row.off ? 'terminal' : action;
    if (!old || !sameAction(old.value, expected)) {
      keep(section, old ? `keeps its own ${formatChord(oldId)}: ${title(old.value)}` : 'does not have this keybind');
      continue;
    }
    if (op === 'disable') set(section, old.key, 'terminal');
    else if (op === 'enable') set(section, old.key, stored);
    else if (op === 'delete' || id !== oldId) {
      if (op === 'edit' && override(section, target) && !sameAction(target.value, action)) {
        keep(section, `keeps its own ${formatChord(id)}: ${title(target.value)}`);
        continue;
      }
      plan.changes.push({ section, key: old.key, before: old.value, after: undefined });
      delete file[section][old.key];
      if (op === 'edit') set(section, id, stored);
      else if (!Object.keys(file[section]).length) delete file[section];
    }
  }
  if (!plan.changes.length) return fail('Nothing changes.');
  plan.replaced = [...replaced].map(([name, key]) => `${formatChord(key)} did: ${name}. It will not do that now.`);

  // Terminal wins over layout, layout wins over global.
  const notes = new Set();
  const layouts = Object.keys(file).filter((name) => name.startsWith('layout:'));
  for (const { section, key, after } of plan.changes) {
    const chord = chordId(key);
    const label = formatChord(chord);
    if (op === 'disable') {
      notes.add(`${label} then ${noFallback(chord)}.`);
    } else if (after === undefined) {
      if (find(file[section], chord)) continue; // find() accepts a section that is gone
      const global = section === 'global' ? null : find(file.global, chord);
      // "terminal" is how keys.json holds a turned-off keybind.
      notes.add(global && global.value !== 'terminal' ? `${label} then does: ${title(global.value)}.` : `${label} then ${noFallback(chord)}.`);
    } else if (moves) {
      if (section === 'terminal') {
        const other = [...layouts, 'global'].map((name) => find(file[name], chord)).find(Boolean);
        if (other) notes.add(`In a terminal this wins over ${label}: ${title(other.value)}.`);
      } else {
        const terminal = find(file.terminal, chord);
        if (terminal) notes.add(`In a terminal, ${label} still does: ${title(terminal.value)}.`);
        const global = find(file.global, chord);
        if (global && !sameAction(global.value, after)) notes.add(`It takes over from ${label}: ${title(global.value)}.`);
      }
      if (/^(ctrl-|alt-)(shift-)?[a-z0-9]$/.test(chord)) notes.add(`Terminal programs use ${label}. This keybind takes it from them.`);
    }
  }
  plan.notes = [...notes];
  plan.next = JSON.stringify(file, null, 2) + (context.text.endsWith('\n') ? '\n' : '');
  return plan;
}

const ompNames = { cmd: 'Super', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', fn: 'Fn' };
const ompKeys = { pageup: 'PageUp', pagedown: 'PageDown' };

/** "alt-p" or "alt+p, f5" → ["Alt+P", "F5"]; null when a part is not a chord. */
export function ompChords(text) {
  const chords = [];
  for (const part of text.split(/,\s+/).map((value) => value.trim().replace(/,$/, '') || value.trim()).filter(Boolean)) {
    const chord = parseChord(part);
    if (!chord) return null;
    const key = ompKeys[chord.key] ?? (chord.key.length === 1 ? (chord.mods.length ? chord.key.toUpperCase() : chord.key) : chord.key[0].toUpperCase() + chord.key.slice(1));
    chords.push([...chord.mods.map((mod) => ompNames[mod]), key].join('+'));
  }
  return chords;
}

/** `chords`: a list to set (empty turns the action off) or null to remove the remap. */
export function planOmp(snapshot, { action, chords }) {
  const plan = { source: 'OMP', action, chords, replaced: [], notes: [], kept: [], errors: [] };
  const fail = (message) => { plan.errors.push(message); return plan; };
  if (!snapshot) return fail('The OMP keybindings were not read.');
  if (!ompRows(snapshot).some((row) => row.action === action)) return fail('Unknown OMP action.');

  const before = snapshot.own?.entries ?? [];
  const entries = before.filter(([id]) => (legacy.get(id) ?? id) !== action);
  if (chords === null && entries.length === before.length) return fail('This action has no keybind of yours to delete.');
  if (chords !== null) entries.push([action, chords.length === 1 ? chords[0] : chords]);
  // The app's script engine has no structuredClone; only `own` changes, so copy just that.
  const rows = ompRows({ ...snapshot, own: { path: snapshot.own?.path ?? snapshot.ownPath, entries } });
  const after = rows.find((row) => row.action === action);

  const ids = new Set((after?.chords ?? []).map(chordId));
  for (const row of rows) {
    if (row.action === action) continue;
    const overlap = row.chords.filter((chord) => ids.has(chordId(chord)));
    if (overlap.length && (row.context === after.context || row.context === 'OMP program' || after.context === 'OMP program')) {
      plan.replaced.push(`${overlap.map(formatChord).join(', ')} is also: ${row.title}${row.context === 'OMP program' ? '' : ` (${row.context})`}.`);
    }
  }
  for (const { file, shortcuts } of snapshot.extensions ?? []) {
    for (const { chord } of shortcuts) if (ids.has(chordId(chord))) plan.replaced.push(`${formatChord(chord)} is also a shortcut of ${file}.`);
  }
  if (chords === null) plan.notes.push(after?.chords.length ? `The OMP default comes back: ${after.chords.map(formatChord).join(', ')}.` : 'OMP has no default for it.');
  return plan;
}
