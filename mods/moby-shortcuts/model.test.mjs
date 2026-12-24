import assert from 'node:assert/strict';
import test from 'node:test';

const { herdrRows, customRows, searchShortcuts, focusContexts } = await import('./model.js');
const { decodeSend } = await import('./chords.js');
const { ompRows } = await import('./omp.js');
const bindings = [
  { section: 'global', keys: 'cmd-]', action: 'agent.next' },
  { section: 'layout:orca', keys: 'cmd-]', action: 'better-sidebar.next-agent' },
  { section: 'layout:orca-b', keys: 'cmd-]', action: 'tab.next' },
  { section: 'terminal', keys: 'cmd-]', action: 'terminal' },
  { section: 'mod:editor', keys: 'cmd-]', action: 'editor.next' },
  { section: 'future', keys: 'cmd-]', action: 'future.next' },
  { section: 'global', keys: 'cmd-k', action: '{"command":"layout.resize","args":{"id":"sidebar","px":200}}' },
];
const commands = [
  { name: 'agent.next', about: 'Show the next agent.' },
  { name: 'layout.resize', about: 'Change the size of a layout block.' },
];
const rowsIn = (focus) => herdrRows(bindings, commands, 'orca', focus);
const states = (focus) => Object.fromEntries(rowsIn(focus).filter((r) => r.key === 'cmd-]').map((r) => [r.scope, r.status]));

test('reports configured winners for layout and terminal without folding away losing keys', () => {
  assert.deepEqual(states('app'), {
    global: 'Shadowed', 'layout:orca': 'Effective', 'layout:orca-b': 'Inactive layout',
    terminal: 'Terminal focus', 'mod:editor': 'Mod focus', future: 'Unknown scope',
  });
  assert.deepEqual(states('terminal'), {
    global: 'Shadowed', 'layout:orca': 'Shadowed', 'layout:orca-b': 'Inactive layout',
    terminal: 'Effective', 'mod:editor': 'Mod focus', future: 'Unknown scope',
  });
  assert.equal(rowsIn('terminal').find((r) => r.scope === 'global').blockedBy, 'terminal');
});

test('evaluates named mod focus without applying terminal or other mod bindings', () => {
  assert.deepEqual(focusContexts(bindings), ['app', 'terminal', 'mod:editor']);
  assert.deepEqual(states('mod:editor'), {
    global: 'Shadowed', 'layout:orca': 'Shadowed', 'layout:orca-b': 'Inactive layout',
    terminal: 'Terminal focus', 'mod:editor': 'Effective', future: 'Unknown scope',
  });
});

test('does not guess a layout when the host does not report one', () => {
  const rows = herdrRows(bindings, commands, null, 'app');
  assert.equal(rows.find((r) => r.scope === 'layout:orca').status, 'Layout unknown');
  assert.equal(rows.find((r) => r.scope === 'global' && r.key === 'cmd-]').status, 'Context unknown');
  assert.equal(rows.find((r) => r.scope === 'global' && r.key === 'cmd-k').status, 'Effective');
});

test('describes built-ins from the command catalog and keeps typed arguments', () => {
  const row = rowsIn('app').find((r) => r.key === 'cmd-k');
  assert.equal(row.action, 'layout.resize {"id":"sidebar","px":200}');
  assert.equal(row.description, 'Change the size of a layout block.');
  assert.equal(rowsIn('app').find((r) => r.scope === 'global' && r.key === 'cmd-]').description, 'Show the next agent.');
});

test('finds next agent by session synonym or transposed letters and ranks the winner first', () => {
  const rows = rowsIn('app');
  for (const query of ['next session', 'next', 'nxt agnet', 'nex sessoin']) {
    assert.equal(searchShortcuts(rows, query)[0]?.action, 'better-sidebar.next-agent', query);
  }
  assert.equal(searchShortcuts(rows, 'resize sidebar')[0]?.action, 'layout.resize {"id":"sidebar","px":200}');
  assert.equal(searchShortcuts(rows, 'cmd+]')[0]?.key, 'cmd-]');
  assert.deepEqual(searchShortcuts(rows, 'billing report'), []);
});

const registry = {
  modCommands: [{ command: 'better-sidebar.new-group', mod: 'better-sidebar', layouts: ['orca'] },
    { command: 'better-sidebar.next-agent', mod: 'better-sidebar', layouts: ['orca'] }],
  palette: [{ title: 'Shortcuts', command: 'mod.open:moby-shortcuts', words: 'keys' }],
  scripts: [{ name: 'omp-fork', path: '~/.local/bin/omp-fork', menus: ['my-menu'] }],
};

test('search for fork finds the fork commands and not "Make a space … for keys"', () => {
  const spaceNew = { name: 'space.new', args: [{ name: 'name' }],
    about: 'Make a space: its name (default: none), the folder, optionally an agent; the machine for keys and clicks, work and form.' };
  const herdr = herdrRows([{ section: 'global', keys: 'cmd-n', action: 'space.new' }], [spaceNew], 'orca', 'app');
  const rows = [...herdr, ...customRows(registry, [], 'orca'), ...ompRows(null)];
  const found = searchShortcuts(rows, 'fork').map((row) => [row.source, row.action]);
  assert.deepEqual(found.slice(0, 2), [['Herdr', 'omp-fork'], ['OMP', 'app.session.fork']]);
  assert.equal(found.some(([, action]) => action === 'space.new'), false);
  const builtIn = searchShortcuts(rows, 'fork').find((row) => row.action === 'app.session.fork');
  assert.equal(builtIn.key, 'Unbound');
  assert.match(builtIn.description, /not the custom omp-fork/);
});

test('lists only unbound custom commands, labelled from their registrations', () => {
  const rows = customRows(registry, [{ section: 'layout:orca', keys: 'cmd-]', action: 'better-sidebar.next-agent' }], 'main');
  assert.deepEqual(rows.map((row) => [row.action, row.key, row.status]), [
    ['better-sidebar.new-group', 'Unbound', 'Unbound, mod not in this layout'],
    ['mod.open:moby-shortcuts', 'Unbound', 'Unbound'],
    ['omp-fork', 'Unbound', 'No key binding'],
  ]);
});

test('decodes sends and keeps an honest label for unknown sequences', () => {
  const decoded = (text) => decodeSend(text).keys;
  assert.equal(decoded('\u0017'), '⌃W');
  assert.equal(decoded('\u001bb'), '⌥B');
  assert.equal(decoded('\u001b[1;5D'), '⌃←');
  assert.equal(decoded('\u001b[13;2u'), '⇧↩');
  assert.equal(decoded('\u001b[200~'), 'Esc [200~');
  assert.equal(decoded('git status'), null);
  assert.match(decodeSend('\u0015').meaning, /^Usually/);

  const rows = herdrRows([{ section: 'terminal', keys: 'alt-backspace', action: 'send:\u0017' }], [], 'orca', 'terminal');
  assert.equal(rows[0].title, 'Send ⌃W');
  assert.equal(rows[0].action, 'send:\\u0017');
  for (const query of ['ctrl w', '⌃W', 'delete previous word', 'alt backspace', '⌥⌫']) {
    assert.equal(searchShortcuts(rows, query).length, 1, query);
  }
});
