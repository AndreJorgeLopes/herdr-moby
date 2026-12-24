import { chordId, decodeSend, formatChord, parseChord } from './chords.js';

export const runPrefix = 'my-tabs.run-';

const named = {
  'better-sidebar.next-agent': ['Next agent (sidebar order)', 'Show the next agent in the Orca sidebar order.'],
  'better-sidebar.prev-agent': ['Previous agent (sidebar order)', 'Show the previous agent in the Orca sidebar order.'],
  'better-sidebar.next-space': ['Next space (sidebar order)', 'Show the next space in the Orca sidebar order.'],
  'better-sidebar.prev-space': ['Previous space (sidebar order)', 'Show the previous space in the Orca sidebar order.'],
  'better-sidebar.toggle-panel': ['Show or hide the sidebar', 'Show or hide the Orca sidebar.'],
  'better-sidebar.new-group': ['New sidebar folder', 'Ask for a name and make a folder in the sidebar.'],
  'my-tabs.close-tab': ['Close tab', 'Close the current Orca tab.'],
  'my-tabs.close-pane': ['Close pane', 'Close the current Orca pane.'],
};
const modTitles = {
  automations: 'Automations', 'moby-issues': 'Issues chooser', 'forge-window': 'Forge', 'better-config': 'Mod settings',
  'moby-shortcuts': 'Shortcuts',
};

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function commandTitle(name, argument) {
  if (name === 'layout.toggle' && argument) return `Show or hide ${argument}`;
  if (name === 'layout.switch') return argument ? `Switch to layout ${argument}` : 'Switch layout';
  if (name === 'mod.open' && argument) return `Open ${modTitles[argument] ?? argument}`;
  if (/^(tab|space|agent)\.select$/.test(name) && argument) return `Select ${name.split('.')[0]} ${argument}`;
  if (name === 'pane.go') return `Focus pane ${argument ?? ''}`.trim();
  const dot = name.indexOf('.');
  if (dot < 0) return capital(name);
  const noun = name.slice(0, dot).replaceAll('-', ' ');
  const verb = name.slice(dot + 1).replace(/[_-]/g, ' ');
  const title = verb.includes(' ') || noun === 'app' ? verb : `${verb} ${noun}`;
  return capital(argument ? `${title} ${argument}` : title);
}

/** First sentence of the app's command help, without its parenthetical detail. */
function shortAbout(about) {
  let text = about;
  for (let before = ''; before !== text;) { before = text; text = text.replace(/\s*\([^()]*\)/g, ''); }
  const stop = text.search(/[.;](\s|$)/);
  const colon = text.indexOf(':');
  if (colon >= 12 && (stop < 0 || colon < stop)) text = text.slice(0, colon);
  else if (stop >= 0) text = text.slice(0, stop);
  return `${text.trim()}.`;
}

/**
 * Plain words for a keys.json action. `catalog` maps app command names to their
 * `commands()` entry, `customs` maps custom command ids to their definitions.
 */
export function describe(action, catalog, customs = new Map()) {
  if (action === 'terminal') return { action, title: 'Give the key to the terminal program', description: 'Herdr does nothing with this key.' };
  if (action.startsWith('send:')) {
    const text = action.slice(5);
    const { keys, meaning } = decodeSend(text);
    return { action: `send:${JSON.stringify(text).slice(1, -1)}`, sends: keys, title: keys ? `Send ${keys} to the terminal` : 'Type text', description: meaning };
  }
  if (action.startsWith(runPrefix)) {
    const custom = customs.get(action.slice(runPrefix.length));
    return { action, custom: action.slice(runPrefix.length), title: custom?.title ?? action, description: custom?.description ?? 'The command file is missing.' };
  }
  let name, argument, display;
  let binding = action;
  if (binding.startsWith('{')) {
    try { binding = JSON.parse(binding); } catch { /* Keep the host's text. */ }
  }
  if (binding && typeof binding.command === 'string') {
    name = binding.command;
    argument = binding.args?.[catalog.get(name)?.args?.[0]?.name ?? 'name'];
    display = binding.args && Object.keys(binding.args).length ? `${name} ${JSON.stringify(binding.args)}` : name;
  } else {
    display = action;
    const colon = display.indexOf(':');
    name = colon < 0 ? display : display.slice(0, colon);
    argument = colon < 0 ? undefined : display.slice(colon + 1);
  }
  const value = typeof argument === 'string' || typeof argument === 'number' ? String(argument) : undefined;
  const known = Object.hasOwn(named, name) ? named[name] : null;
  const about = catalog.get(name)?.about;
  return {
    action: display,
    title: known?.[0] ?? commandTitle(name, value),
    description: known?.[1] ?? (about ? shortAbout(about) : 'No description from Herdr.'),
  };
}

