import { View, div } from 'gpui-kit';
import { h_flex, v_flex, Input, InputState } from 'gpui-base';
import { appHome, checking, closeOverlay, commands, exec, focused, keys, panes, props, shared, theme } from 'herdr';
import { focusContexts, herdrRows, searchShortcuts } from './model.js';
import { ompRows } from './omp.js';
import { referenceVersion } from './omp-reference.js';

const terminal = 'terminal';
const focusLabel = (value) => value === 'app' ? 'App' : value === terminal ? 'Terminal' : `Mod: ${value.slice(4)}`;

function button(t, id, title, fn, active = false) {
  return h_flex().id(id).h(28).px(8).items_center().flex_none().rounded(4)
    .cursor_pointer().border_1().border_color(active ? t.accent : t.border)
    .bg(active ? t.hover : t.raised).text_color(t.foreground)
    .hover((s) => s.bg(t.hover)).role('button').accessibility_label(title)
    .on_click((_event, cx) => fn(cx)).child(title);
}

export default class Shortcuts extends View {
  init(_props, cx) {
    this.search = InputState.new({ placeholder: 'Filter by key, action, description, or scope' });
    this.search.on('change', (_event, cx) => cx?.notify());
    this.program = 'herdr';
    this.bindings = keys();
    this.catalog = commands();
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
    this.omp = null;
    this.ompList = ompRows(null);
    this.width = 780;
    if (!checking()) this.search.focus();
  }

