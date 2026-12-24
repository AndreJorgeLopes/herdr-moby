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
  // A session inside a named profile must not redirect the panel away from the default one.
  const env = { ...process.env, HOME: home, PI_CONFIG_DIR: 'custom-omp', OMP_PROFILE: 'work', PI_CODING_AGENT_DIR: join(home, 'redirect') };
  function read() {
    return JSON.parse(execFileSync('bun', ['--no-env-file', helper], { env, encoding: 'utf8' }));
  }
  function write(request) {
    return JSON.parse(execFileSync('bun', ['--no-env-file', writer, JSON.stringify(request)], { env, encoding: 'utf8' }));
  }
  try { run({ home, put, read, write }); } finally { rmSync(home, { force: true, recursive: true }); }
}

function action(snapshot, name) {
  const row = ompRows(snapshot).find((row) => row.action === name);
  return [row.key, row.works, row.yours];
}

test('reads only the default profile and marks your own and turned-off keybinds', () => fixture(({ put, read }) => {
  put('custom-omp/agent/keybindings.yml', 'app.model.cycleForward: [Ctrl+M, "Shift+F10"]\napp.plan.toggle: []\n');
  put('custom-omp/profiles/work/agent/keybindings.yml', 'app.model.cycleForward: Alt+W\n');
  put('redirect/keybindings.yml', 'app.model.cycleForward: Alt+M\n');
  const snapshot = read();
  assert.deepEqual(action(snapshot, 'app.model.cycleForward'), ['Ctrl+M, Shift+F10', 'Terminal (OMP)', true]);
  assert.deepEqual(action(snapshot, 'app.plan.toggle'), ['', 'Off', true]);
  assert.deepEqual(action(snapshot, 'app.history.search'), ['Ctrl+R', 'Terminal (OMP)', false]);
}));

test('prefers .yml, then .yaml, then JSONC and reads legacy names without migrating files', () => fixture(({ home, put, read }) => {
  put('custom-omp/agent/keybindings.json', '{ // legacy\n "historySearch": "Alt+J",\n "app.ask.note": [2],\n "app.future": "F9",\n}');
  const old = read();
  assert.deepEqual(action(old, 'app.history.search'), ['Alt+J', 'Terminal (OMP)', true]);
  assert.deepEqual(action(old, 'app.future'), ['F9', 'Terminal (OMP)', true]);
  assert.equal(existsSync(join(home, 'custom-omp/agent/keybindings.yml')), false);
  put('custom-omp/agent/keybindings.yaml', 'app.history.search: Alt+K\n');
  assert.deepEqual(action(read(), 'app.history.search'), ['Alt+K', 'Terminal (OMP)', true]);
  put('custom-omp/agent/keybindings.yml', 'app.model.select: F3\n');
  assert.deepEqual(action(read(), 'app.history.search'), ['Ctrl+R', 'Terminal (OMP)', false]);
}));

test('a claimed backup chord yields only when the OMP action has no explicit remap', () => fixture(({ put, read }) => {
  put('custom-omp/agent/keybindings.yml', 'app.history.search: [CTRL+Q, Shift+Up]\n');
  const inferred = read();
  assert.deepEqual(action(inferred, 'app.message.followUp'), ['Ctrl+Enter', 'Terminal (OMP)', false]);
  assert.deepEqual(action(inferred, 'app.message.dequeue'), ['Alt+Up', 'Terminal (OMP)', false]);
  put('custom-omp/agent/keybindings.yml', 'app.history.search: Ctrl+Q\napp.message.followUp: [Ctrl+Q, Ctrl+Enter]\n');
  assert.deepEqual(action(read(), 'app.message.followUp'), ['Ctrl+Q, Ctrl+Enter', 'Terminal (OMP)', true]);
  assert.equal(ompRows(inferred).some((row) => row.action.startsWith('/')), false, 'extension entries stay out of the main list');
}));