// The one binding the app adds itself. keys.json cannot change it.
export const lockedChord = 'ctrl-alt-shift-escape';
export const isLocked = (key, action) => action === 'app.reset' && chordId(key) === lockedChord;

/**
 * One row per keybind: the same binding in several layouts is one row. Each row says
 * where the key works in the shown `layout`. `disabled` holds the keybinds turned off,
 * which keys.json stores as "terminal".
 */
export function herdrRows(bindings, catalog, layout, { customs = new Map(), disabled = [], variants = [] } = {}) {
  const groups = new Map();
  for (const { section, keys: key, action } of bindings) {
    const id = chordId(key);
    const off = action === 'terminal' && disabled.find((entry) => chordId(entry.key) === id && entry.sections.includes(section));
    const raw = off ? off.action : action;
    const kind = section.startsWith('layout:') ? 'layout' : section;
    const group = JSON.stringify([id, raw, kind, Boolean(off)]);
    let row = groups.get(group);
    if (!row) {
      groups.set(group, row = { source: 'Herdr', ...describe(raw, catalog, customs), raw, key, id, kind, chords: [key], sections: [],
        off: Boolean(off), locked: isLocked(key, raw) });
    }
    row.sections.push(section);
  }
  const rows = [...groups.values()];
  const own = `layout:${layout}`;
  const winner = (id, kinds) => {
    for (const kind of kinds) {
      const found = rows.find((row) => row.id === id && !row.off && (kind === 'layout' ? row.sections.includes(own) : row.kind === kind));
      if (found) return found;
    }
    return null;
  };
  for (const row of rows) {
    row.layouts = layoutText(row, variants);
    row.here = row.kind !== 'layout' || row.sections.includes(own);
    row.note = '';
    if (row.off) row.works = 'Off';
    else if (row.kind === 'terminal' || row.raw === 'terminal') row.works = 'Terminal only';
    else if (row.kind.startsWith('mod:')) row.works = `Only in the ${row.kind.slice(4)} view`;
    else if (!row.here) {
      row.works = 'Not in your layout';
    } else {
      const above = row.kind === 'global' ? winner(row.id, ['layout']) : null;
      const inTerminal = winner(row.id, ['terminal']);
      if (above) {
        row.works = 'Not in your layout';
        row.note = `Your layout uses ${formatChord(row.key)} for: ${above.title}.`;
        row.here = false;
      } else if (inTerminal) {
        row.works = 'App only';
        row.note = `In a terminal, this key does: ${inTerminal.title}.`;
      } else row.works = 'App and terminal';
    }
  }
  return rows.sort((a, b) => b.here - a.here || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
}

function layoutText(row, variants) {
  if (row.kind === 'global') return 'Every layout';
  if (row.kind !== 'layout') return '';
  const names = row.sections.map((section) => section.slice(7));
  if (variants.length > 1 && variants.every((name) => names.includes(name))) {
    const others = names.filter((name) => !variants.includes(name));
    return others.length ? `Orca layouts, ${others.join(', ')}` : 'Orca layouts';
  }
  return names.join(', ');
}

/** The action a keys.json value runs, without its argument object. */
function boundName(action) {
  if (!action.startsWith('{')) return action;
  try {
    const value = JSON.parse(action);
    return value.args?.name ? `${value.command}:${value.args.name}` : value.command;
  } catch {
    return action;
  }
}

/**
 * Everything that can have a keybind and has none: app commands, mod commands, palette
 * entries and custom commands. A custom command for OMP gets its own OMP row.
 */
export function unboundRows(registry, herdr, catalog) {
  const bound = new Set(herdr.map((row) => boundName(row.raw)));
  const taken = (name) => bound.has(name) || [...bound].some((action) => action.startsWith(`${name}:`));
  const row = (raw, title, description, extra) => ({ source: 'Herdr', action: raw, raw, title, description, key: '', chords: [],
    works: 'No keybind yet', layouts: '', note: '', here: true, unbound: true, ...extra });
  const rows = [];
  for (const [name, command] of catalog) {
    if (name === 'app.reset' || command.args?.some((arg) => arg.required) || taken(name)) continue;
    const about = describe(name, catalog);
    rows.push(row(name, about.title, about.description));
  }
  for (const { command } of registry?.modCommands ?? []) {
    if (command.startsWith(runPrefix) || taken(command)) continue;
    const about = describe(command, catalog);
    rows.push(row(command, about.title, named[command]?.[1] ?? `Handled by the ${command.split('.')[0]} mod.`));
  }
  for (const { title, command, words } of registry?.palette ?? []) {
    if (catalog.has(command) || taken(command)) continue;
    rows.push(row(command, `Open ${title}`, `Command palette entry.${words ? ` Also found by: ${words}.` : ''}`));
  }
  for (const custom of registry?.commands ?? []) {
    const action = `${runPrefix}${custom.id}`;
    if (custom.apps.includes('herdr') && !taken(action)) rows.push(row(action, custom.title, custom.description, { custom: custom.id }));
  }
  return rows;
}

/** OMP rows for the custom commands that run inside OMP. */
export function customOmpRows(registry) {
  return (registry?.commands ?? []).filter((custom) => custom.apps.includes('omp')).map((custom) => {
    const chords = custom.ompKey ? [custom.ompKey] : [];
    return { source: 'OMP', action: `/${custom.id}`, custom: custom.id, title: custom.title,
      description: `The same command inside OMP: type /${custom.id}, or give it an OMP keybind.`,
      chords, key: custom.ompKey ?? '', works: 'Terminal (OMP)', layouts: '', note: '', here: true, unbound: !chords.length };
  });
}

/** An OMP key never arrives when Herdr binds the same chord in the terminal. */
export function herdrTakes(chord, herdr) {
  const id = chordId(chord);
  return herdr.find((row) => row.id === id && row.here && !row.off && !row.unbound && row.raw !== 'terminal'
    && (row.works === 'App and terminal' || row.kind === 'terminal')) ?? null;
}

const aliases = [
  ['agent', 'agents', 'session', 'sessions'],
  ['prev', 'previous', 'prior'],
  ['find', 'search', 'filter'],
  ['shortcut', 'shortcuts', 'hotkey', 'hotkeys', 'keybind', 'keybinds', 'keybinding', 'keybindings'],
];
const words = (text) => text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z0-9]+/g) ?? [];

