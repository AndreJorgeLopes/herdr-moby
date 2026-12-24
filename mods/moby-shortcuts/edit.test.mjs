import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const { planHerdr, bindingsOf, ompChords, escapeSend, unescapeSend } = await import('./edit.js');

const file = {
  global: { 'cmd-]': 'agent.next', 'cmd-n': 'space.new' },
  terminal: { 'alt-backspace': 'send:\u0017' },
  'layout:orca': { 'cmd-]': 'better-sidebar.next-agent', 'cmd-shift-e': 'mod.open:automations' },
  'layout:orca-b3': { 'cmd-]': 'better-sidebar.next-agent' },
  'layout:mine': { 'cmd-]': 'tab.next' },
};
const context = {
  text: `${JSON.stringify(file, null, 2)}\n`, layout: 'orca-b3', variants: ['orca', 'orca-b3', 'mine'],
  commands: ['agent.next', 'space.new', 'tab.next', 'tab.new', 'mod.open', 'layout.resize', 'app.reset']
    .map((name) => ({ name, args: [], about: `${name}.` })),
  modCommands: [{ command: 'better-sidebar.next-agent', mod: 'better-sidebar', layouts: ['orca', 'orca-b3', 'mine'] }],
  mods: ['better-sidebar'],
};
const next = (plan) => JSON.parse(plan.next);

test('editing every Orca layout keeps a local override and unrelated keys', () => {
  const row = { section: 'layout:orca-b3', key: 'cmd-]', action: 'better-sidebar.next-agent' };
  const plan = planHerdr(context, { op: 'edit', row, scope: 'orca', chord: '⌘⇧J', action: row.action });
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(next(plan)['layout:orca'], { 'cmd-shift-e': 'mod.open:automations', 'cmd-shift-j': row.action });
  assert.deepEqual(next(plan)['layout:orca-b3'], { 'cmd-shift-j': row.action });
  assert.deepEqual(next(plan)['layout:mine'], { 'cmd-]': 'tab.next' });
  assert.deepEqual(plan.kept.map((item) => item.section), ['layout:mine']);
  assert.deepEqual(next(plan).global, file.global);
  assert.deepEqual(plan.fallback.slice(0, 1), ['layout:orca, layout:orca-b3: ⌘] falls back to global → Next agent.']);
});

test('adding a chord across variants skips a layout that already uses it', () => {
  const plan = planHerdr(context, { op: 'add', scope: 'orca', chord: 'cmd+shift+e', action: 'tab.new' });
  assert.deepEqual(plan.changes.map((change) => change.section), ['layout:orca-b3', 'layout:mine']);
  assert.match(plan.kept[0].reason, /keeps its own ⇧⌘E/);
  assert.equal(next(plan)['layout:orca']['cmd-shift-e'], 'mod.open:automations');
});

test('delete states what applies next, and a global change states which layouts still win', () => {
  const removed = planHerdr(context, { op: 'delete', scope: 'section', row: { section: 'global', key: 'cmd-n', action: 'space.new' } });
  assert.equal('cmd-n' in next(removed).global, false);
  assert.match(removed.fallback[0], /⌘N: no app action runs/);

  const global = planHerdr(context, { op: 'add', scope: 'global', chord: 'cmd-]', action: 'tab.new' });
  assert.match(global.conflicts[0], /^Replaces global: ⌘] → Next agent/);
  assert.ok(global.conflicts.some((line) => line.startsWith('layout:mine: ⌘] → Next tab still wins')));
});

test('edits a send by its typed escape and warns when a chord takes a terminal key', () => {
  const row = { section: 'terminal', key: 'alt-backspace', action: 'send:\u0017' };
  const plan = planHerdr(context, { op: 'edit', row, scope: 'section', chord: 'alt-backspace', action: 'send:\\x1b\\x7f' });
  assert.equal(next(plan).terminal['alt-backspace'], 'send:\u001b\u007f');
  for (const send of ['send:\u001bb', 'send:C:\\new\\u0017 ', 'send:\r']) assert.equal(unescapeSend(escapeSend(send)), send);
  const taken = planHerdr(context, { op: 'add', scope: 'global', chord: 'ctrl-w', action: 'tab.new' });
  assert.match(taken.warnings[0], /Terminal programs use ⌃W/);
});

test('refuses unknown commands, the reset chord and a broken file', () => {
  const add = (overrides, from = context) => planHerdr(from, { op: 'add', scope: 'global', chord: 'cmd-k', action: 'tab.new', ...overrides }).errors[0];
  assert.match(add({ action: 'tab.fork' }), /no command named tab\.fork/);
  assert.match(add({ action: 'omp-fork' }), /no command named omp-fork/);
  assert.match(add({ chord: 'ctrl-alt-shift-escape' }), /reserves/);
  assert.match(add({ chord: 'cmd-k cmd-s' }), /one chord/);
  assert.match(add({}, { ...context, text: '{' }), /not valid JSON/);
  assert.equal(add({ action: '{"command":"layout.resize","args":{"id":"sidebar","px":200}}' }), undefined);
});

test('rebuilds host bindings from the saved text and writes OMP chord names', () => {
  const rows = bindingsOf('{"global":{"cmd-k":{"command":"tab.new","args":{}}}}');
  assert.deepEqual(rows, [{ section: 'global', keys: 'cmd-k', action: '{"command":"tab.new","args":{}}' },
    { section: 'global', keys: 'ctrl-alt-shift-escape', action: 'app.reset' }]);
  assert.deepEqual(ompChords('cmd+shift+k, alt+pageup, n'), ['Super+Shift+K', 'Alt+PageUp', 'n']);
  assert.equal(ompChords('nonsense'), null);
});

test('reads mod handlers, palette entries, the fork launcher and Orca variants from real files', () => {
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
  put('app/mods/my-menu/main.js', 'exec("omp-fork", [])');
  put('app/mods/my-menu/mod.json', '{"palette":[{"title":"Menu","command":"mod.open","args":{"name":"my-menu"}}]}');
  put('.local/bin/omp-fork', '#!/bin/sh\n');
  try {
    const registry = JSON.parse(execFileSync('bun', ['--no-env-file', fileURLToPath(new URL('./herdr-read.mjs', import.meta.url)), join(home, 'app')],
      { env: { ...process.env, HOME: home }, encoding: 'utf8' }));
    assert.deepEqual(registry.variants, ['clone', 'orca']);
    assert.deepEqual(registry.modCommands.map((entry) => entry.command), ['my-tabs.close-tab', 'sidebar-nav.new-group']);
    assert.deepEqual(registry.palette.map((entry) => entry.command), ['mod.open:my-menu']);
    assert.deepEqual(registry.scripts[0].menus, ['my-menu']);
  } finally {
    rmSync(home, { force: true, recursive: true });
  }
});
