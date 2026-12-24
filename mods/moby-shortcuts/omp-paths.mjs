// The OMP default profile. The panel reads and writes no other profile.
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const agentDir = join(homedir(), process.env.PI_CONFIG_DIR || '.omp', 'agent');

/** The keybindings file OMP reads: .yml, then .yaml, then .json. */
export function keybindingsFile() {
  for (const extension of ['yml', 'yaml', 'json']) {
    const path = join(agentDir, `keybindings.${extension}`);
    try {
      return { path, extension, stat: statSync(path) };
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
      return { path, extension, error };
    }
  }
  return null;
}