function oneEdit(left, right) {
  if (Math.abs(left.length - right.length) > 1) return false;
  if (left.length > right.length) [left, right] = [right, left];
  let i = 0;
  while (i < left.length && left[i] === right[i]) i++;
  if (left.length < right.length) return left.slice(i) === right.slice(i + 1);
  return left.slice(i + 1) === right.slice(i + 1)
    || (left[i] === right[i + 1] && left[i + 1] === right[i] && left.slice(i + 2) === right.slice(i + 2));
}

// A typo keeps the first letter and lands on a real word: "fork" is not "for" or "work".
const typo = (term, word) => term.length >= 3 && word.length >= 4 && term[0] === word[0] && oneEdit(term, word);

function matchTerm(term, word, fuzzy) {
  if (word === term) return 8;
  if (term.length >= 2 && word.startsWith(term)) return 6;
  if (aliases.some((group) => group.includes(word) && group.some((alias) => alias === term || (fuzzy && typo(term, alias))))) return 5;
  return fuzzy && typo(term, word) ? 3 : 0;
}

function score(rows, terms, fuzzy) {
  const matches = [];
  for (const row of rows) {
    const keys = row.chords.flatMap((chord) => [chord, formatChord(chord)]);
    const primary = words(`${keys.join(' ')} ${row.title} ${row.action}`);
    const secondary = words(`${row.description} ${row.works} ${row.layouts} ${row.source}`);
    let total = 0;
    for (const term of terms) {
      let best = 0;
      for (const word of primary) {
        const value = matchTerm(term, word, fuzzy);
        if (value) best = Math.max(best, value + 2);
      }
      for (const word of secondary) best = Math.max(best, matchTerm(term, word, false));
      if (!best) { total = 0; break; }
      total += best;
    }
    if (total) matches.push([total, row]);
  }
  return matches.sort((a, b) => b[0] - a[0]).map(([, row]) => row);
}

/** Exact and prefix matches first. Typo matching runs only when they find nothing. */
export function searchShortcuts(rows, query) {
  const text = query.trim();
  if (!text) return rows;
  const chord = parseChord(text);
  if (chord && (chord.mods.length || /^f\d+$/.test(chord.key))) {
    const id = chordId(text);
    const bound = rows.filter((row) => row.chords.some((value) => chordId(value) === id));
    const sending = rows.filter((row) => row.sends && chordId(row.sends) === id && !bound.includes(row));
    if (bound.length || sending.length) return [...bound, ...sending];
  }
  const terms = words(text);
  if (!terms.length) return rows.filter((row) => row.chords.some((value) => chordId(value) === chordId(text)));
  const strict = score(rows, terms, false);
  return strict.length ? strict : score(rows, terms, true);
}