  loadOmp(cx, profile) {
    this.ompLoading = true;
    this.ompError = null;
    this.menu = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const script = `${appHome()}/mods/moby-shortcuts/omp-read.mjs`;
        const args = ['--no-env-file', script];
        if (profile) args.push(profile);
        const result = await exec('bun', args, { timeout: 3000 });
        if (result.code !== 0) throw new Error('OMP config reader failed');
        this.omp = JSON.parse(result.stdout);
        this.ompList = ompRows(this.omp);
      } catch {
        this.omp = null;
        this.ompList = ompRows(null);
        this.ompError = 'Could not read local OMP remaps. Check that Bun is available to Herdr, then retry.';
      }
      this.ompLoading = false;
      cx.notify();
    });
  }

  list(layout) {
    if (this.program === 'omp') return this.ompList;
    if (this.rowFocus !== this.focus || this.rowLayout !== layout || !this.herdrList) {
      this.herdrList = herdrRows(this.bindings, this.catalog, layout, this.focus);
      this.rowFocus = this.focus;
      this.rowLayout = layout;
    }
    return this.herdrList;
  }

  renderRow(t, row, index, narrow) {
    const label = row.blockedBy ? `${row.status} by ${row.blockedBy}` : row.status;
    const scope = div().min_w(0).text_size(11).text_color(t.muted)
      .child(`${row.scope} / ${label}`).when(Boolean(row.source), (e) => e.tooltip(row.source));
    const details = v_flex().flex_1().min_w(0).gap(2)
      .child(div().font_medium().child(row.action))
      .child(div().text_size(12).text_color(t.muted).child(row.description));
    const chord = div().font_semibold().child(row.key);
    const line = (narrow ? v_flex() : h_flex()).id(`shortcut-${index}`).gap(narrow ? 3 : 12).p(7)
      .border_b(1).border_color(t.border);
    if (narrow) return line.child(h_flex().items_center().justify_between().gap(7).child(chord).child(scope)).child(details);
    return line.items_start().child(chord.w(142).flex_none()).child(details).child(scope.w(155).flex_none());
  }

  render() {
    const t = theme();
    const isOmp = this.program === 'omp';
    const selected = shared('layout');
    const layout = typeof selected === 'string' && selected ? selected : null;
    const narrow = this.width < 580;
    const rows = searchShortcuts(this.list(layout), this.search.value());
    const note = isOmp
      ? `OMP ${referenceVersion} reference on this computer. Not the live terminal profile. Run /hotkeys in OMP to check that session. Dynamic extension keys are not listed.`
      : 'Effective shows the configured winner for the selected focus. Keys handled inside mods, by the system, or by a program can differ.';
    const selection = (menu, cx) => { this.menu = this.menu === menu ? null : menu; cx.notify(); };
    const mute = (text) => div().text_size(12).text_color(t.muted).child(text);
    return v_flex().id('moby-shortcuts').size_full().min_h(0).p(12).gap(7).bg(t.popover).text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => {
        if (size.width !== this.width) { this.width = size.width; cx.notify(); }
      })
      .child(h_flex().items_center().justify_between().gap(7)
        .child(div().text_size(18).font_semibold().child('Shortcuts'))
        .child(button(t, 'shortcuts-close', 'Close', () => { const id = props()?.overlay; if (id) closeOverlay(id); })))
      .child(h_flex().items_center().gap(6)
        .child(button(t, 'shortcuts-herdr', 'Herdr app', (cx) => { this.program = 'herdr'; this.menu = null; cx.notify(); }, !isOmp))
        .child(button(t, 'shortcuts-omp', 'OMP program', (cx) => {
          this.program = 'omp'; this.menu = null;
          if (!this.omp && !this.ompLoading && !this.ompError) this.loadOmp(cx);
          else cx.notify();
        }, isOmp)))
      .child(h_flex().items_center().gap(8)
        .when(!isOmp, (e) => e.child(mute(`Layout: ${layout ?? 'not reported'}`).flex_1())
          .child(button(t, 'shortcuts-focus', `Focus: ${focusLabel(this.focus)}`, (cx) => selection('focus', cx), this.menu === 'focus')))
        .when(isOmp, (e) => e.child(mute(this.ompLoading ? 'Reading local OMP remaps…' : 'Local OMP profile reference').flex_1())
          .when(Boolean(this.omp && !this.ompLoading), (e) => e.child(button(t, 'shortcuts-profile', `Profile: ${this.omp.profile}`,
            (cx) => selection('profile', cx), this.menu === 'profile')))
          .when(Boolean(this.ompError), (e) => e.child(button(t, 'shortcuts-retry', 'Retry', (cx) => this.loadOmp(cx))))))
      .when(Boolean(this.menu), (e) => e.child(v_flex().id('shortcuts-contexts').max_h(114).gap(3).p(3).overflow_y_scrollbar()
        .children(this.menu === 'focus' ? this.contexts.map((value) => button(t, `shortcuts-focus-${value}`, focusLabel(value), (cx) => {
          this.focus = value; this.menu = null; cx.notify();
        }, value === this.focus)) : this.omp.profiles.map((profile) => button(t, `shortcuts-profile-${profile}`, profile,
          (cx) => this.loadOmp(cx, profile), profile === this.omp.profile)))))
      .child(Input.new(this.search).h(30).px(7).rounded(4).bg(t.background).border_1().border_color(t.input))
      .child(mute(note))
      .when(Boolean(isOmp && this.ompError), (e) => e.child(mute(this.ompError)))
      .when(Boolean(isOmp && this.omp?.warnings.length), (e) => e.child(mute(this.omp.warnings.join(' '))))
      .child(div().h(24).flex_none().px(7).border_b(1).border_color(t.border).font_medium()
        .child(narrow ? 'Key / Action / Scope' : h_flex().gap(12).child(div().w(142).flex_none().child('Key'))
          .child(div().flex_1().child('Action and description')).child(div().w(155).flex_none().child('Scope / Status'))))
      .child(v_flex().id('shortcuts-results').flex_1().min_h(0).overflow_y_scrollbar()
        .children(rows.map((row, index) => this.renderRow(t, row, index, narrow)))
        .when(rows.length === 0, (e) => e.child(mute('No matching shortcuts.').p(8))));
  }
}
