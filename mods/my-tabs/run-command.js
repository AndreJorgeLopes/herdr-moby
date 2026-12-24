// Runs a command of ~/.config/shortcuts/commands. keys.json binds "my-tabs.run-<id>";
// this mod hosts it because every Orca layout keeps the tab strip on screen, and a mod
// command only reaches a shown copy.
import { appHome, exec, focused, notify, readTextFile, run, terminals } from 'herdr';
import { planCommand, registryFolder, validId } from './commands.js';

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
    const session = terminals().find((item) => item.address === terminal)?.labels?.['herdr.session'] ?? '';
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
