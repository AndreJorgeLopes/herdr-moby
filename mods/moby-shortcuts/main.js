import { View, div } from 'gpui-kit';
import { h_flex, v_flex, Input, InputState } from 'gpui-base';
import { appHome, checking, closeOverlay, commands, exec, keys, props, readTextFile, shared, theme, writeTextFile } from 'herdr';
import { chordId, formatChord, parseChord } from './chords.js';
import { bindingsOf, ompChords, planHerdr, planOmp } from './edit.js';
import { customOmpRows, herdrRows, herdrTakes, lockedChord, runPrefix, searchShortcuts, unboundRows } from './model.js';
import { extensionRows, ompRows } from './omp.js';
import { referenceVersion } from './omp-reference.js';

// Each row has its own buttons, so it cannot sit in a virtual list. Page it instead:
// all rows at once exceed the app's script time budget.
const pageSize = 40;
const recorder = 'MobyRecorder';
const here = () => `${appHome()}/mods/moby-shortcuts`;
const registryFolder = () => appHome().replace(/[^/]+$/, 'shortcuts');
const rowId = (row) => [row.source, row.raw ?? row.action, row.key, row.kind].join('|');
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const stamp = () => new Date().toISOString().replace(/[-:.Z]/g, '').replace('T', '-');

const legend = 'App and terminal: everywhere in Herdr. Terminal only: while you type in a terminal. '
  + 'App only: not while you type in a terminal. Terminal (OMP): inside an OMP session.';

function button(t, id, title, fn, { active = false, role = 'button', small = false } = {}) {
  return h_flex().id(id).h(small ? 22 : 28).px(small ? 6 : 8).items_center().flex_none().rounded(4)
    .cursor_pointer().border_1().border_color(active ? t.accent : t.border)
    .bg(active ? t.hover : t.raised).text_color(t.foreground).text_size(small ? 11 : 13)
    .hover((s) => s.bg(t.hover)).role(role).accessibility_label(title).aria_selected(active)
    .on_click((_event, cx) => fn(cx)).child(title);
}

const muted = (t, text) => div().text_size(12).text_color(t.muted).child(text);

function keyCaps(t, chords, empty) {
  const caps = h_flex().flex_wrap().gap(4);
  if (!chords.length) return caps.child(div().text_size(12).text_color(t.dim).child(empty));
  return caps.children(chords.map((chord) => div().px(6).rounded(4).border_1().border_color(t.border).bg(t.raised)
    .font_semibold().child(formatChord(chord))));
}

function sourceBadge(t, source) {
  const color = source === 'OMP' ? t.done : t.accent;
  return div().px(5).rounded(4).border_1().border_color(color).text_color(color).text_size(10).font_semibold().child(source);
}

async function helper(script, args) {
  const result = await exec('bun', ['--no-env-file', `${here()}/${script}`, ...args], { timeout: 5000 });
  if (result.code !== 0) throw new Error(`${script} failed`);
  return JSON.parse(result.stdout);
}

export default class Shortcuts extends View {
  init(_props, cx) {
    const options = props() ?? {};
    this.search = InputState.new({ placeholder: 'Search by name, keys or words' });
    this.keyInput = InputState.new({ placeholder: 'Press Record, or type cmd-shift-k' });
    this.nameInput = InputState.new({ placeholder: 'Name, for example Git status' });
    this.commandInput = InputState.new({ placeholder: 'Command, for example git status' });
    this.search.on('change', (_event, cx) => { this.limit = pageSize; cx?.notify(); });
    for (const input of [this.keyInput, this.nameInput, this.commandInput]) {
      input.on('change', (_event, cx) => {
        if (this.editor) { this.editor.plan = null; this.editor.status = null; }
        cx?.notify();
      });
    }
    if (typeof options.query === 'string') this.search.set_value(options.query);
    this.recorderFocus = cx.focus_handle();
    this.recording = false;
    this.recordKeys = [];
    this.limit = pageSize;
    this.section = options.section === 'extensions' ? 'extensions' : 'keys';
    this.bindings = keys();
    this.commandMap = new Map(commands().map((command) => [command.name, command]));
    this.version = 0;
    this.omp = null;
    this.registry = null;
    this.errors = {};
    this.editor = null;
    this.confirm = null;
    this.status = null;
    this.width = 920;
    this.load(cx);
    if (!checking()) this.search.focus();
  }

