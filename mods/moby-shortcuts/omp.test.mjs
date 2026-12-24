import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const { ompRows, extensionRows } = await import('./omp.js');
const { planOmp } = await import('./edit.js');
const helper = fileURLToPath(new URL('./omp-read.mjs', import.meta.url));
const writer = fileURLToPath(new URL('./omp-write.mjs', import.meta.url));

function fixture(run) {
  const home = mkdtempSync(join(tmpdir(), 'moby-shortcuts-'));
  function put(file, text) {
    const path = join(home, file);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, text);
  }
  const env = { ...process.env, HOME: home, PI_CONFIG_DIR: 'custom-omp', OMP_PROFILE: 'work', PI_PROFILE: 'ignored', PI_CODING_AGENT_DIR: join(home, 'redirect') };
  function read(profile) {
    return JSON.parse(execFileSync('bun', ['--no-env-file', helper, ...(profile == null ? [] : [profile])], { env, encoding: 'utf8' }));
  }
  function write(request) {
    return JSON.parse(execFileSync('bun', ['--no-env-file', writer, JSON.stringify(request)], { env, encoding: 'utf8' }));
  }
  try { run({ home, put, read, write }); } finally { rmSync(home, { force: true, recursive: true }); }
}

function action(snapshot, name) {
  const row = ompRows(snapshot).find((row) => row.action === name);
  return [row.key, row.status];
}

test('reads action-level inheritance without taking the relocated default directory for a named profile', () => fixture(({ put, read }) => {
  put('custom-omp/agent/keybindings.yml', 'app.model.cycleForward: Alt+P\napp.plan.toggle: Ctrl+P\napp.ask.note: N\n');
  put('custom-omp/profiles/work/agent/keybindings.yml', 'app.model.cycleForward: [Ctrl+M, "Shift+F10"]\napp.plan.toggle: []\n');
  put('redirect/keybindings.yml', 'app.model.cycleForward: Alt+M\n');
  const named = read();
  assert.equal(named.profile, 'work');
  assert.deepEqual(action(named, 'app.model.cycleForward'), ['Ctrl+M, Shift+F10', 'Profile remap']);
  assert.deepEqual(action(named, 'app.plan.toggle'), ['Unbound', 'Disabled by profile']);
  assert.deepEqual(action(named, 'app.ask.note'), ['N', 'Inherited remap']);
  assert.deepEqual(action(read('default'), 'app.model.cycleForward'), ['Alt+M', 'Default-profile remap']);
}));

test('prefers .yml, then .yaml, then JSONC and reads legacy names without migrating files', () => fixture(({ home, put, read }) => {
  put('custom-omp/agent/keybindings.yaml', 'togglePlanMode: Alt+G\n');
  put('custom-omp/agent/keybindings.json', '{"togglePlanMode":"Alt+X"}');
  put('custom-omp/profiles/work/agent/keybindings.json', '{ // legacy\n "historySearch": "Alt+J",\n "app.ask.note": [2],\n "app.future": "F9",\n}');
  const named = read('work');
  assert.deepEqual(action(named, 'app.plan.toggle'), ['Alt+G', 'Inherited remap']);
  assert.deepEqual(action(named, 'app.history.search'), ['Alt+J', 'Profile remap']);
  assert.deepEqual(action(named, 'app.future'), ['F9', 'Action not in reference']);
  assert.equal(existsSync(join(home, 'custom-omp/profiles/work/agent/keybindings.yml')), false);
  put('custom-omp/profiles/work/agent/keybindings.yaml', 'app.history.search: Alt+K\n');
  put('custom-omp/profiles/work/agent/keybindings.yml', 'app.model.select: F3\n');
  assert.deepEqual(action(read('work'), 'app.history.search'), ['Ctrl+R', 'Built-in default']);
}));

test('a claimed backup chord yields only when the OMP action has no explicit remap', () => fixture(({ put, read }) => {
  put('redirect/keybindings.yml', 'app.history.search: [CTRL+Q, Shift+Up]\n');
  const inferred = read('default');
  assert.deepEqual(action(inferred, 'app.message.followUp'), ['Ctrl+Enter', 'Built-in default']);
  assert.deepEqual(action(inferred, 'app.message.dequeue'), ['Alt+Up', 'Built-in default']);
  put('custom-omp/profiles/work/agent/keybindings.yml', 'app.history.search: Ctrl+Q\napp.message.followUp: [Ctrl+Q, Ctrl+Enter]\n');
  assert.deepEqual(action(read('work'), 'app.message.followUp'), ['Ctrl+Q, Ctrl+Enter', 'Profile remap']);
  assert.equal(ompRows(inferred).some((row) => row.action.startsWith('/')), false, 'extension entries stay out of the main list');
}));

