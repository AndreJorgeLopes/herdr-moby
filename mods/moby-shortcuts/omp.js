import { chordId } from './chords.js';
import { defaults } from './omp-reference.js';

// OMP migrates legacy IDs before it merges files. A save replaces a legacy line with the current ID.
export const legacy = new Map(Object.entries({
  interrupt: 'app.interrupt', clear: 'app.clear', exit: 'app.exit', suspend: 'app.suspend',
  displayReset: 'app.display.reset', cycleThinkingLevel: 'app.thinking.cycle',
  cycleModelForward: 'app.model.cycleForward', cycleModelBackward: 'app.model.cycleBackward',
  selectModel: 'app.model.select', selectModelTemporary: 'app.model.selectTemporary', togglePlanMode: 'app.plan.toggle',
  historySearch: 'app.history.search', expandTools: 'app.tools.expand', toggleThinking: 'app.thinking.toggle',
  externalEditor: 'app.editor.external', followUp: 'app.message.followUp', retry: 'app.retry', dequeue: 'app.message.dequeue',
  pasteImage: 'app.clipboard.pasteImage', pasteTextRaw: 'app.clipboard.pasteTextRaw',
  copyLine: 'app.clipboard.copyLine', copyPrompt: 'app.clipboard.copyPrompt',
  newSession: 'app.session.new', tree: 'app.session.tree', fork: 'app.session.fork', resume: 'app.session.resume',
  observeSessions: 'app.session.observe', toggleSTT: 'app.stt.toggle', toggleSessionNamedFilter: 'app.session.togglePath',
}));
for (const id of ['cursorUp', 'cursorDown', 'cursorLeft', 'cursorRight', 'cursorWordLeft', 'cursorWordRight',
  'cursorLineStart', 'cursorLineEnd', 'jumpForward', 'jumpBackward', 'pageUp', 'pageDown', 'deleteCharBackward',
  'deleteCharForward', 'deleteWordBackward', 'deleteWordForward', 'deleteToLineStart', 'deleteToLineEnd', 'yank', 'yankPop', 'undo']) {
  legacy.set(id, `tui.editor.${id}`);
}
for (const id of ['newLine', 'submit', 'tab', 'copy']) legacy.set(id, `tui.input.${id}`);
for (const id of ['up', 'down', 'pageUp', 'pageDown', 'confirm', 'cancel']) {
  legacy.set(`select${id[0].toUpperCase()}${id.slice(1)}`, `tui.select.${id}`);
}

const yielding = new Map([['app.message.followUp', 'Ctrl+Q'], ['app.message.dequeue', 'Shift+Up']]);
const keysOf = (key) => Array.isArray(key) ? key : [key];
const notes = { 'app.session.fork': "OMP's built-in session fork. It is not the custom omp-fork command." };
// OMP never binds an extension shortcut on these (extensions.md, "Constraints and pitfalls").
const reserved = new Set(['ctrl+c', 'ctrl+d', 'ctrl+z', 'ctrl+k', 'ctrl+p', 'ctrl+l', 'ctrl+o', 'ctrl+t', 'ctrl+g', 'ctrl+q',
  'alt+m', 'shift+tab', 'shift+ctrl+p', 'alt+enter', 'escape', 'enter'].map(chordId));

function ompScope(action) {
  if (action.startsWith('app.transcript.')) return 'Fullscreen transcript';
  if (action.startsWith('app.tree.')) return 'Session tree';
  if (/^app\.session\.(toggle|rename|delete|pin|unpin|family)/.test(action)) return 'Resume picker';
  if (action.startsWith('tui.editor.')) return 'Editor';
  if (action.startsWith('tui.input.')) return 'Text input';
  if (action.startsWith('tui.select.')) return 'List selection';
  return 'OMP program';
}

export function ompRows(snapshot) {
  const remaps = new Map();
  for (const [layer, source] of [[snapshot?.inherited, 'Inherited'], [snapshot?.own, snapshot?.profile === 'default' ? 'Default-profile' : 'Profile']]) {
    for (const [id, keys] of layer?.entries ?? []) {
      remaps.set(legacy.get(id) ?? id, { chords: keysOf(keys), source, path: layer.path });
    }
  }
  const claims = new Set();
  for (const [action, { chords }] of remaps) {
    if (Object.hasOwn(defaults, action)) for (const key of chords) claims.add(key.toLowerCase());
  }
  const rows = Object.entries(defaults).map(([action, [keys, description]]) => {
    const remap = remaps.get(action);
    const yields = yielding.get(action);
    let base = keys;
    if (action === 'app.clipboard.pasteImage') {
      if (snapshot?.platform === 'darwin') base += ', Cmd+V';
      else if (snapshot?.platform === 'win32') base += ', Alt+V';
      else if (!snapshot?.platform) base += ', Cmd+V (macOS), Alt+V (Windows)';
    }
    if (!remap && yields && claims.has(yields.toLowerCase())) base = base.split(', ').filter((key) => key !== yields).join(', ');
    return ompRow(action, description, ompScope(action), remap ? remap.chords : base ? base.split(', ') : [],
      remap ? (remap.chords.length ? `${remap.source} remap` : `Disabled by ${remap.source.toLowerCase()}`)
        : snapshot ? 'Built-in default' : 'Default reference',
      notes[action] ?? '', remap?.path);
  });
  for (const [action, { chords, path }] of remaps) {
    if (!Object.hasOwn(defaults, action)) rows.push(ompRow(action, action, 'Unverified', chords, 'Action not in reference',
      'Found in a remap file. This reference cannot confirm that OMP uses it.', path));
  }
  return rows;
}

function ompRow(action, title, scope, chords, status, description, path) {
  return { source: 'OMP', action, title, description, scope, chords, key: chords.join(', ') || 'Unbound', status, path,
    unbound: chords.length === 0 };
}

/** Shortcuts and commands registered by the profile's extension files. */
export function extensionRows(snapshot, rows) {
  const files = snapshot?.extensions ?? [];
  const holders = new Map();
  for (const { file, shortcuts } of files) {
    for (const { chord } of shortcuts) holders.set(chordId(chord), [...(holders.get(chordId(chord)) ?? []), file]);
  }
  const statusOf = (chord, file) => {
    const id = chordId(chord);
    if (reserved.has(id)) return 'Reserved by OMP, not bound';
    const others = holders.get(id).filter((holder) => holder !== file);
    if (others.length) return `Also in ${others.join(', ')}; only the last one loaded is bound`;
    const actions = rows.filter((row) => row.chords.some((value) => chordId(value) === id));
    const app = actions.find((row) => row.action.startsWith('app.'));
    if (app) return `Also ${app.action}; the OMP action usually takes the key first`;
    if (actions.length) return `Replaces ${actions[0].action} in text fields`;
    return 'Registered';
  };
  return files.map(({ file, path, shortcuts, commands }) => ({
    file, path,
    entries: [
      ...shortcuts.map(({ chord, description }) => ({ kind: 'Key', name: chord, chord, description, status: statusOf(chord, file) })),
      ...commands.map(({ name, description }) => ({ kind: 'Command', name: `/${name}`, description, status: 'No key binding' })),
    ],
  }));
}
