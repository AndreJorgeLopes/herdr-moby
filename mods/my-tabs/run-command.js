// Runs a command of ~/.config/shortcuts/commands. keys.json binds "my-tabs.run-<id>";
// this mod hosts it because every Orca layout keeps the tab strip on screen, and a mod
// command only reaches a shown copy.
import { appHome, exec, focused, notify, readTextFile, run, terminals } from 'herdr';
import { planCommand, registryFolder, validId } from './commands.js';

/** The session label of the terminal, or the session file its OMP process holds open. */
async function sessionOf(terminal) {
  if (!terminal) return '';
  const label = terminals().find((item) => item.address === terminal)?.labels?.['herdr.session'];
  if (label) return label;
  const info = await exec('hc', ['get', terminal, '--json'], { timeout: 4000 });
  if (info.code !== 0) return '';
  const { pid } = JSON.parse(info.stdout);
  const found = await exec('sh', [`${appHome()}/mods/my-tabs/session-file.sh`, String(pid)], { timeout: 8000 });
  return found.code === 0 ? found.stdout.trim() : '';
}

export async function runCommand(id) {
  if (!validId(id)) return;
  const path = `${registryFolder(appHome())}/commands/${id}.json`;
  let title = id;
  try {
    const text = await readTextFile(path);
    if (text === null) throw new Error(`${path} does not exist.`);
    const definition = JSON.parse(text);
    title = definition.title ?? id;
    const now = focused();
    const terminal = now?.terminal ?? null;
    // Only a command that uses {session} pays for the lookup.
    const session = text.includes('{session}') ? await sessionOf(terminal) : '';
    const plan = planCommand(definition, { session, terminal, cwd: now?.cwd });
    if (plan.error) throw new Error(plan.error);
    if (plan.open) run('terminal.open', plan.open);
    else {
      const result = await exec(plan.exec[0], plan.exec.slice(1), { cwd: plan.cwd, timeout: 30000 });
      if (result.code !== 0) throw new Error(result.stderr?.trim().split('\n').pop() || `Exit code ${result.code}.`);
    }
  } catch (error) {
    notify({ title, body: String(error?.message ?? error), level: 'error' });
  }
}
