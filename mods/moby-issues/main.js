import { View, div } from 'gpui-kit';
import { h_flex, v_flex, Input, InputState } from 'gpui-base';
import {
  appHome, checking, closeOverlay, exec, focused, openOverlay, panes, props, readTextFile, run, spaces, terminals, theme,
} from 'herdr';
import { createIssueDialog } from './dialog.js';
import { detectProject, focusedFolder, manualProject } from './project.js';

const titles = { github: 'GitHub', gitlab: 'GitLab' };
const chooser = 'moby-issues';
const browser = 'forge-issues';
const legacy = 'issues';
const issuesDialog = createIssueDialog({ openOverlay, closeOverlay });
const close = () => { if (props()?.overlay) closeOverlay(props().overlay); };

function button(t, id, label, action, primary = false) {
  return h_flex().id(id).h(30).px(10).gap(5).flex_none().items_center().rounded(6).cursor_pointer()
    .border_1().border_color(primary ? t.solid : t.border).bg(primary ? t.solid : t.raised)
    .text_color(primary ? t.solid_foreground : t.foreground).hover((s) => s.opacity(0.85))
    .role('button').accessibility_label(label).on_click((_event, cx) => action(cx)).child(label);
}

async function configuredForges() {
  try { return JSON.parse(await readTextFile(`${appHome()}/forge.json`))?.forges; }
  catch { return undefined; }
}

export default class IssuesChooser extends View {
  init(_props, cx) {
    this.provider = 'github';
    this.input = InputState.new({ placeholder: 'Project URL or group/project' });
    this.input.on('change', (_event, cx) => { this.error = null; cx.notify(); });
    this.input.on('submit', (_event, cx) => { if (cx) this.browseManual(cx); });
    if (checking()) return;
    const focus = focused();
    this.where = focusedFolder(focus, spaces(), panes(), focus?.shown ? terminals() : []);
    this.detecting = Boolean(this.where?.cwd);
    cx.spawn(async (cx) => {
      this.forges = await configuredForges();
      try { this.project = await detectProject(this.where, exec, this.forges); }
      catch { this.detectionFailed = true; }
      this.detecting = false;
      cx.notify();
    });
  }

  browseManual(cx) {
    const project = manualProject(this.input.value(), this.provider, this.where?.on ?? null, this.forges);
    if (project) this.open(browser, project, cx);
    else {
      this.error = `Use a valid ${titles[this.provider]} path or a URL on a trusted host. Start each path segment with a letter, number, or underscore.`;
      cx.notify();
    }
  }

  open(mod, project, cx) {
    if (this.opening) return;
    this.opening = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let installed = false;
      try { installed = (await readTextFile(`${appHome()}/mods/${mod}/mod.json`)) != null; }
      catch { /* No readable manifest. */ }
      if (!installed) {
        this.error = mod === legacy
          ? 'GitHub PRs & Projects needs the separately installed Issues mod (issues).'
          : 'The Forge Issues mod is not installed. Run the herdr-moby installer.';
        this.opening = false;
        cx.notify();
        return;
      }
      close();
      if (mod === legacy) {
        issuesDialog.close();
        run('mod.open', { name: legacy });
      } else issuesDialog.open(project);
    });
  }

  render() {
    const t = theme();
    const label = (value) => div().font_medium().text_color(t.foreground).child(value);
    const muted = (value) => div().text_color(t.muted).child(value);
    const action = (id, text, fn, primary) => button(t, `${chooser}-${id}`, text, fn, primary);
    const project = this.project;
    const location = project ? `${titles[project.provider]} · ${project.host}/${project.repo}`
      : this.detecting ? 'Checking Git origin…'
      : this.detectionFailed ? 'Could not read Git origin. Enter a project below.'
      : !this.where ? 'No terminal in the current tab.'
      : !this.where.cwd ? 'The shown terminal folder is not available.'
      : 'Git origin does not point to a supported project.';
    return v_flex().id(chooser).size_full().p(16).gap(9).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().items_center().justify_between()
        .child(div().text_size(17).font_semibold().child('Issues'))
        .child(action('close', 'Close', close)))
      .child(h_flex().items_center().gap(10).p(9).rounded(6).bg(t.raised)
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(label('Terminal project'))
          .child(muted(location).truncate()))
        .when(Boolean(project), (e) => e.child(action('detected', 'Open issues', (cx) => this.open(browser, project, cx), true))))
      .child(label('Other project'))
      .child(h_flex().items_center().gap(6)
        .children(Object.entries(titles).map(([value, title]) => action(value, title, (cx) => {
          this.provider = value;
          this.error = null;
          cx.notify();
        }, value === this.provider)))
        .child(Input.new(this.input).flex_1().min_w(0).h(30).px(8).rounded(6)
          .border_1().border_color(t.input).bg(t.background).text_color(t.foreground).text_size(13))
        .child(action('manual', 'Open', (cx) => this.browseManual(cx))))
      .child(div().flex_1().min_h(0).text_color(this.error ? t.blocked : t.muted)
        .child(this.error ?? (this.where?.on ? `Use the provider login on ${this.where.on}.` : 'Use the provider login on this computer.')))
      .child(h_flex().items_center().justify_between().gap(8).pt(8).border_t(1).border_color(t.border)
        .child(muted('Existing GitHub tools').truncate())
        .child(action('legacy', 'Open GitHub PRs & Projects', (cx) => this.open(legacy, null, cx))));
  }
}
