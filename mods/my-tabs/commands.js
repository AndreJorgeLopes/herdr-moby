// Custom commands of ~/.config/shortcuts/commands/<id>.json. No side effects: the Herdr
// runner (main.js) and the OMP extension share this plan and run it.

export const showModes = ['tab', 'right', 'down', 'background', 'type'];
export const validId = (id) => /^[a-z0-9][a-z0-9-]{0,47}$/.test(id);

/** The registry sits beside the Herdr app home: ~/.config/shortcuts. */
export const registryFolder = (appHome) => appHome.replace(/[^/]+$/, 'shortcuts');

export function commandProblem(definition) {
  if (!definition || typeof definition !== 'object') return 'The command file is not an object.';
  if (typeof definition.title !== 'string' || !definition.title.trim()) return 'The command needs a "title".';
  const argv = Array.isArray(definition.argv) && definition.argv.length > 0 && definition.argv.every((part) => typeof part === 'string');
  if (!argv && !(typeof definition.command === 'string' && definition.command.trim())) return 'The command needs "command" text or an "argv" list.';
  if (definition.show !== undefined && !showModes.includes(definition.show)) return `"show" must be one of ${showModes.join(', ')}.`;
  return null;
}

const quote = (value) => `'${String(value).replaceAll("'", `'\\''`)}'`;
const needs = {
  session: 'The focused terminal has no OMP session.',
  cwd: 'The focused pane has no folder.',
  terminal: 'Focus a terminal first.',
};

/**
 * context: { session, cwd, terminal } of the focused terminal. Returns { exec, cwd },
 * { open } (arguments of terminal.open) or { error }. "{session}" must never be empty:
 * a fork command without it would act on some other session.
 */
export function planCommand(definition, context) {
  const problem = commandProblem(definition);
  if (problem) return { error: problem };
  let missing = null;
  const fill = (text, escape) => text.replace(/\{(session|cwd|terminal)\}/g, (_, name) => {
    if (!context[name]) missing ??= name;
    return escape(context[name] ?? '');
  });
  const argv = definition.argv?.map((part) => fill(part, String));
  const line = argv ? argv.map(quote).join(' ') : fill(definition.command, quote);
  if (missing) return { error: needs[missing] };
  const show = definition.show ?? 'tab';
  const cwd = context.cwd || undefined;
  if (show === 'type') {
    if (!context.terminal) return { error: needs.terminal };
    return { exec: ['hc', 'send', context.terminal, argv ? line : definition.command] };
  }
  if (show === 'background') return { exec: argv ?? ['zsh', '-lc', line], cwd };
  // A shell stays open after the command, so its output is still there to read.
  return { open: { argv: ['zsh', '-lic', `${line}; exec zsh -il`], place: show, name: definition.title, ...(cwd ? { folder: cwd } : {}) } };
}
