// Pure change plans. A plan states the exact keys.json or keybindings.yml change,
// what else holds the chord and what applies after a removal. Nothing here writes.
import { chordId, formatChord, parseChord } from './chords.js';
import { describe, isLocked, lockedChord } from './model.js';
import { legacy, ompRows } from './omp.js';

const escapes = { r: '\r', n: '\n', t: '\t', e: '\x1b', '\\': '\\' };

/** Typed "send:\u0017" or "send:\x1bb" becomes the real control characters. */
export function unescapeSend(action) {
  if (!action.startsWith('send:')) return action;
  return `send:${action.slice(5).replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[rnte\\])/g,
    (_, code) => code.length > 1 ? String.fromCharCode(parseInt(code.slice(1), 16)) : escapes[code])}`;
}

/** The editable form of an action: control characters and backslashes of a send: become escapes. */
export function escapeSend(action) {
  if (!action.startsWith('send:')) return action;
  return `send:${action.slice(5).replace(/[\\\x00-\x1f\x7f]/g,
    (char) => char === '\\' ? '\\\\' : `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)}`;
}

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

/** One entry per identical change, with every section it applies to. */
export function groupChanges(changes) {
  const groups = new Map();
  for (const { section, key, before, after } of changes) {
    const id = JSON.stringify([key, before, after]);
    const group = groups.get(id);
    if (group) group.sections.push(section);
    else groups.set(id, { sections: [section], key, before, after });
  }
  return [...groups.values()];
}

function find(section, id) {
  for (const [key, value] of Object.entries(section ?? {})) if (chordId(key) === id) return { key, value };
  return null;
}

function actionError(action, context, warnings) {
  if (!action) return 'Enter an action.';
  if (action === 'terminal') return null;
  if (action.startsWith('send:')) return action.length > 5 ? null : 'Enter the text that send: types.';
  let name = action.split(':')[0];
  if (action.startsWith('{')) {
    let value;
    try { value = JSON.parse(action); } catch { return 'The action object is not valid JSON.'; }
    if (!value || typeof value.command !== 'string') return 'The action object needs a "command".';
    name = value.command;
  }
  if (context.commands.some((command) => command.name === name)) return null;
  const mod = name.split('.')[0];
  if (context.modCommands.some((entry) => entry.command === name)) return null;
  if (name.includes('.') && context.mods.includes(mod)) {
    warnings.push(`mods/${mod} does not list the command ${name}. The key may do nothing.`);
    return null;
  }
  return `Herdr has no command named ${name}.`;
}

const label = (id) => formatChord(id);
const noFallback = (id) => id.split('-').includes('cmd') ? 'no app action runs' : 'the terminal program gets the key';

/**
 * context: { text, layout, variants, commands, modCommands, mods }
 * change: { op: 'add'|'edit'|'delete', row?: {section, key, action}, scope, chord, action }
 * scope: 'layout' | 'orca' | 'global' | 'terminal' | 'mod:<name>' | 'section'
 */
export function planHerdr(context, change) {
  const plan = { source: 'Herdr', base: context.text, next: null, changes: [], kept: [], conflicts: [], fallback: [], warnings: [], errors: [] };
  const fail = (message) => { plan.errors.push(message); return plan; };
  let file;
  try { file = JSON.parse(context.text); } catch { return fail('keys.json is not valid JSON. Fix it first.'); }
  if (!file || typeof file !== 'object' || Array.isArray(file)) return fail('keys.json must hold an object.');

  const { op, row, scope } = change;
  const catalog = new Map(context.commands.map((command) => [command.name, command]));
  const title = (value) => describe(typeof value === 'string' ? value : JSON.stringify(value), catalog).title;

  let sections;
  if (scope === 'layout') {
    if (!context.layout) return fail('Herdr did not report the shown layout.');
    sections = [`layout:${context.layout}`];
  } else if (scope === 'orca') sections = context.variants.map((name) => `layout:${name}`);
  else if (scope === 'section') sections = [row.section];
  else sections = [scope];
  if (!sections.length) return fail('No layout matches this scope.');

  let id, action;
  if (op !== 'delete') {
    const chord = parseChord(change.chord ?? '');
    if (!chord) return fail('Enter one chord, for example cmd-shift-k or ⌘⇧K.');
    id = [...chord.mods, chord.key].join('-');
    if (id === lockedChord) return fail('Herdr reserves this chord for its reset command.');
    // A send: keeps its trailing spaces; any other action is trimmed.
    action = unescapeSend((change.action ?? '').trimStart());
    if (!action.startsWith('send:')) action = action.trim();
    const problem = actionError(action, context, plan.warnings);
    if (problem) return fail(problem);
  }
  if (op !== 'add' && isLocked(row.key, row.action)) return fail('Herdr adds this binding itself. keys.json cannot change it.');

  const stored = op === 'delete' ? null : action.startsWith('{') ? JSON.parse(action) : action;
  const oldId = op === 'add' ? null : chordId(row.key);
  const set = (section, key, value) => {
    const before = find(file[section], chordId(key));
    file[section] ??= {};
    file[section][before?.key ?? key] = value;
    plan.changes.push({ section, key: before?.key ?? key, before: before?.value, after: value });
    if (before) plan.conflicts.push(`Replaces ${section}: ${label(chordId(key))} → ${title(before.value)}.`);
  };
  const remove = (section, key) => {
    plan.changes.push({ section, key, before: file[section][key], after: undefined });
    delete file[section][key];
  };
  const keep = (section, entry, reason) => plan.kept.push({ section, key: entry?.key, value: entry?.value, reason });

  for (const section of sections) {
    const own = section === row?.section || sections.length === 1;
    const target = id ? find(file[section], id) : null;
    if (op === 'add') {
      if (target && sameAction(target.value, action)) keep(section, target, 'already has this binding');
      else if (target && !own) keep(section, target, `keeps its own ${label(id)} → ${title(target.value)}`);
      else set(section, id, stored);
      continue;
    }
    const old = find(file[section], oldId);
    if (!old || !sameAction(old.value, row.action)) {
      keep(section, old, old ? `keeps its own ${label(oldId)} → ${title(old.value)}` : 'does not have this binding');
      continue;
    }
    if (op === 'delete') { remove(section, old.key); continue; }
    if (id === oldId) {
      if (sameAction(old.value, action)) continue;
      file[section][old.key] = stored;
      plan.changes.push({ section, key: old.key, before: old.value, after: stored });
      continue;
    }
    if (target && !own && !sameAction(target.value, action)) {
      keep(section, target, `keeps its own ${label(id)} → ${title(target.value)}; its old binding stays`);
      continue;
    }
    remove(section, old.key);
    set(section, id, stored);
  }
  if (!plan.changes.length) return fail(op === 'delete' ? 'No section in this scope has this binding.' : 'Nothing changes in this scope.');

  // Cross-section precedence: terminal and mod sections win over layout, layout wins over global.
  const grouped = new Map();
  const note = (list, message, section) => {
    const sectionsFor = grouped.get(message) ?? { list, sections: [] };
    sectionsFor.sections.push(section);
    grouped.set(message, sectionsFor);
  };
  const layoutSections = Object.keys(file).filter((name) => name.startsWith('layout:'));
  for (const { section, key, after } of plan.changes) {
    const chord = chordId(key);
    if (after !== undefined) {
      const global = section === 'global' ? null : find(file.global, chord);
      if (section.startsWith('layout:')) {
        if (global && !sameAction(global.value, after)) note(plan.conflicts, `Wins over global: ${label(chord)} → ${title(global.value)}`, section);
        const terminal = find(file.terminal, chord);
        if (terminal) note(plan.conflicts, `With terminal focus, terminal: ${label(chord)} → ${title(terminal.value)} wins`, section);
      } else if (section === 'global') {
        for (const name of layoutSections) {
          const other = find(file[name], chord);
          if (other && !sameAction(other.value, after)) note(plan.conflicts, `${label(chord)} → ${title(other.value)} still wins`, name);
        }
        const terminal = find(file.terminal, chord);
        if (terminal) note(plan.conflicts, `With terminal focus, terminal: ${label(chord)} → ${title(terminal.value)} wins`, section);
      } else {
        for (const name of ['global', ...layoutSections]) {
          const other = find(file[name], chord);
          if (other) note(plan.conflicts, `While ${section} has focus, this wins over ${label(chord)} → ${title(other.value)}`, name);
        }
      }
      if (!section.startsWith('mod:') && /^(ctrl-|alt-)(shift-)?[a-z0-9]$/.test(chord)) {
        if (!plan.warnings.length) plan.warnings.push(`Terminal programs use ${label(chord)}. This binding takes it from them.`);
      }
      const mod = typeof after === 'string' ? context.modCommands.find((entry) => entry.command === after.split(':')[0]) : null;
      if (mod && section.startsWith('layout:') && !mod.layouts.includes(section.slice(7))) {
        note(plan.warnings, `${mod.mod} is not loaded there, so the key does nothing`, section);
      }
    } else if (!find(file[section], chord)) {
      const global = section === 'global' ? null : find(file.global, chord);
      if (global) note(plan.fallback, `${label(chord)} falls back to global → ${title(global.value)}`, section);
      else if (section === 'global') {
        const own = layoutSections.filter((name) => find(file[name], chord));
        note(plan.fallback, `${label(chord)}: ${noFallback(chord)}${own.length ? `, except in ${own.join(', ')}` : ''}`, section);
      } else note(plan.fallback, `${label(chord)}: ${noFallback(chord)}`, section);
    }
  }
  for (const [message, { list, sections: names }] of grouped) list.push(`${names.join(', ')}: ${message}.`);
  if (plan.fallback.length) plan.fallback.push('Herdr does not restore a shipped default: keys.json is the full keymap.');

  plan.next = JSON.stringify(file, null, 2) + (context.text.endsWith('\n') ? '\n' : '');
  return plan;
}

const ompNames = { cmd: 'Super', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', fn: 'Fn' };
const ompKeys = { pageup: 'PageUp', pagedown: 'PageDown' };

/** "alt+p, f5" → ["Alt+P", "F5"]; null when a part is not a chord. */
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

/** `chords`: a list to set (empty disables the action) or null to remove this profile's remap. */
export function planOmp(snapshot, { action, chords }) {
  const plan = { source: 'OMP', action, chords, conflicts: [], fallback: [], warnings: [], errors: [], kept: [] };
  const fail = (message) => { plan.errors.push(message); return plan; };
  if (!snapshot) return fail('The OMP configuration was not read.');
  if (snapshot.frozen) return fail(`The ${snapshot.profile} profile is frozen. Change the default profile instead.`);
  const current = ompRows(snapshot);
  const before = current.find((row) => row.action === action);
  if (!before) return fail('Choose an OMP action from the list.');

  const entries = (snapshot.own?.entries ?? []).filter(([id]) => (legacy.get(id) ?? id) !== action);
  if (chords === null && entries.length === (snapshot.own?.entries.length ?? 0)) return fail('This profile has no remap for this action.');
  if (chords !== null) entries.push([action, chords.length === 1 ? chords[0] : chords]);
  // The app's script engine has no structuredClone; only `own` changes, so copy just that.
  const rows = ompRows({ ...snapshot, own: { path: snapshot.own?.path ?? snapshot.ownPath, entries } });
  const after = rows.find((row) => row.action === action) ?? { key: 'Removed', status: 'Not in the reference', chords: [] };
  plan.before = `${before.key} (${before.status})`;
  plan.after = `${after.key} (${after.status})`;

  const ids = new Set(after.chords.map(chordId));
  for (const row of rows) {
    if (row.action === action) continue;
    const overlap = row.chords.filter((chord) => ids.has(chordId(chord)));
    if (overlap.length && (row.scope === after.scope || row.scope === 'OMP program' || after.scope === 'OMP program')) {
      plan.conflicts.push(`${overlap.map(formatChord).join(', ')} is also ${row.action} (${row.scope}).`);
    }
  }
  for (const { file, shortcuts } of snapshot.extensions ?? []) {
    for (const { chord } of shortcuts) if (ids.has(chordId(chord))) plan.conflicts.push(`${formatChord(chord)} is also a shortcut of ${file}.`);
  }
  if (chords === null) plan.fallback.push(`Falls back to ${after.key} (${after.status}).`);
  else if (!chords.length) plan.fallback.push('The action stays disabled in this profile until you remove the empty list.');
  if (snapshot.profile === 'default') {
    plan.warnings.push('Named profiles use this file too, unless they set the same action.');
  }
  return plan;
}
