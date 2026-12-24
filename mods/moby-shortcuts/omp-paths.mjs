// Where OMP keeps each profile's files. Shared by the reader and the writer.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const env = process.env;
const root = join(homedir(), env.PI_CONFIG_DIR || '.omp');
export const inheritedDir = join(root, 'agent');
export const profilesDir = join(root, 'profiles');
export const validName = (name) => /^[a-z0-9][a-z0-9._-]{0,63}$/.test(name) && !name.endsWith('.')
  && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/.test(name);
const environmentProfile = (env.OMP_PROFILE ?? env.PI_PROFILE ?? '').trim();
export const requestedProfile = (argument) => (argument ?? environmentProfile).trim() || 'default';
const derivedOverride = [environmentProfile, env.PI_PROFILE?.trim()].some((name) => name && name !== 'default'
  && validName(name) && env.PI_CODING_AGENT_DIR === join(profilesDir, name, 'agent'));
export const defaultDir = env.PI_CODING_AGENT_DIR && !derivedOverride ? resolve(env.PI_CODING_AGENT_DIR) : inheritedDir;
export const agentDir = (profile) => profile === 'default' ? defaultDir : join(profilesDir, profile, 'agent');
export const isFrozen = (profile) => existsSync(join(agentDir(profile), 'PROFILE-FROZEN.md'));

export function listProfiles() {
  return readdirSync(profilesDir).filter((name) => name !== 'default' && validName(name) && existsSync(join(profilesDir, name, 'agent'))).sort();
}

/** The keybindings file OMP reads in a directory: .yml, then .yaml, then .json. */
export function layerFile(dir) {
  for (const extension of ['yml', 'yaml', 'json']) {
    const path = join(dir, `keybindings.${extension}`);
    try {
      return { path, extension, stat: statSync(path) };
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
      return { path, extension, error };
    }
  }
  return null;
}
