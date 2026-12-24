// Changes one action in a profile's keybindings file.
// Argument: JSON { profile, action, chords: string[] | null, base?: string | null, apply?: boolean }.
// Without apply it prints the change. With apply, `base` must still match the file.
import { YAML } from 'bun';
import { chmodSync, constants, copyFileSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { agentDir, isFrozen, layerFile, validName } from './omp-paths.mjs';
import { legacy } from './omp.js';

const fail = (error) => { console.log(JSON.stringify({ error })); process.exit(0); };
const digest = (text) => text === null ? null : createHash('sha256').update(text).digest('hex');

const { profile, action, chords, base = null, apply = false } = JSON.parse(process.argv[2]);
if (!validName(profile)) fail('The profile name is invalid.');
if (isFrozen(profile)) fail(`The ${profile} profile is frozen. Change the default profile instead.`);
if (!/^[a-z][\w.]*$/i.test(action)) fail('The action name is invalid.');
if (chords !== null && !(Array.isArray(chords) && chords.every((chord) => typeof chord === 'string' && chord))) fail('The chords are invalid.');

const found = layerFile(agentDir(profile));
if (found?.error) fail(`Could not read ${found.path}.`);
if (found?.extension === 'json') fail(`${found.path} is the old format. Start OMP once so it makes keybindings.yml, then retry.`);
const shown = found?.path ?? `${agentDir(profile)}/keybindings.yml`;
// A linked file (dotfiles) keeps its link: write the target.
const path = found ? realpathSync(found.path) : shown;
const before = found ? readFileSync(path, 'utf8') : null;

const parse = (text) => {
  const value = text === null ? null : YAML.parse(text);
  if (value === null || value === undefined) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('not a mapping');
  return value;
};

const ids = new Set([action, ...[...legacy].filter(([, current]) => current === action).map(([old]) => old)]);
const keyOf = (line) => line.match(/^(?:"([^"]*)"|'([^']*)'|([^\s#'"{[-][^:]*?))\s*:(?:\s|$)/)?.slice(1).find((key) => key !== undefined);
const value = chords === null ? null : chords.length === 1 ? chords[0] : chords;

const lines = before === null || before === '' ? [] : before.replace(/\n$/, '').split('\n');
let insertAt = null;
for (let i = 0; i < lines.length;) {
  if (!ids.has(keyOf(lines[i]))) { i++; continue; }
  let end = i + 1;
  while (end < lines.length && /^(\s+\S|-(\s|$))/.test(lines[end])) end++;
  lines.splice(i, end - i);
  insertAt ??= i;
}
if (value !== null) lines.splice(insertAt ?? lines.length, 0, `${action}: ${JSON.stringify(value)}`);
const after = lines.length ? `${lines.join('\n')}\n` : '';

try {
  const expected = Object.fromEntries(Object.entries(parse(before)).filter(([key]) => !ids.has(key)));
  if (value !== null) expected[action] = value;
  const actual = parse(after);
  const stable = (object) => JSON.stringify(Object.keys(object).sort().map((key) => [key, object[key]]));
  if (stable(expected) !== stable(actual)) throw new Error('mismatch');
} catch {
  fail(`${shown} has a layout this panel cannot edit safely. Edit it by hand.`);
}
if (after === (before ?? '')) fail('Nothing changes in this file.');

if (!apply) {
  console.log(JSON.stringify({ path: shown, before, after, base: digest(before) }));
  process.exit(0);
}
if (digest(before) !== base) fail('The file changed on disk. Preview the change again.');

mkdirSync(dirname(path), { recursive: true });
let backup = null;
if (found) {
  backup = `${path}.bak-${new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}-${process.pid}`;
  copyFileSync(path, backup, constants.COPYFILE_EXCL);
}
const temporary = `${path}.tmp-${process.pid}`;
try {
  writeFileSync(temporary, after, { flag: 'wx', mode: 0o600 });
  chmodSync(temporary, found ? found.stat.mode & 0o777 : 0o644);
  if ((found ? readFileSync(path, 'utf8') : null) !== before) fail('The file changed on disk. Preview the change again.');
  renameSync(temporary, path);
} finally {
  rmSync(temporary, { force: true });
}
console.log(JSON.stringify({ path: shown, backup, after }));
