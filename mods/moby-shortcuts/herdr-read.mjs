// Real registrations of commands, which layouts are Orca variants, and the custom
// command registry. Arguments: the Herdr app home, the registry folder.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { commandProblem, validId } from '../my-tabs/commands.js';

const [appHome, registry] = process.argv.slice(2);
// Kept equal to orca_layouts in install.sh.
const shipped = ['orca', 'orca-a', 'orca-b', 'orca-c', 'orca-moby'];
const warnings = [];
const list = (dir) => {
  try { return readdirSync(dir).sort(); } catch { return []; }
};
const json = (path) => {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (error) {
    if (error.code !== 'ENOENT') warnings.push(`Could not read ${path}.`);
    return null;
  }
};

function used(node, mods) {
  if (!node || typeof node !== 'object') return mods;
  for (const [key, value] of Object.entries(node)) {
    if ((key === 'mod' || key === 'header') && typeof value === 'string') mods.add(value);
    else used(value, mods);
  }
  return mods;
}
const layouts = list(join(appHome, 'layouts')).filter((name) => name.endsWith('.json'))
  .map((name) => ({ name: name.slice(0, -5), mods: used(json(join(appHome, 'layouts', name)), new Set()) }));
const variants = layouts.filter(({ name, mods }) => shipped.includes(name) || (mods.has('sidebar-nav') && mods.has('my-tabs')))
  .map(({ name }) => name);

function scripts(dir, found = []) {
  for (const name of list(dir)) {
    const path = join(dir, name);
    try {
      if (statSync(path).isDirectory()) { if (name !== 'node_modules') scripts(path, found); }
      else if (name.endsWith('.js')) found.push(readFileSync(path, 'utf8'));
    } catch { warnings.push(`Could not read ${path}.`); }
  }
  return found;
}

const custom = [];
for (const file of list(join(registry, 'commands')).filter((name) => name.endsWith('.json'))) {
  const id = file.slice(0, -5);
  const path = join(registry, 'commands', file);
  const definition = json(path);
  if (!definition) continue;
  const problem = validId(id) ? commandProblem(definition) : 'The file name must use a-z, 0-9 and "-".';
  if (problem) warnings.push(`${path}: ${problem}`);
  else {
    custom.push({ id, path, title: definition.title, description: definition.description ?? '',
      apps: definition.apps ?? ['herdr'], ompKey: definition.ompKey ?? null });
  }
}

const mods = list(join(appHome, 'mods'));
const modCommands = [];
const palette = [];
for (const mod of mods) {
  const commands = new Set();
  if (mod === 'my-tabs') for (const { id, apps } of custom) if (apps.includes('herdr')) commands.add(`run-${id}`);
  for (const text of scripts(join(appHome, 'mods', mod))) {
    for (const match of text.matchAll(/\(await nextCommand\(\)\)\s*===\s*["']([a-z][\w-]*)["']/g)) commands.add(match[1]);
    for (const [, variable] of text.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:String\(\s*)?await\s+nextCommand\(\)/g)) {
      for (const match of text.matchAll(new RegExp(`\\b${variable}\\s*===\\s*["']([a-z][\\w-]*)["']`, 'g'))) commands.add(match[1]);
    }
  }
  const loadedIn = layouts.filter((layout) => layout.mods.has(mod)).map((layout) => layout.name);
  if (loadedIn.length) for (const command of commands) modCommands.push({ command: `${mod}.${command}`, mod, layouts: loadedIn });
  for (const entry of json(join(appHome, 'mods', mod, 'mod.json'))?.palette ?? []) {
    if (typeof entry?.title !== 'string' || typeof entry.command !== 'string') continue;
    const name = entry.args?.name;
    palette.push({ title: entry.title, command: name ? `${entry.command}:${name}` : entry.command, words: entry.words ?? '' });
  }
}

const disabled = json(join(registry, 'disabled.json'));
console.log(JSON.stringify({
  variants, mods, modCommands, palette, commands: custom,
  disabled: { herdr: disabled?.herdr ?? [], omp: disabled?.omp ?? [] },
  warnings,
}));
