import assert from 'node:assert/strict';
import test from 'node:test';

const { herdrRows, unboundRows, customOmpRows, herdrTakes, searchShortcuts } = await import('./model.js');
const { decodeSend } = await import('./chords.js');
const { ompRows } = await import('./omp.js');

const catalog = new Map([
  ['agent.next', { about: 'Show the next agent.', args: [] }],
  ['space.new', { about: 'Make a space: its name, the folder, optionally an agent; the machine for keys and clicks.', args: [{ name: 'name' }] }],
  ['space.move', { about: 'Move a space.', args: [{ name: 'id', required: true }] }],
  ['terminal.copy', { about: 'Copy the selection.', args: [] }],
  ['window.maximize', { about: 'Maximize the window.', args: [] }],
]);
const bindings = [
  { section: 'global', keys: 'cmd-]', action: 'agent.next' },
  { section: 'global', keys: 'cmd-n', action: 'space.new' },
  { section: 'global', keys: 'cmd-c', action: 'window.maximize' },
  { section: 'terminal', keys: 'cmd-c', action: 'terminal.copy' },
  { section: 'layout:orca', keys: 'cmd-]', action: 'better-sidebar.next-agent' },
  { section: 'layout:orca-moby', keys: 'cmd-]', action: 'better-sidebar.next-agent' },
  { section: 'layout:main', keys: 'cmd-]', action: 'tab.next' },
  { section: 'layout:orca', keys: 'cmd-e', action: 'terminal' },
  { section: 'layout:orca-moby', keys: 'cmd-e', action: 'terminal' },
];
const options = { variants: ['orca', 'orca-moby'],
  disabled: [{ key: 'cmd-e', action: 'mod.open:automations', sections: ['layout:orca', 'layout:orca-moby'] }] };
const rows = () => herdrRows(bindings, catalog, 'orca-moby', options);
const find = (list, action) => list.find((row) => row.raw === action);

test('one row per keybind, saying where it works in the shown layout', () => {
  const list = rows();
  assert.equal(list.filter((row) => row.raw === 'better-sidebar.next-agent').length, 1);
  const states = Object.fromEntries(list.map((row) => [row.raw, [row.works, row.layouts]]));
  assert.deepEqual(states['better-sidebar.next-agent'], ['App and terminal', 'Orca layouts']);
  assert.deepEqual(states['tab.next'], ['Not in your layout', 'main']);
  assert.deepEqual(states['agent.next'], ['Not in your layout', 'Every layout']);
  assert.deepEqual(states['window.maximize'], ['App only', 'Every layout']);
  assert.deepEqual(states['terminal.copy'], ['Terminal only', '']);
  assert.match(find(list, 'agent.next').note, /Next agent \(sidebar order\)/);
});

test('a turned-off keybind keeps its action', () => {
  const off = find(rows(), 'mod.open:automations');
  assert.deepEqual([off.off, off.works, off.title], [true, 'Off', 'Open Automations']);
});

const registry = {
  modCommands: [{ command: 'my-tabs.run-omp-fork' }, { command: 'better-sidebar.new-group' }],
  palette: [{ title: 'Shortcuts', command: 'mod.open:moby-shortcuts', words: 'keys' }],
  commands: [{ id: 'omp-fork', title: 'Fork this OMP session into a new tab', description: "Not OMP's built-in session fork.", apps: ['herdr', 'omp'], ompKey: null }],
};

test('everything without a keybind can get one', () => {
  // Bound commands and commands that need an argument are not offered.
  assert.deepEqual(unboundRows(registry, rows(), catalog).map((row) => row.raw),
    ['better-sidebar.new-group', 'mod.open:moby-shortcuts', 'my-tabs.run-omp-fork']);
});

test('search for fork finds the fork commands and not "Make a space … for keys"', () => {
  const all = [...rows(), ...unboundRows(registry, rows(), catalog), ...customOmpRows(registry), ...ompRows(null)];
  const found = searchShortcuts(all, 'fork').map((row) => row.action);
  for (const action of ['my-tabs.run-omp-fork', '/omp-fork', 'app.session.fork']) assert.ok(found.includes(action), action);
  assert.equal(found.includes('space.new'), false);
  // A typo still finds it, and the keybind of the shown layout ranks first.
  assert.equal(searchShortcuts(rows(), 'nxt agnet')[0].raw, 'better-sidebar.next-agent');
});

test('knows when Herdr takes a chord before OMP', () => {
  assert.equal(herdrTakes('Super+]', rows()).raw, 'better-sidebar.next-agent');
  assert.equal(herdrTakes('Super+E', rows()), null, 'a turned-off keybind reaches the terminal');
  assert.equal(herdrTakes('Alt+P', rows()), null);
});

test('decodes sends and keeps an honest label for unknown sequences', () => {
  const decoded = (text) => decodeSend(text).keys;
  assert.equal(decoded('\u0017'), '⌃W');
  assert.equal(decoded('\u001bb'), '⌥B');
  assert.equal(decoded('\u001b[1;5D'), '⌃←');
  assert.equal(decoded('\u001b[13;2u'), '⇧↩');
  assert.equal(decoded('\u001b[200~'), 'Esc [200~');
  assert.equal(decoded('git status'), null);

  const send = herdrRows([{ section: 'terminal', keys: 'alt-backspace', action: 'send:\u0017' }], catalog, 'orca');
  assert.equal(send[0].title, 'Send ⌃W to the terminal');
  for (const query of ['ctrl w', '⌃W', 'delete previous word', 'alt backspace', '⌥⌫']) {
    assert.equal(searchShortcuts(send, query).length, 1, query);
  }
});