test('writes one action and keeps comments, unrelated keys and a backup', () => fixture(({ home, put, write }) => {
  const file = 'custom-omp/profiles/work/agent/keybindings.yml';
  const original = '# mine\napp.plan.toggle: Alt+X\ntogglePlanMode: Alt+Z\napp.history.search:\n  - Ctrl+R\n  - F6\napp.ask.note: N # keep\n';
  put(file, original);
  const request = { profile: 'work', action: 'app.history.search', chords: ['Alt+J'] };
  const preview = write(request);
  assert.equal(preview.after, '# mine\napp.plan.toggle: Alt+X\ntogglePlanMode: Alt+Z\napp.history.search: "Alt+J"\napp.ask.note: N # keep\n');
  assert.equal(readFileSync(join(home, file), 'utf8'), original, 'a preview writes nothing');

  put(file, `${original}app.retry: F9\n`);
  assert.match(write({ ...request, base: preview.base, apply: true }).error, /changed on disk/);

  const fresh = write(request);
  const saved = write({ ...request, base: fresh.base, apply: true });
  assert.equal(readFileSync(join(home, file), 'utf8'), fresh.after);
  assert.equal(readFileSync(saved.backup, 'utf8'), `${original}app.retry: F9\n`);
  assert.deepEqual(readdirSync(join(home, 'custom-omp/profiles/work/agent')).filter((name) => name.includes('.tmp-')), []);

  const plan = write({ profile: 'work', action: 'app.plan.toggle', chords: null });
  assert.doesNotMatch(plan.after, /togglePlanMode|app\.plan\.toggle/, 'removing a remap also drops its legacy line');
  assert.match(plan.after, /# mine\n/);
}));

test('creates a missing file, and refuses a frozen profile, the old JSON format and files it cannot edit', () => fixture(({ home, put, write }) => {
  const created = write({ profile: 'work', action: 'app.retry', chords: [] });
  assert.equal(created.before, null);
  assert.equal(write({ profile: 'work', action: 'app.retry', chords: [], base: null, apply: true }).backup, null);
  assert.equal(readFileSync(join(home, 'custom-omp/profiles/work/agent/keybindings.yml'), 'utf8'), 'app.retry: []\n');

  put('custom-omp/profiles/home/agent/PROFILE-FROZEN.md', 'archive');
  assert.match(write({ profile: 'home', action: 'app.retry', chords: ['F9'], apply: true }).error, /frozen/);
  assert.equal(existsSync(join(home, 'custom-omp/profiles/home/agent/keybindings.yml')), false);

  put('custom-omp/profiles/old/agent/keybindings.json', '{"app.retry":"F9"}');
  assert.match(write({ profile: 'old', action: 'app.retry', chords: ['F8'] }).error, /old format/);
  put('custom-omp/profiles/flow/agent/keybindings.yml', '{app.retry: F9}\n');
  assert.match(write({ profile: 'flow', action: 'app.retry', chords: ['F8'] }).error, /cannot edit safely/);
}));

test('reads extension registrations and keeps them in their own list', () => fixture(({ put, read }) => {
  put('custom-omp/profiles/work/agent/extensions/speak.ts', [
    'export default (pi) => {',
    '  // pi.registerShortcut("ctrl+alt+x", { description: "commented out" })',
    '  pi.registerCommand("speak", { description: "Read the reply", handler })',
    '  pi.registerShortcut("alt+s", { description: "Speak", handler })',
    '  pi.registerShortcut("ctrl+alt+s", { handler })',
    '  pi.registerShortcut(chosen, { handler })',
    '}',
  ].join('\n'));
  put('custom-omp/profiles/work/agent/extensions/hooks-only.ts', 'export default (pi) => pi.on("turn_end", () => {})\n');
  const snapshot = read('work');
  const [hooksOnly, speak] = extensionRows(snapshot, ompRows(snapshot));
  assert.deepEqual(hooksOnly.entries, []);
  assert.deepEqual(speak.entries.map((entry) => [entry.name, entry.status]), [
    ['alt+s', 'Also app.btw.fold; the OMP action usually takes the key first'],
    ['ctrl+alt+s', 'Registered'],
    ['/speak', 'No key binding'],
  ]);
  assert.equal(snapshot.extensions.find((file) => file.file === 'speak.ts').dynamic, 1);
}));

test('previews an OMP change with its conflicts, fallback and frozen refusal', () => fixture(({ put, read }) => {
  put('custom-omp/agent/keybindings.yml', 'app.model.select: F3\n');
  put('custom-omp/profiles/work/agent/keybindings.yml', 'app.model.select: F4\n');
  put('custom-omp/profiles/home/agent/PROFILE-FROZEN.md', 'archive');
  const work = read('work');

  const added = planOmp(work, { action: 'app.retry', chords: ['Ctrl+L'] });
  assert.deepEqual(added.errors, []);
  assert.deepEqual(added.conflicts, ['⌃L is also app.live.toggle (OMP program).']);
  assert.deepEqual(planOmp(work, { action: 'app.model.select', chords: null }).fallback, ['Falls back to F3 (Inherited remap).']);
  assert.match(planOmp(read('home'), { action: 'app.retry', chords: ['F9'] }).errors[0], /frozen/);
  assert.match(planOmp(work, { action: 'app.retry', chords: null }).errors[0], /no remap/);
}));
