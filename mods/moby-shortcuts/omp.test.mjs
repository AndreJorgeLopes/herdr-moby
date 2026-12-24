import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const { ompRows } = await import('./omp.js');
const helper = fileURLToPath(new URL('./omp-read.mjs', import.meta.url));

function fixture(run) {
  const home = mkdtempSync(join(tmpdir(), 'moby-shortcuts-'));
  function put(file, text) {
    const path = join(home, file);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, text);
  }
  function read(profile) {
    return JSON.parse(execFileSync('bun', ['--no-env-file', helper, ...(profile == null ? [] : [profile])], {
      env: { ...process.env, HOME: home, PI_CONFIG_DIR: 'custom-omp', OMP_PROFILE: 'work', PI_PROFILE: 'ignored', PI_CODING_AGENT_DIR: join(home, 'redirect') },
      encoding: 'utf8',
    }));
  }
  try { run({ home, put, read }); } finally { rmSync(home, { force: true, recursive: true }); }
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
  assert.deepEqual(action(inferred, '/speak'), ['Ctrl+Alt+S, Alt+S', 'Documented local extension']);
}));
