import { JSONC, YAML } from 'bun';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { agentDir, inheritedDir, isFrozen, layerFile, listProfiles, requestedProfile, validName } from './omp-paths.mjs';

const warnings = [];
const requested = requestedProfile(process.argv[2]);
const profile = validName(requested) ? requested : 'default';
if (profile !== requested) warnings.push('The OMP profile name is invalid. The reference shows the default profile.');
let profiles = [];
try {
  profiles = listProfiles();
} catch (error) {
  if (error.code !== 'ENOENT') warnings.push('Could not list local OMP profiles.');
}

function readLayer(dir) {
  const file = layerFile(dir);
  if (!file) return null;
  const { path, extension, stat, error } = file;
  if (error) {
    warnings.push(`Could not read ${path}.`);
    return null;
  }
  if (!stat.isFile() || stat.size > 1024 * 1024) {
    warnings.push(`Cannot read ${path}: expected a file under 1 MiB.`);
    return null;
  }
  try {
    const text = readFileSync(path, 'utf8');
    const source = extension === 'json' ? JSONC.parse(text) : YAML.parse(text);
    const entries = source && typeof source === 'object' && !Array.isArray(source) ? Object.entries(source) : [];
    return { path, entries: entries.filter(([, value]) => typeof value === 'string'
      || (Array.isArray(value) && value.every((chord) => typeof chord === 'string'))) };
  } catch {
    warnings.push(`Could not parse ${path}.`);
    return null;
  }
}

function entries(dir) {
  try {
    return readdirSync(dir).sort();
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') warnings.push(`Could not list ${dir}.`);
    return [];
  }
}

// Reads the source text only. Registrations built from variables are counted, not guessed.
function registrations(path) {
  const text = readFileSync(path, 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  const read = (method) => [...text.matchAll(new RegExp(`\\.${method}\\(\\s*(["'\`])([^"'\`\\n$]+)\\1`, 'g'))].map((match) => {
    const next = text.slice(match.index + match[0].length, match.index + match[0].length + 600).split(/\.register(?:Shortcut|Command)\(/)[0];
    const description = next.match(/description:\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/)?.[2] ?? '';
    return { name: match[2], description };
  });
  return {
    shortcuts: read('registerShortcut').map(({ name, description }) => ({ chord: name, description })),
    commands: read('registerCommand'),
    dynamic: [...text.matchAll(/\.register(?:Shortcut|Command)\(\s*(?!["'`][^"'`\n$]+["'`])/g)].length,
  };
}

function extensions(dir) {
  const found = [];
  for (const folder of ['extensions', 'hooks/pre', 'hooks/post']) {
    for (const name of entries(join(dir, folder))) {
      let path = join(dir, folder, name);
      try {
        if (statSync(path).isDirectory()) {
          path = ['index.ts', 'index.js'].map((index) => join(path, index)).find((index) => {
            try { return statSync(index).isFile(); } catch { return false; }
          });
          if (!path) continue;
        } else if (!/\.(ts|js|mjs)$/.test(name)) continue;
        found.push({ file: folder === 'extensions' ? name : `${folder}/${name}`, path, ...registrations(path) });
      } catch {
        warnings.push(`Could not read ${join(dir, folder, name)}.`);
      }
    }
  }
  return found;
}

const inherited = profile === 'default' ? null : readLayer(inheritedDir);
const own = readLayer(agentDir(profile));
console.log(JSON.stringify({
  profile, profiles: [...new Set(['default', ...profiles, profile])], inherited, own,
  ownPath: own?.path ?? join(agentDir(profile), 'keybindings.yml'), frozen: isFrozen(profile),
  extensions: extensions(agentDir(profile)), warnings, platform: process.platform,
}));
