import { chordId, decodeSend, formatChord, parseChord } from './chords.js';

const custom = {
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

/** `catalog` is a Map of app command name to its `commands()` entry. */
export function describe(action, catalog) {
  if (action === 'terminal') return { action, title: 'Pass to terminal program', description: 'The app does nothing. The terminal program gets this key.' };
  if (action.startsWith('send:')) {
    const text = action.slice(5);
    const { keys, meaning } = decodeSend(text);
    return { action: `send:${JSON.stringify(text).slice(1, -1)}`, sends: keys, title: keys ? `Send ${keys}` : 'Type text', description: meaning };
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
  const known = Object.hasOwn(custom, name) ? custom[name] : null;
  const about = catalog.get(name)?.about;
  return {
    action: display,
    title: known?.[0] ?? commandTitle(name, value),
    description: known?.[1] ?? (about ? shortAbout(about) : 'No description from Herdr.'),
  };
}

export function focusContexts(bindings) {
  return ['app', 'terminal', ...new Set(bindings.flatMap(({ section }) => section.startsWith('mod:') && section.length > 4 ? [section] : []))];
}

// The one binding the app adds itself. keys.json cannot change it.
export const lockedChord = 'ctrl-alt-shift-escape';
export const isLocked = (key, action) => action === 'app.reset' && chordId(key) === lockedChord;

export function herdrRows(bindings, commands, layout, focus) {
  const catalog = new Map(commands.map((command) => [command.name, command]));
  const winners = new Map();
  const rows = [];
  for (const { section: scope, keys: key, action } of bindings) {
    let priority = 0, status;
    if (scope === 'global') priority = 1;
    else if (scope.startsWith('layout:') && scope.length > 7) {
      if (!layout) status = 'Layout unknown';
      else if (scope === `layout:${layout}`) priority = 2;
      else status = 'Inactive layout';
    } else if (scope === 'terminal') {
      if (focus === 'terminal') priority = 3;
      else status = 'Terminal focus';
    } else if (scope.startsWith('mod:') && scope.length > 4) {
      if (focus === scope) priority = 3;
      else status = 'Mod focus';
    } else status = 'Unknown scope';
    const id = chordId(key);
    rows.push({ source: 'Herdr', ...describe(action, catalog), raw: action, scope, key, chords: [key], priority, status, id, locked: isLocked(key, action) });
    if (priority > 0) {
      const winner = winners.get(id);
      if (!winner || priority > winner.priority) winners.set(id, { scope, priority, tied: false });
      else if (priority === winner.priority) winner.tied = true;
    }
  }
  const unresolvedLayoutKeys = !layout ? new Set(rows.filter((row) => row.status === 'Layout unknown').map((row) => row.id)) : null;
  for (const row of rows) {
    if (row.status) continue;
    const winner = winners.get(row.id);
    if (winner.priority > row.priority) {
      row.status = 'Shadowed';
      row.blockedBy = winner.scope;
    } else if (row.priority === 1 && unresolvedLayoutKeys?.has(row.id)) row.status = 'Context unknown';
    else row.status = winner.tied ? 'Same-scope conflict' : 'Effective';
  }
  return rows.sort((a, b) => b.priority - a.priority || a.key.localeCompare(b.key));
}

/**
 * Custom commands that exist in code but have no keys.json binding, from their real
 * registrations: mod nextCommand() handlers, palette entries and launcher scripts.
 */
export function customRows(registry, bindings, layout) {
  if (!registry) return [];
  const bound = new Set(bindings.map(({ action }) => {
    if (action.startsWith('{')) {
      try { const value = JSON.parse(action); return value.args?.name ? `${value.command}:${value.args.name}` : value.command; } catch { return action; }
    }
    return action;
  }));
  const isBound = (command) => bound.has(command) || [...bound].some((action) => action.startsWith(`${command}:`));
  const row = (action, title, description, scope, status = 'Unbound') => (
    { source: 'Herdr', action, raw: action, title, description, scope, key: 'Unbound', chords: [], status, priority: 0, unbound: true });
  const rows = [];
  for (const { command, mod, layouts } of registry.modCommands) {
    if (isBound(command)) continue;
    const loaded = layouts.length ? `Loaded in: ${layouts.join(', ')}.` : 'No layout loads this mod.';
    rows.push(row(command, custom[command]?.[0] ?? commandTitle(command), `${custom[command]?.[1] ?? `Handled by mods/${mod}.`} ${loaded}`,
      'Mod command', !layout || layouts.includes(layout) ? 'Unbound' : 'Unbound, mod not in this layout'));
  }
  for (const { title, command, words } of registry.palette) {
    if (isBound(command)) continue;
    rows.push(row(command, `Open ${title}`, `Command palette entry.${words ? ` Also found by: ${words}.` : ''}`, 'Palette command'));
  }
  for (const { name, path, menus } of registry.scripts) {
    const menu = menus.length ? ` Or right-click a tab or agent, then Fork session (${menus.join(', ')}).` : '';
    rows.push(row(name, 'Fork OMP session into a new Herdr tab', `Custom command ${path}. Run it in a terminal.${menu} It is not OMP's app.session.fork.`, 'Custom command', 'No key binding'));
  }
  return rows;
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
    const secondary = words(`${row.description} ${row.scope} ${row.status} ${row.source}`);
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
