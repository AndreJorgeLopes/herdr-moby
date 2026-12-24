const custom = {
  'better-sidebar.next-agent': 'Show the next agent in the Orca sidebar order.',
  'better-sidebar.prev-agent': 'Show the previous agent in the Orca sidebar order.',
  'better-sidebar.next-space': 'Show the next space in the Orca sidebar order.',
  'better-sidebar.prev-space': 'Show the previous space in the Orca sidebar order.',
  'better-sidebar.toggle-panel': 'Show or hide the Orca sidebar.',
  'my-tabs.close-tab': 'Close the current Orca tab.',
  'my-tabs.close-pane': 'Close the current Orca pane.',
  'layout.toggle:agents': 'Show or hide the Agents list.',
  'mod.open:automations': 'Open the Automations panel.',
  'mod.open:moby-issues': 'Open the GitHub and GitLab issue chooser.',
  'mod.open:forge-window': 'Open Forge for the current project.',
  'mod.open:better-config': 'Open Mod settings.',
  'mod.open:moby-shortcuts': 'Open this read-only shortcut reference.',
  terminal: 'Pass this key to the terminal program.',
  send: 'Type the configured text into the terminal.',
};

function describe(action, commands) {
  let name, argument, display;
  let binding = action;
  if (typeof binding === 'string' && binding.startsWith('{')) {
    try { binding = JSON.parse(binding); } catch { /* Keep the host's text. */ }
  }
  if (binding && typeof binding.command === 'string') {
    name = binding.command;
    argument = binding.args?.[commands.get(name)?.args?.[0]?.name ?? 'name'];
    display = binding.args && Object.keys(binding.args).length ? `${name} ${JSON.stringify(binding.args)}` : name;
  } else {
    display = String(action);
    const colon = display.indexOf(':');
    name = colon < 0 ? display : display.slice(0, colon);
    argument = colon < 0 ? undefined : display.slice(colon + 1);
  }
  const specific = typeof argument === 'string' ? custom[`${name}:${argument}`] : undefined;
  const description = specific ?? (Object.hasOwn(custom, name) ? custom[name] : commands.get(name)?.about)
    ?? 'No description from Herdr.';
  return { action: name === 'send' ? JSON.stringify(display).slice(1, -1) : display, description };
}

function chord(key) {
  return key.toLowerCase().trim().split(/\s+/).map((part) => {
    const prefix = part.match(/^(?:(?:cmd|ctrl|alt|shift|super|fn)[-+])+/)?.[0] ?? '';
    if (!prefix) return part;
    return prefix.slice(0, -1).split(/[-+]/).sort().join('-') + '-' + part.slice(prefix.length);
  }).join(' ');
}

export function focusContexts(bindings) {
  return ['app', 'terminal', ...new Set(bindings.flatMap(({ section }) => section.startsWith('mod:') && section.length > 4 ? [section] : []))];
}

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
    const id = chord(key);
    rows.push({ ...describe(action, catalog), scope, key, priority, status, id });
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

function matchTerm(term, word) {
  if (word === term) return 8;
  if (term.length >= 2 && word.startsWith(term)) return 6;
  if (aliases.some((group) => group.includes(word) && group.some((alias) =>
    alias === term || (term.length >= 3 && oneEdit(term, alias))))) return 5;
  return term.length >= 3 && oneEdit(term, word) ? 3 : 0;
}

export function searchShortcuts(rows, query) {
  const text = query.trim();
  if (!text) return rows;
  const terms = words(text);
  const key = chord(text);
  const matches = [];
  for (const row of rows) {
    if (row.key.split(', ').some((value) => chord(value) === key)) {
      matches.push([Infinity, row]);
      continue;
    }
    if (!terms.length) continue;
    const primary = words(`${row.key} ${row.action}`);
    const secondary = words(`${row.description} ${row.scope} ${row.status}`);
    let score = 0;
    for (const term of terms) {
      let best = 0;
      for (const word of primary) {
        const value = matchTerm(term, word);
        if (value) best = Math.max(best, value + 2);
      }
      for (const word of secondary) best = Math.max(best, matchTerm(term, word));
      if (!best) { score = 0; break; }
      score += best;
    }
    if (score) matches.push([score, row]);
  }
  return matches.sort((a, b) => b[0] - a[0]).map(([, row]) => row);
}