test('writes one action and keeps comments, unrelated keys and a backup', () => fixture(({ home, put, write }) => {
  const file = 'custom-omp/agent/keybindings.yml';
  const original = '# mine\napp.plan.toggle: Alt+X\ntogglePlanMode: Alt+Z\napp.history.search:\n  - Ctrl+R\n  - F6\napp.ask.note: N # keep\n';
  put(file, original);
  const request = { action: 'app.history.search', chords: ['Alt+J'] };
  const preview = write(request);
  assert.equal(preview.after, '# mine\napp.plan.toggle: Alt+X\ntogglePlanMode: Alt+Z\napp.history.search: "Alt+J"\napp.ask.note: N # keep\n');
  assert.equal(readFileSync(join(home, file), 'utf8'), original, 'a preview writes nothing');

  put(file, `${original}app.retry: F9\n`);
  assert.match(write({ ...request, base: preview.base, apply: true }).error, /changed on disk/);

  const fresh = write(request);
  const saved = write({ ...request, base: fresh.base, apply: true });
  assert.equal(readFileSync(join(home, file), 'utf8'), fresh.after);
  assert.equal(readFileSync(saved.backup, 'utf8'), `${original}app.retry: F9\n`);
  assert.deepEqual(readdirSync(join(home, 'custom-omp/agent')).filter((name) => name.includes('.tmp-')), []);

  const plan = write({ action: 'app.plan.toggle', chords: null });
  assert.doesNotMatch(plan.after, /togglePlanMode|app\.plan\.toggle/, 'removing a remap also drops its legacy line');
  assert.match(plan.after, /# mine\n/);
}));

test('creates a missing file, and refuses the old JSON format and files it cannot edit', () => fixture(({ home, put, write }) => {
  const created = write({ action: 'app.retry', chords: [] });
  assert.equal(created.before, null);
  assert.equal(write({ action: 'app.retry', chords: [], base: null, apply: true }).backup, null);
  assert.equal(readFileSync(join(home, 'custom-omp/agent/keybindings.yml'), 'utf8'), 'app.retry: []\n');

  put('custom-omp/agent/keybindings.yml', '{app.retry: F9}\n');
  assert.match(write({ action: 'app.retry', chords: ['F8'] }).error, /cannot edit safely/);
  rmSync(join(home, 'custom-omp/agent/keybindings.yml'));
  put('custom-omp/agent/keybindings.json', '{"app.retry":"F9"}');
  assert.match(write({ action: 'app.retry', chords: ['F8'] }).error, /old format/);
}));

test('reads extension registrations and keeps them in their own list', () => fixture(({ put, read }) => {
  put('custom-omp/agent/extensions/speak.ts', [
    'export default (pi) => {',
    '  // pi.registerShortcut("ctrl+alt+x", { description: "commented out" })',
    '  pi.registerCommand("speak", { description: "Read the reply", handler })',
    '  pi.registerShortcut("alt+s", { description: "Speak", handler })',
    '  pi.registerShortcut("ctrl+alt+s", { handler })',
    '  pi.registerShortcut(chosen, { handler })',
    '}',
  ].join('\n'));
  put('custom-omp/agent/extensions/hooks-only.ts', 'export default (pi) => pi.on("turn_end", () => {})\n');
  const snapshot = read();
  const [hooksOnly, speak] = extensionRows(snapshot, ompRows(snapshot));
  assert.deepEqual(hooksOnly.entries, []);
  assert.deepEqual(speak.entries.map((entry) => [entry.name, entry.status]), [
    ['alt+s', 'Also app.btw.fold; the OMP action usually takes the key first'],
    ['ctrl+alt+s', 'Registered'],
    ['/speak', 'No key binding'],
  ]);
  assert.equal(snapshot.extensions.find((file) => file.file === 'speak.ts').dynamic, 1);
}));

test('previews an OMP change with what it replaces and what comes back', () => fixture(({ put, read }) => {
  put('custom-omp/agent/keybindings.yml', 'app.history.search: F4\n');
  const snapshot = read();

  const added = planOmp(snapshot, { action: 'app.retry', chords: ['Ctrl+L'] });
  assert.deepEqual(added.errors, []);
  assert.equal(added.replaced.length, 1);
  assert.match(added.replaced[0], /^⌃L is also: /);
  assert.deepEqual(planOmp(snapshot, { action: 'app.history.search', chords: null }).notes, ['The OMP default comes back: ⌃R.']);
  assert.match(planOmp(snapshot, { action: 'app.retry', chords: null }).errors[0], /no keybind of yours/);
}));
