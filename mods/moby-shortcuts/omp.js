import { defaults } from './omp-reference.js';

// OMP migrates legacy IDs before it merges files. The panel never writes them back.
const legacy = new Map(Object.entries({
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
    return {
      action, description, scope: ompScope(action),
      key: (remap ? remap.chords.join(', ') : base) || 'Unbound',
      status: remap ? (remap.chords.length ? `${remap.source} remap` : `Disabled by ${remap.source.toLowerCase()}`)
        : snapshot ? 'Built-in default' : 'Default reference',
      source: remap?.path,
    };
  });
  for (const [action, { chords, path }] of remaps) {
    if (!Object.hasOwn(defaults, action)) rows.push({ action, key: chords.join(', ') || 'Unbound',
      description: 'Found in a remap file. This reference cannot confirm that OMP uses it.',
      scope: 'Unverified', status: 'Action not in reference', source: path });
  }
  rows.push({ action: '/speak', key: 'Ctrl+Alt+S, Alt+S', scope: 'OMP extension', status: 'Documented local extension',
    description: 'Read the last reply aloud, pause, resume, or stop. Requires the local Speak extension. Alt+S is also assigned to folding asides.' });
  return rows;
}
