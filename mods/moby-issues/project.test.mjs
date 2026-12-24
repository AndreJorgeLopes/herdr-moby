import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { detectProject, focusedFolder, manualProject, projectFromOrigin } from './project.js';

const git = promisify(execFile);

test('identifies GitHub in HTTPS and SSH origins without retaining credentials', () => {
  const expected = { provider: 'github', host: 'github.com', repo: 'owner/project' };
  assert.deepEqual(projectFromOrigin('https://git:example-password@GitHub.com/owner/project.git\n'), expected);
  assert.deepEqual(projectFromOrigin('git@github.com:owner/project.git'), expected);
});

test('does not open repository paths rejected by the pinned Forge backend', () => {
  assert.equal(projectFromOrigin('git@github.com:owner/.github.git'), null);
  assert.equal(manualProject('owner/.github', 'github', null), null);
});

test('retains GitLab subgroups, but does not use the SSH port for issue requests', () => {
  assert.deepEqual(projectFromOrigin('ssh://git@gitlab.example.com:2222/team/sub/project.git', { 'gitlab.example.com': 'gitlab' }), {
    provider: 'gitlab', host: 'gitlab.example.com', repo: 'team/sub/project',
  });
});

test('detects a configured self-hosted forge but does not guess an unknown provider', () => {
  assert.equal(projectFromOrigin('git@git.example.com:squad/project.git'), null);
  assert.deepEqual(projectFromOrigin('git@git.example.com:squad/project.git', { 'git.example.com': 'gitlab' }), {
    provider: 'gitlab', host: 'git.example.com', repo: 'squad/project',
  });
  assert.equal(projectFromOrigin('https://bitbucket.org/team/project.git'), null);
  assert.equal(projectFromOrigin('https://github.example.com/team/project.git'), null);
  assert.equal(projectFromOrigin('https://gitlab.example.com/team/project.git'), null);
  assert.equal(projectFromOrigin('https://github.com.example.com/team/project.git'), null);
});

test('normalizes GitHub SSH and HTTPS default ports without approving other API hosts', () => {
  const project = { provider: 'github', host: 'github.com', repo: 'owner/repo' };
  assert.deepEqual(projectFromOrigin('ssh://git@ssh.github.com:443/owner/repo.git'), project);
  assert.deepEqual(projectFromOrigin('git@ssh.github.com:owner/repo.git'), project);
  assert.deepEqual(projectFromOrigin('https://github.com:443/owner/repo.git'), project);
  assert.deepEqual(manualProject('https://github.com:443/owner/repo', 'github', null), { ...project, on: null });
  assert.equal(projectFromOrigin('https://ssh.github.com/owner/repo'), null);
  assert.equal(projectFromOrigin('https://github.com:8443/owner/repo'), null);
  assert.equal(manualProject('https://github.com:8443/owner/repo', 'github', null), null);
});

test('switches provider or host without binding a different project to the terminal folder', () => {
  assert.deepEqual(manualProject('owner/project', 'github', 'work-mac'), {
    provider: 'github', host: 'github.com', repo: 'owner/project', on: 'work-mac',
  });
  assert.equal(manualProject('https://git.example.com/team/sub/project/', 'gitlab', null), null);
  assert.equal(manualProject('https://github.example.com/owner/project.git', 'github', null), null);
  const configured = { 'git.example.com': 'gitlab', 'github.example.com': 'github' };
  assert.deepEqual(manualProject('https://git.example.com/team/sub/project/', 'gitlab', null, configured), {
    provider: 'gitlab', host: 'git.example.com', repo: 'team/sub/project', on: null,
  });
  assert.deepEqual(manualProject('https://github.example.com/owner/project.git', 'github', null, configured), {
    provider: 'github', host: 'github.example.com', repo: 'owner/project', on: null,
  });
  assert.equal(manualProject('https://git.example.com/team/project', 'github', null, configured), null);
});

test('rejects unsupported origins, mismatched providers, and non-project input', () => {
  for (const invalid of [
    '/Users/me/team/project', 'file:///team/project', 'ext::ls /team/project', 'https://github.com/owner/project/issues',
    'https://github.com/team/project?x=y', 'https://gitlab.com/team/project/-/issues', 'https://bitbucket.org/team/project',
    'https://gitlab.com/team/../project', 'https://gitlab.com/team/project;echo', '--flag/project', 'owner/project invalid',
  ]) assert.equal(manualProject(invalid, 'github', null), null, invalid);
  assert.equal(manualProject('https://github.com/team/project', 'gitlab', null), null);
  assert.equal(manualProject('https://gitlab.com/team/project/-/issues', 'gitlab', null), null);
  assert.equal(projectFromOrigin('owner/project'), null);
});

test('prefers the focused terminal, including a terminal on another machine', () => {
  const space = { id: 'space', active: true, machine: null, tabs: [{ id: 'tab', active: true }] };
  assert.deepEqual(focusedFolder({ space: 'space', tab: 'tab', terminal: 'work-mac/t1', cwd: '/repo/live' }, [space], []),
    { cwd: '/repo/live', on: 'work-mac' });
});

test('uses the visible replacement rather than the underlying terminal', () => {
  const focus = { space: 'space', tab: 'tab', terminal: 't1', cwd: '/underneath', shown: 'another-machine/t2' };
  const terminals = [{ address: 'another-machine/t2', cwd: '/started-here', foreground: { cwd: '/current' } }];
  assert.deepEqual(focusedFolder(focus, [], [], terminals), { cwd: '/current', on: 'another-machine' });
  assert.deepEqual(focusedFolder(focus, [], [], []), { cwd: null, on: 'another-machine' });
});

test('falls back to a terminal in the shown tab, not another tab or the space folder', () => {
  const space = { id: 'remote/s1', active: true, machine: 'remote', folder: '/old', tabs: [{ id: 'remote/t1', active: true }] };
  const pane = { tab: 'remote/t1', terminal: 'remote/live', cwd: '/current path' };
  const background = { ...pane, tab: 'remote/t2', focused: true, cwd: '/wrong' };
  assert.deepEqual(focusedFolder(null, [space], [background, pane]), { cwd: '/current path', on: 'remote' });
  assert.equal(focusedFolder(null, [space], [background]), null);
});

test('reads a real Git origin from a nested folder and returns the checkout root', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'moby-project-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'folder with spaces');
  await mkdir(cwd);
  await git('git', ['init', '-q'], { cwd: root });
  await git('git', ['remote', 'add', 'origin', 'git@gitlab.com:team/project.git'], { cwd: root });
  const exec = async (command, argv, options) => {
    try { return { code: 0, ...(await git(command, argv, options)) }; }
    catch (error) { if (typeof error.code !== 'number') throw error; return error; }
  };
  assert.deepEqual(await detectProject({ cwd, on: null }, exec), {
    provider: 'gitlab', host: 'gitlab.com', repo: 'team/project', on: null, folder: await realpath(root),
  });
  await git('git', ['remote', 'remove', 'origin'], { cwd: root });
  assert.equal(await detectProject({ cwd, on: null }, exec), null);
});
