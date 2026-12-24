import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const { planHerdr, bindingsOf, ompChords } = await import('./edit.js');

const file = {
  global: { 'cmd-]': 'agent.next', 'cmd-n': 'space.new' },
  terminal: { 'alt-backspace': 'send:\u0017' },
  'layout:orca': { 'cmd-]': 'better-sidebar.next-agent', 'cmd-shift-e': 'mod.open:automations' },
  'layout:orca-moby': { 'cmd-]': 'better-sidebar.next-agent' },
  'layout:mine': { 'cmd-]': 'tab.next' },
};
const context = { text: `${JSON.stringify(file, null, 2)}\n`, commands: [] };
const sections = ['layout:orca', 'layout:orca-moby', 'layout:mine'];
const primary = 'layout:orca-moby';
const row = { key: 'cmd-]', raw: 'better-sidebar.next-agent' };
const next = (plan) => JSON.parse(plan.next);
const plan = (change, from = context) => planHerdr(from, { sections, primary, ...change });

test('editing every Orca layout keeps a local override and unrelated keys', () => {
  const edited = plan({ op: 'edit', row, chord: '⌘⇧J' });
  assert.deepEqual(edited.errors, []);
  assert.deepEqual(next(edited)['layout:orca'], { 'cmd-shift-e': 'mod.open:automations', 'cmd-shift-j': row.raw });
  assert.deepEqual(next(edited)['layout:orca-moby'], { 'cmd-shift-j': row.raw });
  assert.deepEqual(next(edited)['layout:mine'], { 'cmd-]': 'tab.next' });
  assert.deepEqual(next(edited).global, file.global);
  assert.ok(edited.notes.includes('⌘] then does: Next agent.'));
});

test('a new keybind replaces the shown layout binding and keeps another layout\'s own', () => {
  const added = plan({ op: 'add', chord: 'cmd+shift+e', action: 'tab.new' });
  assert.deepEqual(added.changes.map((change) => change.section), ['layout:orca-moby', 'layout:mine']);
  assert.match(added.kept[0], /layout:orca keeps its own ⇧⌘E: Open Automations/);

  const replaced = plan({ op: 'add', chord: 'cmd-]', action: 'tab.new' });
  assert.equal(next(replaced)['layout:orca']['cmd-]'], 'tab.new');
  assert.equal(next(replaced)['layout:mine']['cmd-]'], 'tab.next');
  assert.match(replaced.replaced[0], /⌘] did: Next agent \(sidebar order\)/);
});

test('turning a keybind off and on again restores the file', () => {
  const off = plan({ op: 'disable', row });
  assert.equal(next(off)['layout:orca-moby']['cmd-]'], 'terminal');
  assert.equal(next(off)['layout:mine']['cmd-]'], 'tab.next');
  assert.deepEqual(off.notes, ['⌘] then does nothing.']);

  const on = plan({ op: 'enable', row: { ...row, off: true } }, { ...context, text: off.next });
  assert.equal(on.next, context.text);

  const gone = plan({ op: 'delete', row: { ...row, off: true } }, { ...context, text: off.next });
  // A section with no keybind left goes away.
  assert.equal('layout:orca-moby' in next(gone), false);
});

test('delete states what the key does next', () => {
  const layout = plan({ op: 'delete', row });
  assert.deepEqual(layout.notes, ['⌘] then does: Next agent.']);
  const global = planHerdr(context, { op: 'delete', sections: ['global'], row: { key: 'cmd-n', raw: 'space.new' } });
  assert.deepEqual(global.notes, ['⌘N then does nothing.']);
});

test('refuses the reset chord, a missing keybind and a broken file', () => {
  const error = (change, from) => plan({ op: 'add', action: 'tab.new', chord: 'cmd-k', ...change }, from).errors[0];
  assert.match(error({ chord: 'ctrl-alt-shift-escape' }), /reset/);
  assert.match(error({ chord: '' }), /Record a keybind/);
  assert.match(error({ chord: 'cmd-k cmd-s' }), /Record a keybind/);
  assert.match(error({}, { ...context, text: '{' }), /not valid JSON/);
});

test('rebuilds host bindings from the saved text and writes OMP chord names', () => {
  const rows = bindingsOf('{"global":{"cmd-k":{"command":"tab.new","args":{}}}}');
  assert.deepEqual(rows, [{ section: 'global', keys: 'cmd-k', action: '{"command":"tab.new","args":{}}' },
    { section: 'global', keys: 'ctrl-alt-shift-escape', action: 'app.reset' }]);
  assert.deepEqual(ompChords('cmd+shift+k, alt-pageup, n'), ['Super+Shift+K', 'Alt+PageUp', 'n']);
  assert.equal(ompChords('nonsense'), null);
});

test('reads mod handlers, palette entries, Orca variants and the command files', () => {
  const home = mkdtempSync(join(tmpdir(), 'moby-registry-'));
  const put = (path, text) => {
    mkdirSync(join(home, path, '..'), { recursive: true });
    writeFileSync(join(home, path), text);
  };
  const orcaTree = '{"type":"row","children":[{"content":{"mod":"sidebar-nav"}},{"header":"my-tabs"}]}';
  put('app/layouts/orca.json', '{}');
  put('app/layouts/clone.json', orcaTree);
  put('app/layouts/main.json', '{"content":{"mod":"spaces"}}');
  put('app/mods/my-tabs/main.js', 'const c = await nextCommand(); if (c === "close-tab" || e.key === "down") {}');
  put('app/mods/sidebar-nav/views/a.js', 'if ((await nextCommand()) === "new-group") {}');
  put('app/mods/unused/main.js', 'const c = await nextCommand(); if (c === "never") {}');
  put('app/mods/my-menu/mod.json', '{"palette":[{"title":"Menu","command":"mod.open","args":{"name":"my-menu"}}]}');
  put('shortcuts/commands/git-status.json', '{"title":"Git status","command":"git status"}');
  put('shortcuts/commands/broken.json', '{"title":"No command"}');
  try {
    const registry = JSON.parse(execFileSync('bun', ['--no-env-file', fileURLToPath(new URL('./herdr-read.mjs', import.meta.url)),
      join(home, 'app'), join(home, 'shortcuts')], { encoding: 'utf8' }));
    assert.deepEqual(registry.variants, ['clone', 'orca']);
    assert.deepEqual(registry.modCommands.map((entry) => entry.command),
      ['my-tabs.run-git-status', 'my-tabs.close-tab', 'sidebar-nav.new-group']);
    assert.deepEqual(registry.palette.map((entry) => entry.command), ['mod.open:my-menu']);
    assert.deepEqual(registry.commands.map((entry) => [entry.id, entry.apps]), [['git-status', ['herdr']]]);
    assert.match(registry.warnings[0], /broken\.json: The command needs/);
  } finally {
    rmSync(home, { force: true, recursive: true });
  }
});
