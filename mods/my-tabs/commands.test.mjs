import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const { planCommand } = await import('./commands.js');
const focused = { session: 'abc-1', cwd: "/tmp/it's here", terminal: 't7' };

test('a command that needs the OMP session never runs without one', () => {
  const fork = { title: 'Fork', argv: ['omp-fork', '{session}'], show: 'background' };
  assert.deepEqual(planCommand(fork, focused), { exec: ['omp-fork', 'abc-1'], cwd: focused.cwd });
  assert.match(planCommand(fork, { ...focused, session: '' }).error, /no OMP session/);
});

test('shell text gets quoted placeholders and keeps the tab open', () => {
  const plan = planCommand({ title: 'Show', command: 'printf %s {cwd}', show: 'right' }, focused);
  assert.equal(plan.open.place, 'right');
  assert.equal(plan.open.folder, focused.cwd);
  const [shell, flags, line] = plan.open.argv;
  assert.deepEqual([shell, flags], ['zsh', '-lic']);
  assert.match(line, /; exec zsh -il$/);
  assert.equal(execFileSync('sh', ['-c', line.replace(/; exec zsh -il$/, '')], { encoding: 'utf8' }), focused.cwd);
});

test('typing needs a terminal and sends the text as written', () => {
  const type = { title: 'Type', command: 'git status', show: 'type' };
  assert.deepEqual(planCommand(type, focused), { exec: ['hc', 'send', 't7', 'git status'] });
  assert.match(planCommand(type, { ...focused, terminal: null }).error, /Focus a terminal/);
  assert.match(planCommand({ title: 'x', command: 'ls', show: 'popup' }, focused).error, /"show" must be/);
});