  layout() {
    const selected = shared('layout');
    return typeof selected === 'string' && selected ? selected : null;
  }

  load(cx) {
    this.loading = true;
    cx.spawn(async (cx) => {
      await this.read();
      cx.notify();
    });
  }

  async read() {
    const [registry, omp] = await Promise.allSettled([
      helper('herdr-read.mjs', [appHome(), registryFolder()]),
      helper('omp-read.mjs', []),
    ]);
    this.registry = registry.status === 'fulfilled' ? registry.value : null;
    this.errors.registry = this.registry ? null : 'Could not read the commands and mods. Your own commands are not listed.';
    this.omp = omp.status === 'fulfilled' ? omp.value : null;
    this.errors.omp = this.omp ? null : 'Could not read the OMP files. Check that Bun is available to Herdr, then retry.';
    this.loading = false;
    this.version++;
  }

  customs() {
    return new Map((this.registry?.commands ?? []).map((command) => [command.id, command]));
  }

  rows() {
    const layout = this.layout();
    const key = `${this.version}|${layout}`;
    if (this.rowKey !== key) {
      const disabled = this.registry?.disabled.herdr ?? [];
      const herdr = herdrRows(this.bindings, this.commandMap, layout, { customs: this.customs(), disabled, variants: this.registry?.variants });
      const omp = [...customOmpRows(this.registry), ...ompRows(this.omp)];
      for (const row of omp) {
        const taker = row.chords.length ? herdrTakes(row.chords[0], herdr) : null;
        if (taker) {
          row.works = 'Herdr takes this key';
          row.note = `OMP never gets it. Herdr uses it for: ${taker.title}.`;
        }
      }
      const rank = (row) => row.custom ? 0 : !row.here ? 4 : row.source === 'OMP' ? 2 : row.unbound ? 3 : 1;
      this.allRows = [...herdr, ...unboundRows(this.registry, herdr, this.commandMap), ...omp]
        .map((row, order) => [rank(row), order, row]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((entry) => entry[2]);
      this.extensions = extensionRows(this.omp, omp);
      this.rowKey = key;
    }
    return this.allRows;
  }

  results() {
    const rows = this.rows();
    const query = this.search.value();
    if (this.found?.rows !== rows || this.found.query !== query) this.found = { rows, query, results: searchShortcuts(rows, query) };
    return this.found.results;
  }

  // ---- change plans ----

  orcaSections() {
    const variants = this.registry?.variants ?? [];
    return variants.map((name) => `layout:${name}`);
  }

  primary(sections) {
    const own = `layout:${this.layout()}`;
    return sections.includes(own) ? own : sections[0];
  }

  async keysPlan(change) {
    const path = `${appHome()}/keys.json`;
    const text = await readTextFile(path);
    if (text === null) return { errors: ['keys.json does not exist. Change one key in Herdr Settings first.'] };
    const plan = planHerdr({ text, commands: [...this.commandMap.values()], customs: change.customs ?? this.customs() },
      { ...change, primary: this.primary(change.sections) });
    plan.writes = plan.errors.length ? [] : [{ path, base: text, next: plan.next, backup: true }];
    return plan;
  }

  async ompPlan(action, chords) {
    const plan = planOmp(this.omp, { action, chords });
    if (!plan.errors.length) {
      const written = await helper('omp-write.mjs', [JSON.stringify({ action, chords })]);
      if (written.error) plan.errors.push(written.error);
      else Object.assign(plan, { omp: { action, chords, base: written.base }, path: written.path });
    }
    plan.writes = [];
    return plan;
  }

  async disabledWrite(change) {
    const path = `${registryFolder()}/disabled.json`;
    const base = await readTextFile(path);
    const value = base === null ? {} : JSON.parse(base);
    const next = { herdr: value.herdr ?? [], omp: value.omp ?? [] };
    change(next);
    return { path, base, next: json(next) };
  }

  /** The plan for Disable, Enable or Delete of a row's keybind. */
  async rowPlan(row, op) {
    if (row.source === 'Herdr') {
      const plan = await this.keysPlan({ op, row, sections: row.sections });
      if (plan.errors.length || (op === 'delete' && !row.off)) return plan;
      const changed = plan.changes.map((change) => change.section);
      plan.writes.push(await this.disabledWrite((list) => {
        list.herdr = list.herdr.filter((entry) => !(chordId(entry.key) === row.id && entry.action === row.raw));
        if (op === 'disable') list.herdr.push({ key: row.key, action: row.raw, sections: changed });
      }));
      return plan;
    }
    if (row.custom) return this.customKeyPlan(row, null);
    const saved = (this.registry?.disabled.omp ?? []).find((entry) => entry.action === row.action);
    const chords = op === 'disable' ? [] : op === 'enable' ? saved?.chords ?? null : null;
    const plan = await this.ompPlan(row.action, chords);
    if (!plan.errors.length && (op !== 'delete' || saved)) {
      plan.writes.push(await this.disabledWrite((list) => {
        list.omp = list.omp.filter((entry) => entry.action !== row.action);
        if (op === 'disable' && row.yours) list.omp.push({ action: row.action, chords: row.chords });
      }));
    }
    return plan;
  }

  /** The OMP keybind of one of your commands lives in its command file. */
  async customKeyPlan(row, chord) {
    const path = `${registryFolder()}/commands/${row.custom}.json`;
    const base = await readTextFile(path);
    if (base === null) return { errors: [`${path} does not exist.`] };
    const definition = JSON.parse(base);
    const replaced = [];
    let ompKey;
    if (chord !== null) {
      const list = ompChords(chord);
      if (list?.length !== 1) return { errors: ['Record one keybind, such as alt-k.'] };
      ompKey = list[0];
      for (const other of this.rows()) {
        if (other.source === 'OMP' && other.action !== row.action && other.chords.some((value) => chordId(value) === chordId(ompKey))) {
          replaced.push(`${formatChord(ompKey)} is also: ${other.title}.`);
        }
      }
      definition.ompKey = ompKey;
    } else delete definition.ompKey;
    return { errors: [], replaced, notes: [], kept: [], restart: true, path, writes: [{ path, base, next: json(definition) }] };
  }

  /** Where a new keybind goes. Your commands run from the sidebar mod of the Orca layouts. */
  addSections(row, terminalOnly) {
    if (terminalOnly) return ['terminal'];
    const orca = this.orcaSections();
    const layout = this.layout();
    return row.custom || orca.includes(`layout:${layout}`) ? orca : ['global'];
  }

  async editorPlan(editor) {
    const chord = this.keyInput.value().trim();
    if (editor.type === 'new') return this.newPlan(editor, chord);
    const { row } = editor;
    if (row.source === 'Herdr') {
      const sections = row.unbound ? this.addSections(row, editor.terminalOnly) : row.sections;
      return this.keysPlan({ op: row.unbound ? 'add' : 'edit', row: row.unbound ? null : row, action: row.raw, chord, sections });
    }
    if (row.custom) return this.customKeyPlan(row, chord);
    const chords = ompChords(chord);
    if (!chords?.length) return { errors: ['Record a keybind, or type one such as alt-p.'] };
    const plan = await this.ompPlan(row.action, chords);
    if (chords.some((value) => parseChord(value)?.mods.includes('cmd'))) plan.notes.push('Terminals usually keep ⌘ keys, so OMP may not get it.');
    return plan;
  }

  async newPlan(editor, chord) {
    const text = this.commandInput.value();
    if (editor.kind === 'type') {
      if (!text) return { errors: ['Enter the text to type.'] };
      return this.keysPlan({ op: 'add', action: `send:${text}${editor.enter ? '\r' : ''}`, chord, sections: ['terminal'] });
    }
    const title = this.nameInput.value().trim();
    const id = slug(title);
    if (!id) return { errors: ['Enter a name.'] };
    if (!text.trim()) return { errors: ['Enter the command to run.'] };
    const path = `${registryFolder()}/commands/${id}.json`;
    if (await readTextFile(path) !== null) return { errors: [`A command named "${id}" exists. Use another name.`] };
    const apps = editor.apps === 'both' ? ['herdr', 'omp'] : [editor.apps];
    const definition = { title, command: text.trim(), show: editor.show, apps };
    let plan = { errors: [], replaced: [], notes: [], kept: [], writes: [] };
    if (chord && apps.includes('herdr')) {
      const customs = new Map([...this.customs(), [id, definition]]);
      plan = await this.keysPlan({ op: 'add', action: `${runPrefix}${id}`, chord, sections: this.addSections({ custom: id }, false), customs });
      if (plan.errors.length) return plan;
    } else if (chord) {
      const list = ompChords(chord);
      if (list?.length !== 1) return { errors: ['Record one keybind, such as alt-k.'] };
      definition.ompKey = list[0];
    }
    plan.writes.unshift({ path, base: null, next: json(definition) });
    plan.path = path;
    plan.restart = apps.includes('omp');
    return plan;
  }

  async apply(plan) {
    if (plan.omp) {
      const written = await helper('omp-write.mjs', [JSON.stringify({ ...plan.omp, apply: true })]);
      if (written.error) throw new Error(written.error);
    }
    const keysPath = `${appHome()}/keys.json`;
    let backup = null;
    for (const write of plan.writes) {
      if (write.backup) {
        backup = `${write.path}.bak-${stamp()}`;
        await writeTextFile(backup, write.base, null);
      }
      await writeTextFile(write.path, write.next, write.base);
      if (write.path === keysPath) {
        this.bindings = bindingsOf(write.next);
        // The app reports a rejected keys.json in keys.error, shortly after it reads the file.
        await exec('sleep', ['0.7']);
        const rejected = await readTextFile(`${appHome()}/keys.error`);
        if (rejected) throw new Error(`Herdr rejected keys.json: ${rejected.trim()} Backup: ${backup}`);
      }
    }
    await this.read();
    return plan.omp || plan.restart ? 'Saved. Restart running OMP sessions to use it.' : 'Saved. It works now.';
  }

  run(cx, task, fail) {
    cx.spawn(async (cx) => {
      try {
        await task();
      } catch (error) {
        fail(`${error?.message ?? error}`);
      }
      cx.notify();
    });
  }

  review(cx) {
    const editor = this.editor;
    editor.status = null;
    this.run(cx, async () => { editor.plan = await this.editorPlan(editor); },
      (message) => { editor.plan = { errors: [`Could not prepare the change: ${message}`] }; });
  }

  save(cx, holder) {
    const plan = holder.plan;
    if (!plan || plan.errors.length || holder.saving) return;
    holder.saving = true;
    cx.notify();
    this.run(cx, async () => {
      this.status = { ok: true, text: await this.apply(plan) };
      this.editor = null;
      this.confirm = null;
    }, (message) => {
      holder.saving = false;
      holder.plan = { errors: [`Not saved: ${message}`] };
    });
  }

  ask(cx, row, op) {
    const confirm = { id: rowId(row), op, plan: null };
    this.confirm = confirm;
    this.status = null;
    cx.notify();
    this.run(cx, async () => {
      confirm.plan = op === 'remove-command'
        ? { errors: [], replaced: [], notes: ['The command file is deleted.'], kept: [], writes: [], remove: `${registryFolder()}/commands/${row.custom}.json` }
        : await this.rowPlan(row, op);
    }, (message) => { confirm.plan = { errors: [`Could not prepare the change: ${message}`] }; });
  }

  removeCommand(cx, confirm) {
    this.run(cx, async () => {
      const result = await exec('rm', ['--', confirm.plan.remove]);
      if (result.code !== 0) throw new Error(result.stderr?.trim() || 'rm failed');
      await this.read();
      this.confirm = null;
      this.status = { ok: true, text: 'Command deleted.' };
    }, (message) => { confirm.plan = { errors: [`Not deleted: ${message}`] }; });
  }

  // ---- editor ----

  open(cx, editor) {
    this.editor = { plan: null, status: null, ...editor };
    this.confirm = null;
    this.status = null;
    this.recording = false;
    this.keyInput.set_value(editor.row && !editor.row.unbound ? editor.row.key : '');
    this.nameInput.set_value('');
    this.commandInput.set_value('');
    cx.notify();
  }

  record(cx) {
    this.recording = true;
    // A chord that Herdr already binds runs its action before a key handler sees it.
    // Binding the same chords for the recorder's own context takes them back.
    const taken = [...new Set(keys().map((binding) => binding.keys))].filter((key) => chordId(key) !== lockedChord);
    try {
      cx.bind_keys(taken.map((keystroke, index) => ({ keystroke, action: `moby-record-${index}`, context: recorder })));
      this.recordKeys = taken;
    } catch (error) {
      this.recordKeys = [];
      this.editor.status = { ok: false, text: `Recording cannot take keys that are in use: ${error?.message ?? error}` };
    }
    this.recorderFocus.focus();
    cx.notify();
  }

  captured(cx, keystroke) {
    this.recording = false;
    if (keystroke !== 'escape') this.keyInput.set_value(keystroke);
    if (this.editor) this.editor.plan = null;
    cx.notify();
  }

  field(t, label, element) {
    return h_flex().items_start().gap(10).child(div().w(90).flex_none().pt(5).text_color(t.muted).child(label))
      .child(v_flex().flex_1().min_w(0).gap(4).child(element));
  }

  input(t, state) {
    return Input.new(state).h(30).px(7).rounded(4).bg(t.background).border_1().border_color(t.input);
  }

  choices(t, id, options, selected, choose) {
    return h_flex().flex_wrap().gap(4).children(options.map(([value, label]) => button(t, `${id}-${value}`, label, (cx) => {
      choose(value);
      this.editor.plan = null;
      this.editor.status = null;
      cx.notify();
    }, { active: value === selected, role: 'radio_button', small: true })));
  }

  keyField(t) {
    const chord = this.keyInput.value().trim();
    const box = v_flex().id('shortcuts-recorder').gap(3).key_context(recorder).track_focus(this.recorderFocus)
      .on_key_down((event, cx) => {
        if (!this.recording) return;
        cx.stop_propagation();
        this.captured(cx, event.keystroke);
      })
      .child(h_flex().gap(6).items_center()
        .child(this.input(t, this.keyInput).flex_1())
        .child(button(t, 'shortcuts-record', this.recording ? 'Press the keys now (Esc stops)' : 'Record',
          (cx) => this.record(cx), { active: this.recording })));
    this.recordKeys.forEach((keystroke, index) => box.on_action(`moby-record-${index}`, (_event, cx) => {
      if (this.recording) this.captured(cx, keystroke);
    }));
    return box.when(Boolean(parseChord(chord)), (e) => e.child(muted(t, `Reads as ${formatChord(chord)}`)));
  }

  renderEditor(t) {
    const editor = this.editor;
    const { type, row } = editor;
    const form = v_flex().id('shortcuts-editor').flex_1().min_h(0).overflow_y_scrollbar().gap(10);
    if (type === 'key') {
      form.child(h_flex().items_center().gap(8).child(sourceBadge(t, row.source))
        .child(div().font_semibold().child(`Keybind for: ${row.title}`)))
        .child(muted(t, row.description));
      form.child(this.field(t, 'Keybind', this.keyField(t)));
      if (row.source === 'Herdr' && row.unbound && !row.custom) {
        form.child(this.field(t, 'Works in', this.choices(t, 'works', [['app', 'App and terminal'], ['terminal', 'Terminal only']],
          editor.terminalOnly ? 'terminal' : 'app', (value) => { editor.terminalOnly = value === 'terminal'; })));
      } else {
        form.child(this.field(t, 'Works in', div().pt(5).child(row.unbound ? (row.source === 'OMP' ? 'Terminal (OMP)' : 'App and terminal, Orca layouts') : [row.works, row.layouts].filter(Boolean).join(', '))));
      }
    } else {
      form.child(div().font_semibold().child('New command'))
        .child(muted(t, 'For an action that Herdr or OMP already has, find it in the list and press Add keybind.'))
        .child(this.field(t, 'It should', this.choices(t, 'kind', [['run', 'Run a terminal command'], ['type', 'Type text into the terminal']],
          editor.kind, (value) => { editor.kind = value; })));
      if (editor.kind === 'run') {
        form.child(this.field(t, 'Name', this.input(t, this.nameInput)))
          .child(this.field(t, 'Command', this.input(t, this.commandInput)))
          .child(this.field(t, 'Show it', this.choices(t, 'show', [['tab', 'In a new tab'], ['right', 'In a split on the right'],
            ['down', 'In a split below'], ['background', 'In the background'], ['type', 'Type it into my terminal']],
          editor.show, (value) => { editor.show = value; })))
          .child(this.field(t, 'Use it in', this.choices(t, 'apps', [['herdr', 'Herdr'], ['omp', 'OMP'], ['both', 'Herdr and OMP']],
            editor.apps, (value) => { editor.apps = value; })));
      } else {
        form.child(this.field(t, 'Text', this.input(t, this.commandInput)))
          .child(this.field(t, 'Then', this.choices(t, 'enter', [['yes', 'Press Enter'], ['no', 'Do not press Enter']],
            editor.enter ? 'yes' : 'no', (value) => { editor.enter = value === 'yes'; })))
          .child(this.field(t, 'Works in', div().pt(5).child('Terminal only')));
      }
      form.child(this.field(t, 'Keybind', this.keyField(t)));
    }
    if (editor.status) form.child(div().text_color(t.blocked).child(editor.status.text));
    if (editor.plan) form.child(this.renderPlan(t, editor.plan));
    const ready = Boolean(editor.plan && !editor.plan.errors.length);
    return form.child(h_flex().gap(6)
      .child(ready
        ? button(t, 'editor-confirm', editor.saving ? 'Saving…' : 'Confirm', (cx) => this.save(cx, editor), { active: true })
        : button(t, 'editor-save', 'Save', (cx) => this.review(cx), { active: true }))
      .child(button(t, 'editor-back', 'Cancel', (cx) => { this.editor = null; this.recording = false; cx.notify(); })));
  }

  /** What a change does, in plain words. Empty lists are not shown. */
  renderPlan(t, plan) {
    const box = v_flex().gap(3).p(8).rounded(6).border_1().border_color(plan.errors.length ? t.blocked : t.border).bg(t.background);
    if (plan.errors.length) return box.children(plan.errors.map((line) => div().text_color(t.blocked).child(line)));
    const lines = [...plan.replaced, ...plan.notes, ...plan.kept.map((line) => `Not changed: ${line}`)];
    const files = plan.remove ? [plan.remove] : [...(plan.omp ? [plan.path] : []), ...plan.writes.map((write) => write.path)];
    return box.children((lines.length ? lines : ['No other keybind is affected.']).map((line) => div().text_size(12).child(line)))
      .child(div().text_size(11).text_color(t.dim).child(`Writes: ${files.join(', ')}`));
  }

  // ---- list ----

  actions(t, row, index) {
    const box = h_flex().gap(4).flex_none().justify_end().flex_wrap();
    const add = (name, label, fn) => box.child(button(t, `${name}-${index}`, label, fn, { small: true }));
    if (row.locked) return box;
    if (row.unbound) {
      add('bind', 'Add keybind', (cx) => this.open(cx, { type: 'key', row }));
      if (row.custom && row.source === 'Herdr') add('remove', 'Delete command', (cx) => this.ask(cx, row, 'remove-command'));
      return box;
    }
    if (row.off) add('enable', 'Enable', (cx) => this.ask(cx, row, 'enable'));
    else {
      add('edit', 'Edit', (cx) => this.open(cx, { type: 'key', row }));
      // One of your OMP commands has no off state: delete its keybind instead.
      if (!(row.source === 'OMP' && row.custom) && row.raw !== 'terminal') add('disable', 'Disable', (cx) => this.ask(cx, row, 'disable'));
    }
    if (row.source === 'Herdr' || row.custom || row.yours) add('delete', 'Delete', (cx) => this.ask(cx, row, 'delete'));
    return box;
  }

  renderRow(t, row, index, narrow) {
    const details = v_flex().flex_1().min_w(0).gap(1)
      .child(div().font_medium().child(row.title))
      .when(Boolean(row.description), (e) => e.child(muted(t, row.description)))
      .when(Boolean(row.note), (e) => e.child(div().text_size(12).text_color(t.blocked).child(row.note)));
    const works = v_flex().min_w(0).id(`works-${index}`).tooltip(row.action)
      .child(div().text_size(12).text_color(row.off || !row.here ? t.dim : t.foreground).child(row.works))
      .child(div().text_size(11).text_color(t.muted).child([row.layouts, row.custom ? 'Your command' : row.yours ? 'Changed by you' : ''].filter(Boolean).join(' · ')));
    const caps = keyCaps(t, row.chords, row.off ? 'Off' : 'No keybind');
    const line = (narrow ? v_flex() : h_flex()).gap(narrow ? 3 : 10).p(7);
    const badge = h_flex().w(52).flex_none().child(sourceBadge(t, row.source));
    if (narrow) {
      line.child(h_flex().items_center().gap(7).child(badge).child(caps).child(div().flex_1()).child(this.actions(t, row, index)))
        .child(details).child(works);
    } else {
      line.items_start().child(badge).child(caps.w(104).flex_none()).child(details)
        .child(works.w(140).flex_none()).child(this.actions(t, row, index).w(178));
    }
    const holder = v_flex().id(`shortcut-${index}`).border_b(1).border_color(t.border).role('list_item').child(line);
    const confirm = this.confirm;
    if (confirm?.id !== rowId(row)) return holder;
    const verb = { delete: 'Delete this keybind', disable: 'Turn this keybind off', enable: 'Turn this keybind on', 'remove-command': 'Delete this command' }[confirm.op];
    return holder.child(v_flex().gap(6).px(7).pb(7)
      .child(div().font_medium().child(`${verb}?`))
      .child(confirm.plan ? this.renderPlan(t, confirm.plan) : muted(t, 'Checking…'))
      .child(h_flex().gap(6)
        .when(Boolean(confirm.plan && !confirm.plan.errors.length), (e) => e.child(button(t, 'row-confirm', confirm.saving ? 'Saving…' : 'Confirm',
          (cx) => confirm.plan.remove ? this.removeCommand(cx, confirm) : this.save(cx, confirm), { active: true, small: true })))
        .child(button(t, 'row-cancel', 'Cancel', (cx) => { this.confirm = null; cx.notify(); }, { small: true }))));
  }

  renderColumns(t, names) {
    return h_flex().gap(10).px(7).py(3).border_b(1).border_color(t.border).text_size(11).text_color(t.muted).font_semibold()
      .children(names.map(([name, width]) => width ? div().w(width).flex_none().child(name) : div().flex_1().min_w(0).child(name)));
  }

  renderExtensions(t) {
    const query = this.search.value();
    const groups = this.extensions.map(({ file, path, entries }) => {
      const items = entries.map((entry) => ({ ...entry, source: 'OMP', title: entry.name, action: file, works: 'Terminal (OMP)',
        layouts: entry.status, chords: entry.chord ? [entry.chord] : [] }));
      return { file, path, items: searchShortcuts(items, query), dynamic: (this.omp?.extensions ?? []).find((item) => item.file === file)?.dynamic };
    }).filter((group) => !query.trim() || group.items.length);
    return v_flex().gap(8)
      .children(groups.map(({ file, path, items, dynamic }) => v_flex().gap(2)
        .child(h_flex().gap(8).items_center().child(div().font_semibold().child(file)).child(div().text_size(11).text_color(t.dim).child(path)))
        .when(items.length === 0, (e) => e.child(muted(t, dynamic ? 'Its keys and commands come from your command files. See All shortcuts.' : 'No key or command.')))
        .children(items.map((entry) => h_flex().items_start().gap(10).px(7).py(4).border_b(1).border_color(t.border)
          .child(entry.chord ? keyCaps(t, entry.chords, '').w(104).flex_none() : div().w(104).flex_none().font_semibold().child(entry.name))
          .child(div().flex_1().min_w(0).child(entry.description || 'No description in the source.'))
          .child(v_flex().w(220).flex_none().child(div().text_size(12).child('Terminal (OMP)')).child(div().text_size(11).text_color(t.muted).child(entry.status)))))))
      .when(groups.length === 0, (e) => e.child(muted(t, 'No matching extension entry.').p(8)))
      .child(muted(t, 'Change an extension key in its source file.'));
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const narrow = this.width < 640;
    const tab = (id, label) => button(t, `tab-${id}`, label, (cx) => {
      this.section = id; this.editor = null; this.confirm = null; cx.notify();
    }, { active: this.section === id, role: 'tab' });
    const root = v_flex().id('moby-shortcuts').size_full().min_h(0).p(12).gap(7).bg(t.popover).text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => {
        if (size.width !== this.width) { this.width = size.width; cx.notify(); }
      })
      .child(h_flex().items_center().justify_between().gap(7)
        .child(h_flex().items_center().gap(8)
          .child(div().text_size(18).font_semibold().child('Shortcuts'))
          .child(tab('keys', 'All shortcuts'))
          .child(tab('extensions', 'OMP extensions')))
        .child(h_flex().gap(6)
          .when(this.section === 'keys' && !this.editor, (e) => e.child(button(t, 'shortcuts-add', 'New command',
            (cx) => this.open(cx, { type: 'new', kind: 'run', show: 'tab', apps: 'herdr', enter: true }))))
          .child(button(t, 'shortcuts-close', 'Close', () => { const id = props()?.overlay; if (id) closeOverlay(id); }))));
    if (this.editor) return root.child(this.renderEditor(t));

    root.child(this.input(t, this.search));
    if (this.status) root.child(div().text_color(this.status.ok ? t.done : t.blocked).child(this.status.text));
    for (const message of [this.errors.registry, this.errors.omp, ...(this.omp?.warnings ?? []), ...(this.registry?.warnings ?? [])]) {
      if (message) root.child(muted(t, message));
    }
    if (this.errors.omp || this.errors.registry) root.child(h_flex().child(button(t, 'shortcuts-retry', 'Retry', (cx) => { this.load(cx); cx.notify(); })));
    if (this.section === 'extensions') {
      return root.child(this.renderColumns(t, [['Keybind', 104], ['What it does', 0], ['Works in', 220]]))
        .child(v_flex().id('shortcuts-extensions').flex_1().min_h(0).overflow_y_scrollbar().child(this.renderExtensions(t)));
    }
    const results = this.results();
    const rest = results.length - this.limit;
    root.child(muted(t, this.loading ? 'Reading local files…'
      : `${results.length} of ${rows.length}, for your layout ${this.layout() ?? '(not reported)'}. OMP keys: ${referenceVersion} defaults and your changes.`))
      .child(muted(t, legend));
    if (!narrow) root.child(this.renderColumns(t, [['App', 52], ['Keybind', 104], ['What it does', 0], ['Works in', 140], ['Change', 178]]));
    return root.child(v_flex().id('shortcuts-results').flex_1().min_h(0).overflow_y_scrollbar().role('list')
      .children(results.slice(0, this.limit).map((row, index) => this.renderRow(t, row, index, narrow)))
      .when(rest > 0, (e) => e.child(h_flex().p(8).child(button(t, 'shortcuts-more', `Show ${Math.min(rest, pageSize)} more (${rest} left)`,
        (cx) => { this.limit += pageSize; cx.notify(); }))))
      .when(results.length === 0, (e) => e.child(muted(t, 'No matching shortcuts.').p(8))));
  }
}
