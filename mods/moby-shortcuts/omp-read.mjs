import { JSONC, YAML } from 'bun';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const env = process.env;
const root = join(homedir(), env.PI_CONFIG_DIR || '.omp');
const inheritedDir = join(root, 'agent');
const profilesDir = join(root, 'profiles');
const validName = (name) => /^[a-z0-9][a-z0-9._-]{0,63}$/.test(name) && !name.endsWith('.')
  && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/.test(name);
const environmentProfile = (env.OMP_PROFILE ?? env.PI_PROFILE ?? '').trim();
const requested = (process.argv[2] ?? environmentProfile).trim() || 'default';
const derivedOverride = [environmentProfile, env.PI_PROFILE?.trim()].some((name) => name && name !== 'default'
  && validName(name) && env.PI_CODING_AGENT_DIR === join(profilesDir, name, 'agent'));
const defaultDir = env.PI_CODING_AGENT_DIR && !derivedOverride ? resolve(env.PI_CODING_AGENT_DIR) : inheritedDir;
const warnings = [];
const profile = validName(requested) ? requested : 'default';
if (profile !== requested) warnings.push('The OMP profile name is invalid. The reference shows the default profile.');
let profiles = [];
try {
  profiles = readdirSync(profilesDir).filter((name) => name !== 'default' && validName(name) && existsSync(join(profilesDir, name, 'agent'))).sort();
} catch (error) {
  if (error.code !== 'ENOENT') warnings.push('Could not list local OMP profiles.');
}

function readLayer(dir) {
  for (const extension of ['yml', 'yaml', 'json']) {
    const path = join(dir, `keybindings.${extension}`);
    try {
      const file = statSync(path);
      if (!file.isFile() || file.size > 1024 * 1024) {
        warnings.push(`Cannot read ${path}: expected a file under 1 MiB.`);
        return null;
      }
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
      warnings.push(`Could not read ${path}.`);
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
  return null;
}

const inherited = profile === 'default' ? null : readLayer(inheritedDir);
const own = readLayer(profile === 'default' ? defaultDir : join(profilesDir, profile, 'agent'));
console.log(JSON.stringify({ profile, profiles: [...new Set(['default', ...profiles, profile])], inherited, own, warnings, platform: process.platform }));
