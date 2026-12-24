import { View, div, svg } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { run, theme } from 'herdr';

const links = [
  ['automations', 'Automations', 'automations'],
  ['moby-issues', 'Issues', 'issues'],
  ['forge-window', 'Forge', 'forge'],
  ['moby-shortcuts', 'Shortcuts', 'shortcuts'],
  ['better-config', 'Mod settings', 'settings'],
];

export default class SidebarNav extends View {
  init() { this.width = Infinity; }

  render() {
    const t = theme();
    const compact = this.width < 160;
    return v_flex().id('sidebar-nav').size_full().overflow_y_scroll().px(8).pt(2).gap(1).bg(t.chrome).text_size(13)
      .on_size_change((size, cx) => {
        if (size.width !== this.width) { this.width = size.width; cx.notify(); }
      })
      .children(links.map(([mod, label, icon]) => h_flex().id(`nav-${mod}`).h(19).flex_none()
        .items_center().gap(10).px(8).rounded(6).text_color(t.muted).cursor_pointer()
        .when(compact, (e) => e.justify_center().px(0))
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .role('button').accessibility_label(label).tooltip(label)
        .on_click(() => run('mod.open', { name: mod }))
        .child(svg(`mods/sidebar-nav/${icon}.svg`).size(16).flex_none())
        .when(!compact, (e) => e.child(div().flex_1().min_w(0).truncate().child(label)))));
  }
}
