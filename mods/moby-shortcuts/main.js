import { View, div } from 'gpui-kit';
import { h_flex, v_flex, Input, InputState } from 'gpui-base';
import { appHome, checking, closeOverlay, commands, exec, focused, keys, panes, props, readTextFile, shared, theme, writeTextFile } from 'herdr';
import { formatChord, parseChord } from './chords.js';
import { bindingsOf, escapeSend, groupChanges, ompChords, planHerdr, planOmp, unescapeSend } from './edit.js';
import { customRows, describe, focusContexts, herdrRows, searchShortcuts } from './model.js';
import { extensionRows, ompRows } from './omp.js';
import { referenceVersion } from './omp-reference.js';

const terminal = 'terminal';
// Each row has its own buttons, so it cannot sit in a virtual list. Page it instead:
// all rows at once exceed the app's script time budget.
const pageSize = 40;
const focusLabel = (value) => value === 'app' ? 'App' : value === terminal ? 'Terminal' : `Mod: ${value.slice(4)}`;
const here = () => `${appHome()}/mods/moby-shortcuts`;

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
    this.search = InputState.new({ placeholder: 'Search Herdr and OMP by key, action, or words' });
    this.chordInput = InputState.new({ placeholder: 'cmd-shift-k or ⌘⇧K' });
    this.actionInput = InputState.new({ placeholder: 'Action' });
    this.search.on('change', (_event, cx) => { this.limit = pageSize; cx?.notify(); });
    this.limit = pageSize;
    for (const input of [this.chordInput, this.actionInput]) {
      input.on('change', (_event, cx) => {
        if (this.editor) { this.editor.plan = null; this.editor.status = null; }
        cx?.notify();
      });
    }
    if (typeof options.query === 'string') this.search.set_value(options.query);
    this.section = options.section === 'extensions' ? 'extensions' : 'keys';
    this.bindings = keys();
    this.catalog = commands();
    this.commandMap = new Map(this.catalog.map((command) => [command.name, command]));
    this.contexts = focusContexts(this.bindings);
    this.focus = 'app';
    const current = focused();
    if (current?.terminal) this.focus = terminal;
    else if (current?.pane) {
      const mod = panes().find((pane) => pane.pane === current.pane)?.mod;
      if (mod) {
        this.focus = `mod:${mod}`;
        if (!this.contexts.includes(this.focus)) this.contexts.push(this.focus);
      }
    }
    this.version = 0;
    this.omp = null;
    this.registry = null;
    this.errors = {};
    this.editor = null;
    this.draft = options.draft && typeof options.draft === 'object' ? { ...options.draft, preview: Boolean(options.preview) } : null;
    this.width = 920;
    this.load(cx, options.draft?.profile);
    if (!checking() && !this.draft) this.search.focus();
  }

  layout() {
    const selected = shared('layout');
    return typeof selected === 'string' && selected ? selected : null;
  }

  load(cx, profile) {
    this.loading = true;
    this.menu = null;
    cx.spawn(async (cx) => {
      const [registry, omp] = await Promise.allSettled([
        this.registry ? Promise.resolve(this.registry) : helper('herdr-read.mjs', [appHome()]),
        helper('omp-read.mjs', profile ? [profile] : []),
      ]);
      this.registry = registry.status === 'fulfilled' ? registry.value : null;
      this.errors.registry = registry.status === 'fulfilled' ? null : 'Could not read mod registrations. Custom commands are not listed.';
      this.omp = omp.status === 'fulfilled' ? omp.value : null;
      this.errors.omp = omp.status === 'fulfilled' ? null : 'Could not read local OMP files. Check that Bun is available to Herdr, then retry.';
      this.loading = false;
      this.version++;
      if (this.draft && !this.editor) await this.openDraft(cx);
      cx.notify();
    });
  }

  rows() {
    const layout = this.layout();
    const key = `${this.version}|${layout}|${this.focus}`;
    if (this.rowKey !== key) {
      const omp = ompRows(this.omp);
      this.allRows = [...herdrRows(this.bindings, this.catalog, layout, this.focus), ...customRows(this.registry, this.bindings, layout), ...omp];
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

  // ---- editor ----

  open(cx, editor) {
    const row = editor.row;
    this.editor = { plan: null, status: null, ...editor };
    this.menu = null;
    if (editor.source === 'Herdr') {
      this.chordInput.set_value(editor.chord ?? (row && editor.op !== 'add' ? row.key : ''));
      this.actionInput.set_value(editor.action ?? (row ? escapeSend(row.raw) : ''));
      this.editor.scope ??= editor.op === 'add' ? 'layout' : 'section';
    } else {
      this.chordInput.set_value(editor.chord ?? (row ? row.chords.join(', ') : ''));
      this.actionInput.set_value(editor.action ?? row?.action ?? '');
      this.editor.mode ??= editor.op === 'delete' ? 'remove' : 'set';
    }
    if (!checking() && editor.op !== 'delete') this.chordInput.focus();
    cx.notify();
  }

  async openDraft(cx) {
    const draft = this.draft;
    this.draft = null;
    const source = draft.source === 'OMP' ? 'OMP' : 'Herdr';
    const op = ['add', 'edit', 'delete'].includes(draft.op) ? draft.op : 'add';
    const row = this.rows().find((item) => item.source === source && (item.raw ?? item.action) === draft.target
      && (!draft.section || item.scope === draft.section));
    if (op !== 'add' && !row) return;
    this.open(cx, { source, op, row, chord: draft.chord, action: draft.action, scope: draft.scope, mode: draft.mode });
    if (draft.preview) await this.preview(cx);
  }

  async preview(cx) {
    const editor = this.editor;
    editor.status = null;
    try {
      await this.plan(editor);
    } catch (error) {
      editor.plan = { errors: [`Could not prepare the change: ${error?.message ?? error}`] };
    }
    cx.notify();
  }

  async plan(editor) {
    if (editor.source === 'Herdr') {
      const text = await readTextFile(`${appHome()}/keys.json`);
      if (text === null) editor.plan = { errors: ['keys.json does not exist. Herdr uses its shipped keys until you change one in Settings.'] };
      else {
        editor.plan = planHerdr({
          text, layout: this.layout(), variants: this.registry?.variants ?? [], commands: this.catalog,
          modCommands: this.registry?.modCommands ?? [], mods: this.registry?.mods ?? [],
        }, {
          op: editor.op, scope: editor.scope, chord: this.chordInput.value(), action: this.actionInput.value(),
          row: editor.row && { section: editor.row.scope, key: editor.row.key, action: editor.row.raw },
        });
      }
    } else {
      const action = this.actionInput.value().trim();
      const typed = editor.mode === 'set' ? ompChords(this.chordInput.value()) : null;
      const chords = editor.mode === 'remove' ? null : editor.mode === 'disable' ? [] : typed;
      if (editor.mode === 'set' && !typed?.length) {
        editor.plan = { errors: ['Enter one or more chords, for example Alt+P or Alt+P, F5.'] };
      } else {
        const plan = planOmp(this.omp, { action, chords });
        if (!plan.errors.length) {
          const written = await helper('omp-write.mjs', [JSON.stringify({ profile: this.omp.profile, action, chords })]);
          if (written.error) plan.errors.push(written.error);
          else Object.assign(plan, { path: written.path, base: written.base, lines: lineChanges(written.before, written.after), profile: this.omp.profile });
        }
        editor.plan = plan;
      }
    }
  }

  save(cx) {
    const editor = this.editor;
    const plan = editor?.plan;
    if (!plan || plan.errors.length || editor.saving) return;
    editor.saving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (plan.source === 'Herdr') await this.saveHerdr(editor, plan);
        else await this.saveOmp(editor, plan);
      } catch (error) {
        editor.status = { ok: false, text: `Not saved: ${error?.message ?? error}` };
      }
      editor.saving = false;
      editor.plan = null;
      this.version++;
      cx.notify();
    });
  }

  async saveHerdr(editor, plan) {
    const path = `${appHome()}/keys.json`;
    const current = await readTextFile(path);
    if (current !== plan.base) throw new Error('keys.json changed on disk. Preview the change again.');
    const backup = `${path}.bak-${new Date().toISOString().replace(/[-:.Z]/g, '').replace('T', '-')}`;
    await writeTextFile(backup, current, null);
    await writeTextFile(path, plan.next, current);
    this.bindings = bindingsOf(plan.next);
    // The app reports a rejected keys.json in keys.error, shortly after it reads the file.
    await exec('sleep', ['0.7']);
    const rejected = await readTextFile(`${appHome()}/keys.error`);
    editor.status = rejected
      ? { ok: false, text: `Herdr rejected the file: ${rejected.trim()} Backup: ${backup}` }
      : { ok: true, text: `Saved. Herdr applies keys.json now. Backup: ${backup}` };
  }

  async saveOmp(editor, plan) {
    const written = await helper('omp-write.mjs', [JSON.stringify({ profile: plan.profile, action: plan.action, chords: plan.chords, base: plan.base, apply: true })]);
    if (written.error) throw new Error(written.error);
    this.omp = await helper('omp-read.mjs', [plan.profile]);
    editor.status = { ok: true, text: `Saved ${written.path}.${written.backup ? ` Backup: ${written.backup}.` : ''} Running OMP sessions keep their old keys. Restart them to use the change.` };
  }

  // ---- render ----

  renderRow(t, row, index, narrow) {
    const state = row.blockedBy ? `${row.status} by ${row.blockedBy}` : row.status;
    const scope = div().min_w(0).text_size(11).text_color(t.muted)
      .child(`${row.scope} · ${state}`).when(Boolean(row.path), (e) => e.tooltip(row.path));
    const details = v_flex().flex_1().min_w(0).gap(1)
      .child(div().font_medium().child(row.title))
      .when(row.action !== row.title, (e) => e.child(div().text_size(11).text_color(t.dim).child(row.action)))
      .when(Boolean(row.description), (e) => e.child(muted(t, row.description)));
    const caps = keyCaps(t, row.chords, row.status === 'No key binding' ? 'No key' : 'Unbound');
    const actions = h_flex().gap(4).flex_none().justify_end();
    if (row.source === 'OMP') {
      if (!this.omp?.frozen && this.omp) {
        actions.child(button(t, `edit-${index}`, 'Edit', (cx) => this.open(cx, { source: 'OMP', op: 'edit', row }), { small: true }));
        if (/^(Profile|Default-profile) remap$|^Disabled by (default-)?profile$/i.test(row.status)) {
          actions.child(button(t, `delete-${index}`, 'Delete', (cx) => this.open(cx, { source: 'OMP', op: 'delete', row }), { small: true }));
        }
      }
    } else if (row.unbound) {
      if (row.scope !== 'Custom command') actions.child(button(t, `bind-${index}`, 'Bind', (cx) => this.open(cx, { source: 'Herdr', op: 'add', row }), { small: true }));
    } else if (!row.locked) {
      actions.child(button(t, `edit-${index}`, 'Edit', (cx) => this.open(cx, { source: 'Herdr', op: 'edit', row }), { small: true }))
        .child(button(t, `delete-${index}`, 'Delete', (cx) => this.open(cx, { source: 'Herdr', op: 'delete', row }), { small: true }));
    }
    const line = (narrow ? v_flex() : h_flex()).id(`shortcut-${index}`).gap(narrow ? 3 : 10).p(7)
      .border_b(1).border_color(t.border).role('list_item');
    const badge = h_flex().w(52).flex_none().child(sourceBadge(t, row.source));
    if (narrow) {
      return line.child(h_flex().items_center().gap(7).child(badge).child(caps).child(div().flex_1()).child(actions))
        .child(details).child(scope);
    }
    return line.items_start().child(badge).child(caps.w(132).flex_none()).child(details)
      .child(scope.w(150).flex_none()).child(actions.w(96));
  }

  renderExtensions(t) {
    const query = this.search.value();
    const groups = this.extensions.map(({ file, path, entries }) => {
      const items = entries.map((entry) => ({ ...entry, source: 'OMP extension', title: entry.name, action: file, scope: entry.kind,
        chords: entry.chord ? [entry.chord] : [] }));
      return { file, path, items: searchShortcuts(items, query) };
    }).filter((group) => !query.trim() || group.items.length);
    const dynamic = (this.omp?.extensions ?? []).reduce((total, file) => total + file.dynamic, 0);
    return v_flex().gap(8)
      .children(groups.map(({ file, path, items }) => v_flex().gap(2)
        .child(h_flex().gap(8).items_center().child(div().font_semibold().child(file)).child(div().text_size(11).text_color(t.dim).child(path)))
        .when(items.length === 0, (e) => e.child(muted(t, 'Registers no key or command (event hooks only).')))
        .children(items.map((entry) => h_flex().items_start().gap(10).px(7).py(4).border_b(1).border_color(t.border)
          .child(entry.chord ? keyCaps(t, entry.chords, '').w(132).flex_none() : div().w(132).flex_none().font_semibold().child(entry.name))
          .child(div().flex_1().min_w(0).child(entry.description || 'No description in the source.'))
          .child(div().w(190).flex_none().text_size(11).text_color(t.muted).child(entry.status))))))
      .when(groups.length === 0, (e) => e.child(muted(t, 'No matching extension entry.').p(8)))
      .child(muted(t, `Read from the ${this.omp?.profile ?? 'selected'} profile's extension and hook files. Plugin and --extension files are not read.${dynamic ? ` ${dynamic} registrations use variables and are not listed.` : ''} Change an extension key in its source file.`));
  }

  field(t, label, element) {
    return h_flex().items_start().gap(10).child(div().w(74).flex_none().pt(5).text_color(t.muted).child(label))
      .child(v_flex().flex_1().min_w(0).gap(4).child(element));
  }

  input(t, state) {
    return Input.new(state).h(30).px(7).rounded(4).bg(t.background).border_1().border_color(t.input);
  }

  suggestions(t) {
    const editor = this.editor;
    const typed = this.actionInput.value().trim().toLowerCase();
    let names;
    if (editor.source === 'OMP') names = ompRows(this.omp).map((row) => row.action);
    else names = [...this.catalog.map((command) => command.name), ...(this.registry?.modCommands ?? []).map((entry) => entry.command), 'terminal'];
    if (names.includes(typed)) return null;
    const matches = names.filter((name) => name.toLowerCase().includes(typed)).slice(0, 6);
    return h_flex().flex_wrap().gap(4).children(matches.map((name) => button(t, `suggest-${name}`, name, (cx) => {
      this.actionInput.set_value(name);
      editor.plan = null;
      if (editor.source === 'OMP') this.chordInput.set_value(ompRows(this.omp).find((row) => row.action === name)?.chords.join(', ') ?? '');
      cx.notify();
    }, { small: true })));
  }

  choices(t, id, options, selected, choose) {
    return h_flex().flex_wrap().gap(4).children(options.map(([value, label]) => button(t, `${id}-${value}`, label, (cx) => {
      choose(value);
      this.editor.plan = null;
      this.editor.status = null;
      cx.notify();
    }, { active: value === selected, role: 'radio_button', small: true })));
  }

  renderEditor(t) {
    const editor = this.editor;
    const { op, source, row } = editor;
    const herdr = source === 'Herdr';
    const title = op === 'add' ? 'Add binding' : op === 'edit' ? 'Edit binding' : 'Delete binding';
    const form = v_flex().id('shortcuts-editor').flex_1().min_h(0).overflow_y_scrollbar().gap(8)
      .child(h_flex().items_center().gap(8).child(sourceBadge(t, source)).child(div().font_semibold().child(title))
        .when(Boolean(row && op !== 'add'), (e) => e.child(muted(t, `${row.title} (${row.scope})`))));
    if (op === 'add' && !row) {
      form.child(this.field(t, 'Program', this.choices(t, 'source', [['Herdr', 'Herdr app'], ['OMP', 'OMP program']], source, (value) => {
        this.editor = { source: value, op: 'add', plan: null, status: null, scope: 'layout', mode: 'set' };
        this.chordInput.set_value('');
        this.actionInput.set_value('');
      })));
    }
    if (herdr) {
      if (op !== 'delete') {
        const chord = parseChord(this.chordInput.value());
        form.child(this.field(t, 'Chord', v_flex().gap(3).child(this.input(t, this.chordInput))
          .when(Boolean(chord), (e) => e.child(muted(t, `Reads as ${formatChord(this.chordInput.value())}`)))));
        const typed = this.actionInput.value().trim();
        form.child(this.field(t, 'Action', v_flex().gap(3).child(this.input(t, this.actionInput))
          .when(Boolean(typed), (e) => {
            const about = describe(unescapeSend(typed), this.commandMap);
            return e.child(muted(t, `${about.title}: ${about.description}`));
          })
          .child(this.suggestions(t) ?? div())));
      }
      const layout = this.layout();
      const variants = this.registry?.variants ?? [];
      const orca = ['orca', `All Orca layouts (${variants.length})`];
      let scopes;
      if (op === 'add') {
        scopes = [['layout', layout ? `This layout (${layout})` : 'This layout'], orca, ['global', 'All layouts (global)'], ['terminal', 'Terminal focus'],
          ...this.contexts.filter((value) => value.startsWith('mod:')).map((value) => [value, focusLabel(value)])];
      } else {
        scopes = [['section', `Only ${row.scope}`], ...(variants.includes(row.scope.slice(7)) ? [orca] : [])];
      }
      form.child(this.field(t, 'Scope', this.choices(t, 'scope', scopes, editor.scope, (value) => { this.editor.scope = value; })));
    } else {
      if (op === 'add') {
        form.child(this.field(t, 'Action', v_flex().gap(3).child(this.input(t, this.actionInput)).child(this.suggestions(t) ?? div())));
      }
      if (op !== 'delete') {
        form.child(this.field(t, 'Change', this.choices(t, 'mode', [['set', 'Set chords'], ['disable', 'Disable action'], ['remove', 'Remove remap']], editor.mode,
          (value) => { this.editor.mode = value; })));
        if (editor.mode === 'set') form.child(this.field(t, 'Chords', this.input(t, this.chordInput)));
      }
      form.child(this.field(t, 'Profile', h_flex().flex_wrap().gap(4).children((this.omp?.profiles ?? []).map((profile) =>
        button(t, `edit-profile-${profile}`, profile, (cx) => {
          this.editor.plan = null;
          this.editor.status = null;
          this.load(cx, profile);
          cx.notify();
        }, { active: profile === this.omp.profile, role: 'radio_button', small: true })))));
      if (this.omp?.frozen) form.child(muted(t, `The ${this.omp.profile} profile is frozen. The panel does not write it.`));
    }
    form.child(h_flex().gap(6)
      .child(button(t, 'editor-preview', 'Preview change', (cx) => { cx.spawn(async (cx) => this.preview(cx)); }))
      .when(Boolean(editor.plan && !editor.plan.errors.length), (e) => e.child(button(t, 'editor-save',
        editor.saving ? 'Saving…' : 'Save', (cx) => this.save(cx), { active: true })))
      .child(button(t, 'editor-back', editor.status?.ok ? 'Done' : 'Cancel', (cx) => { this.editor = null; cx.notify(); })));
    if (editor.status) form.child(div().text_color(editor.status.ok ? t.done : t.blocked).child(editor.status.text));
    if (editor.plan) form.child(this.renderPlan(t, editor.plan));
    return form;
  }

  renderPlan(t, plan) {
    const value = (action) => action === undefined ? '(none)' : describe(typeof action === 'string' ? action : JSON.stringify(action), this.commandMap).action;
    const section = (label, lines, color) => lines?.length
      ? v_flex().gap(1).child(div().font_medium().text_color(color ?? t.foreground).child(label))
        .children(lines.map((line) => div().text_size(12).child(line)))
      : div();
    const changes = plan.source === 'Herdr'
      ? groupChanges(plan.changes ?? []).map((change) => `${formatChord(change.key)}: ${value(change.before)} → ${value(change.after)}  in ${change.sections.join(', ')}`)
      : plan.path ? [plan.path, `${plan.action}: ${plan.before} → ${plan.after}`, ...plan.lines] : [];
    return v_flex().gap(6).p(8).rounded(6).border_1().border_color(t.border).bg(t.background)
      .child(section('Cannot save', plan.errors, t.blocked))
      .when(!plan.errors.length, (e) => e
        .child(section(plan.source === 'Herdr' ? 'keys.json changes' : 'File change', changes))
        .child(section('Kept as they are', (plan.kept ?? []).map((item) => `${item.section} ${item.reason}.`)))
        .child(section('Conflicts', plan.conflicts.length ? plan.conflicts : ['None found.']))
        .child(section('After removal', plan.fallback))
        .child(section('Warnings', plan.warnings, t.blocked)));
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const layout = this.layout();
    const narrow = this.width < 640;
    const editing = Boolean(this.editor);
    const root = v_flex().id('moby-shortcuts').size_full().min_h(0).p(12).gap(7).bg(t.popover).text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => {
        if (size.width !== this.width) { this.width = size.width; cx.notify(); }
      })
      .child(h_flex().items_center().justify_between().gap(7)
        .child(h_flex().items_center().gap(8)
          .child(div().text_size(18).font_semibold().child('Shortcuts'))
          .child(button(t, 'tab-keys', 'All shortcuts', (cx) => { this.section = 'keys'; this.editor = null; this.menu = null; cx.notify(); },
            { active: this.section === 'keys', role: 'tab' }))
          .child(button(t, 'tab-extensions', 'OMP extensions', (cx) => { this.section = 'extensions'; this.editor = null; this.menu = null; cx.notify(); },
            { active: this.section === 'extensions', role: 'tab' })))
        .child(h_flex().gap(6)
          .when(this.section === 'keys' && !editing, (e) => e.child(button(t, 'shortcuts-add', 'Add binding', (cx) => this.open(cx, { source: 'Herdr', op: 'add' }))))
          .child(button(t, 'shortcuts-close', 'Close', () => { const id = props()?.overlay; if (id) closeOverlay(id); }))));
    if (editing) return root.child(this.renderEditor(t));

    const selection = (menu, cx) => { this.menu = this.menu === menu ? null : menu; cx.notify(); };
    root.child(h_flex().items_center().gap(8)
      .child(muted(t, this.loading ? 'Reading local files…' : `Layout: ${layout ?? 'not reported'}`).flex_1())
      .when(this.section === 'keys', (e) => e.child(button(t, 'shortcuts-focus', `Focus: ${focusLabel(this.focus)}`, (cx) => selection('focus', cx), { active: this.menu === 'focus' })))
      .when(Boolean(this.omp), (e) => e.child(button(t, 'shortcuts-profile', `OMP profile: ${this.omp.profile}${this.omp.frozen ? ' (frozen)' : ''}`,
        (cx) => selection('profile', cx), { active: this.menu === 'profile' })))
      .when(Boolean(this.errors.omp || this.errors.registry), (e) => e.child(button(t, 'shortcuts-retry', 'Retry', (cx) => { this.registry = null; this.load(cx); cx.notify(); }))));
    if (this.menu) {
      root.child(v_flex().id('shortcuts-contexts').max_h(114).gap(3).p(3).overflow_y_scrollbar()
        .children(this.menu === 'focus' ? this.contexts.map((value) => button(t, `shortcuts-focus-${value}`, focusLabel(value), (cx) => {
          this.focus = value; this.menu = null; cx.notify();
        }, { active: value === this.focus })) : this.omp.profiles.map((profile) => button(t, `shortcuts-profile-${profile}`, profile,
          (cx) => { this.load(cx, profile); cx.notify(); }, { active: profile === this.omp.profile }))));
    }
    root.child(this.input(t, this.search));
    for (const message of [this.errors.registry, this.errors.omp, ...(this.omp?.warnings ?? []), ...(this.registry?.warnings ?? [])]) {
      if (message) root.child(muted(t, message));
    }
    if (this.section === 'extensions') {
      return root.child(v_flex().id('shortcuts-extensions').flex_1().min_h(0).overflow_y_scrollbar().child(this.renderExtensions(t)));
    }
    const results = this.results();
    const rest = results.length - this.limit;
    return root
      .child(muted(t, `${results.length} of ${rows.length}. Herdr status is for the selected focus. OMP rows are the ${referenceVersion} reference plus local remaps, not a running session.`))
      .child(v_flex().id('shortcuts-results').flex_1().min_h(0).overflow_y_scrollbar().role('list')
        .children(results.slice(0, this.limit).map((row, index) => this.renderRow(t, row, index, narrow)))
        .when(rest > 0, (e) => e.child(h_flex().p(8).child(button(t, 'shortcuts-more', `Show ${Math.min(rest, pageSize)} more (${rest} left)`,
          (cx) => { this.limit += pageSize; cx.notify(); }))))
        .when(results.length === 0, (e) => e.child(muted(t, 'No matching shortcuts.').p(8))));
  }
}

/** The lines a change removes and adds, for the preview. */
function lineChanges(before, after) {
  const old = (before ?? '').split('\n').filter(Boolean);
  const next = after.split('\n').filter(Boolean);
  return [...old.filter((line) => !next.includes(line)).map((line) => `- ${line}`), ...next.filter((line) => !old.includes(line)).map((line) => `+ ${line}`)];
}
