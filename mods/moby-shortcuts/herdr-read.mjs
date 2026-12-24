// Real registrations of custom commands, and which layouts are Orca variants.
// Argument: the Herdr app home.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const appHome = process.argv[2];
// Kept equal to orca_layouts in install.sh.
const shipped = ['orca', 'orca-a', 'orca-b', 'orca-b1', 'orca-b2', 'orca-b3', 'orca-c'];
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

const mods = list(join(appHome, 'mods'));
const modCommands = [];
const palette = [];
const forkMenus = [];
for (const mod of mods) {
  const commands = new Set();
  for (const text of scripts(join(appHome, 'mods', mod))) {
    if (/\bexec\(\s*["']omp-fork["']/.test(text)) forkMenus.push(mod);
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

const fork = join(homedir(), '.local/bin/omp-fork');
console.log(JSON.stringify({
  variants, mods, modCommands, palette,
  scripts: existsSync(fork) ? [{ name: 'omp-fork', path: '~/.local/bin/omp-fork', menus: forkMenus }] : [],
  warnings,
}));
