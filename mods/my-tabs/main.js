import { View, div, svg, image } from "gpui-kit";
import { h_flex, Input, InputState } from "gpui-base";
import { runCommand } from "./run-command.js";
import { spaces, panes, run, openOverlay, closeOverlay, props, theme, window, shared, setShared, layout, settings, exec, focused, nextCommand, terminals, home } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// omp puts its own prompt glyph and a spinner in front of the session title: "π > 📋 STAND: …".
const SESSION_PREFIX = /^[\s\u03c0\u2300-\u23ff\u2800-\u28ff]*[>›»]?\s*/u;
const sessionTitle = (text) => {
  const raw = (text ?? "").trim();
  return raw.replace(SESSION_PREFIX, "").trim() || raw;
};

// A name the person did not write still gets a face, so a row is found by shape and not by word.
// A name that already opens with an emoji keeps it.
const HAS_EMOJI = /^[\p{Extended_Pictographic}]/u;
const FACES = [
  [/(template|whatsapp|message|msg)/i, "💬"],
  [/(release|deploy|rollout|production|prod)/i, "🚀"],
  [/(monitor|alert|datadog|radar|watch)/i, "🛰️"],
  [/(diagnos|fix|debug|bug|error|fail|retention)/i, "🩺"],
  [/(terraform|infra|schema|migration)/i, "🧱"],
  [/(key|auth|token|secret|credential|sign)/i, "🔑"],
  [/(test|spec|canary|verify|qa)/i, "🧪"],
  [/(plan|spike|doc|write|draft)/i, "📄"],
  [/(review|thread|mr|pr)\b/i, "🧵"],
  [/(search|find|explore|research|index|atlas)/i, "🔎"],
  [/(standup|summary|recap|report|tldr)/i, "📋"],
  [/(herdr|omp|speech|voice|config|setup|bind)/i, "🛠️"],
  [/(contact|number|line|phone|bsuid|twilio)/i, "📞"],
  [/(trip|travel|flight|move|transfer)/i, "✈️"],
  [/(agent|session|tab|orchestr|spawn)/i, "🧩"],
  [/(monitor|screen|display|flicker)/i, "🖥️"],
];
const face = (name) => {
  if (!name || HAS_EMOJI.test(name.trim())) return "";
  return (FACES.find(([re]) => re.test(name)) ?? [null, "🗂️"])[1];
};
const faced = (name) => {
  const f = face(name);
  return f ? `${f} ${name}` : name;
};

// One visual direction per layout, set on this mod's node as `props: { style: "B" }`.
const STYLE_ORDER = ["A", "B1", "B2", "B3", "C"];
// The layout theme owns colour; the tab mod only shapes the strip.
const tintTheme = () => theme();
const tabStyle = () => {
  const s = props()?.style ?? shared("ui.style") ?? "A";
  return STYLE_ORDER.includes(s) ? s : "A";
};

// Whether a space is a linked git worktree (as the menu mod tells), from its first terminal's folder.
async function isWorktree(s) {
  const tabs = new Set(s.tabs.map((c) => c.id));
  const cwd = panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on: s.machine });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on: s.machine });
  return top.code === 0 && common.code === 0 && common.stdout.trim() !== `${top.stdout.trim()}/.git`;
}

// The tabs closed in this window, newest last: enough to bring one back, nothing else.
const closedTabs = () => shared("zz.closed-tabs") ?? [];
function rememberClosed(id) {
  const s = spaces().find((x) => x.tabs.some((c) => c.id === id));
  const c = s?.tabs.find((x) => x.id === id);
  if (!s || !c) return;
  const row = panes().find((p) => p.tab === id);
  const term = terminals().find((k) => k.address === row?.terminal);
  const session = term?.labels?.["herdr.session"] ?? "";
  // The program it ran comes first: resuming a session with no saved turn is a hard error.
  const argv = Array.isArray(term?.argv) ? term.argv : null;
  const rest = closedTabs().filter((x) => !(x.space === s.id && x.name === c.name && x.session === session));
  setShared("zz.closed-tabs", [...rest, { space: s.id, name: c.name, folder: row?.cwd || s.folder, session, argv }].slice(-12));
}

// A new tab starts in the shown space's base folder, else this machine's home.
function newTab() {
  const s = spaces().find((x) => x.active);
  const folder = s?.folder || (s?.machine ? undefined : home());
  run("tab.new", { ...(s?.id ? { space: s.id } : {}), ...(folder ? { folder } : {}) });
}

// A new space starts in its machine's home, never in the focused terminal's folder.
function newSpace() {
  const m = spaces().find((x) => x.active)?.machine ?? null;
  run("space.new", m ? { machine: m } : { machine: "", folder: home() });
}

// Back to the last closed tab of this space, as the program it was.
function reopenLast() {
  const s = spaces().find((x) => x.active);
  const list = closedTabs().filter((x) => x.space === s?.id);
  const last = list[list.length - 1];
  if (!last) return;
  setShared("zz.closed-tabs", closedTabs().filter((x) => x !== last));
  const argv = last.argv?.length ? last.argv : last.session ? ["omp", "--resume", last.session] : undefined;
  run("tab.new", { name: last.name, space: last.space, folder: last.folder, ...(argv ? { argv } : {}) });
}

// Back and forward: a pointer into the list keeps both directions, not just the last hop.
const nav = () => shared("zz.focus-nav") ?? { list: [], at: -1 };
function rememberFocus(id) {
  if (!id) return;
  const s = nav();
  if (s.list?.[s.at] === id) return;
  const list = [...(s.list ?? []).slice(0, s.at + 1).filter((x) => x !== id), id].slice(-40);
  setShared("zz.focus-nav", { list, at: list.length - 1 });
}
// A step with nothing at the end of it is shown disabled rather than doing nothing.
function canStep(dir) {
  const s = nav();
  const at = (s.at ?? -1) + dir;
  return at >= 0 && at < (s.list?.length ?? 0);
}
function stepFocus(dir) {
  const s = nav();
  const at = (s.at ?? -1) + dir;
  if (at < 0 || at >= (s.list?.length ?? 0)) return;
  setShared("zz.focus-nav", { list: s.list, at });
  run("tab.select", { id: s.list[at] });
}

// What a rename starts from: the name on screen. A tab someone named keeps that name,
// not the automatic title it was created with.
function seedFor(id) {
  const s = spaces().find((x) => x.tabs?.some((c) => c.id === id));
  const c = s?.tabs.find((x) => x.id === id);
  if (!c) return "";
  const lead = panes().find((x) => x.tab === id && x.program?.agent) ?? panes().find((x) => x.tab === id);
  return c.named ? c.name : sessionTitle(lead?.title) || c.name || "";
}

// Closing the last tab of a worktree space removes the worktree instead (the dialog checks first).
// ask: keys (cmd-w) confirm first; the last tab already asks through tab.close or the worktree dialog.
function closeTab(id, cx, ask = false) {
  const tab = id || focused()?.tab, s = spaces().find((x) => x.tabs.some((c) => c.id === tab));
  if (s && s.tabs.length > 1 && ask) {
    const name = s.tabs.find((c) => c.id === tab)?.name;
    return openOverlay({ mod: "confirm", kind: "dialog", width: 400, height: 170, props: {
      title: `Close tab “${name}”?`,
      detail: "Its terminals end, including any agents running in it.",
      command: { name: "tab.close", args: { id: tab } },
    } });
  }
  rememberClosed(tab);
  if (!s || s.tabs.length > 1) return run("tab.close", { id: tab });
  cx.spawn(async () => {
    const linked = await isWorktree(s).catch(() => false);
    if (linked) openOverlay({ mod: "my-worktree", kind: "dialog", width: 460, height: 350, props: { space: s.id, action: "remove" } });
    else run("tab.close", { id: tab });
  });
}

// The last pane of a tab closes the tab, so it goes through closeTab's worktree check.
function closePane(id, cx, ask = false) {
  const pane = id || focused()?.pane, p = panes().find((x) => x.pane === pane);
  if (!p || panes().filter((x) => x.tab === p.tab).length > 1) return run("pane.close", pane ? { pane } : {});
  closeTab(p.tab, cx, ask);
}

// Collapsing hides the whole sidebar; this button lives in the tab bar so it stays visible.
// Herdr's brand button shrinks it to a rail instead (on macOS it then hides itself), so a
// rail is turned into a hide at the width it had (the brand button saves it in sidebar.width).
function railToHidden(sidebar) {
  if (!sidebar || sidebar.hidden || (sidebar.size?.px ?? Infinity) >= 160) return;
  const width = shared("sidebar.width");
  run("layout.resize", { id: "sidebar", px: width >= 160 ? width : 268 });
  run("layout.hide", { id: "sidebar" });
}

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    // Seven quiet days put a tab away; they do not delete it. It comes back from the space
    // menu or when its agent needs the person.
    const putAwayOld = () => {
      const cutoff = Date.now() - 7 * 86400000;
      for (const s of spaces()) {
        for (const c of s.tabs) {
          if (c.active || c.settled || c.working_since || c.status === "blocked") continue;
          if (c.changed_at && c.changed_at < cutoff) run("tab.settle", { id: c.id });
        }
      }
    };
    cx.timer.every(3600000, putAwayOld);
    this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    // A rename input is made here, not in render: InputState.new needs a live host call,
    // which render cannot make. That is what used to throw on every rename.
    const p0 = props();
    if (p0?.rename) {
      const lead = panes().find((x) => x.tab === p0.rename && x.program?.agent) ?? panes().find((x) => x.tab === p0.rename);
      // A tab someone already renamed keeps that name: the seed is what the strip shows.
      const seed = p0.seed ?? (p0.rename ? seedFor(p0.rename) : sessionTitle(lead?.title));
      this.input = InputState.new({ value: seed });
      if (seed) this.input.set_selected_range({ start: 0, end: seed.length });
      this.input.on("change", (_e, cx) => cx.notify());
      this.input.on("submit", () => {
        run("tab.rename", { id: p0.rename, name: this.input.value() });
        closeOverlay(p0.overlay);
      });
      this.input.focus();
    }
    // "close-tab[:id]" / "close-pane[:id]" from cmd-w, cmd-shift-w (layout:orca-* keys) and my-menu's tab Close.
    // Only the keys send no id, so only they ask first; menu and button clicks close at once.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c.startsWith("run-")) void runCommand(c.slice("run-".length));
        else if (c === "new-tab") newTab();
        else if (c === "new-space") newSpace();
        else if (c === "close-tab" || c.startsWith("close-tab:")) closeTab(c.slice("close-tab:".length), cx, c === "close-tab");
        else if (c === "close-pane" || c.startsWith("close-pane:")) closePane(c.slice("close-pane:".length), cx, c === "close-pane");
        else if (c.startsWith("rename-tab:")) {
          const id = c.slice("rename-tab:".length);
          openOverlay({ mod: "my-tabs", kind: "popup", width: 340, height: 64, props: { rename: id, seed: seedFor(id) } });
        }
      }
    });
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme() && tintTheme();
    const p = props();
    if (p?.rename) {
      return div().px(10).py(9).child(
        Input.new(this.input).h(30).px(8).rounded(6).bg(t.background).text_color(t.foreground).text_size(12.8),
      );
    }
    const space = spaces().find(p => p.active);
    // A settled tab is put away but still running: hidden here until it is shown again,
    // and always visible while active so settling the current tab cannot trap the person.
    const shown = (space?.tabs ?? []).filter(tab => !tab.settled || tab.active);
    rememberFocus(space?.tabs?.find((x) => x.active)?.id);
    const stop = (_e, cx) => cx.stop_propagation();
    // A disabled step is dimmed and does nothing, as in an editor: no forward arrow that
    // silently fails when there is nothing ahead.
    const button = (id, label, action, enabled = true) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(enabled ? t.dim : t.chrome)
      .when(enabled, el => el.hover(s => s.bg(t.hover).text_color(t.foreground)))
      .on_mouse_down("left", stop)
      .on_click(() => { if (enabled) action(); })
      .child(label);
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const live = sessionTitle(lead?.title);
      // An unnamed tab is called "1" or after its program: the session's own title says more.
      const telling = !c.named && Boolean(program?.agent) && Boolean(live) && !/@|^[~\/]/.test(live);
      const name = faced(telling ? live : c.named ? c.name : program?.name ?? "Terminal");
      const unread = (shared("bs.unread") ?? []).includes(lead?.terminal);
      const st = tabStyle();
      const fam = st[0];
      const h = fam === "A" ? 27 : fam === "B" ? 28 : 26;
      const r = fam === "A" ? 0 : fam === "B" ? 14 : 4;
      return h_flex().id(`tab-${c.id}`).h(h).px(st === "A" ? 8 : 10).gap(7).rounded(r).items_center().flex_none().text_size(12.8)
        .cursor_grab()
        .when(this.pressed !== null, (el) => el.cursor_grabbing())
        .border(1)
        .border_color(fam === "B" && c.active ? t.accent : c.active ? t.border : t.chrome)
        // A: a flat tab with the accent under it. C: the space's own hue behind it.
        .bg(st === "C" ? (c.active ? t.selected : t.chrome) : c.active ? t.raised : t.chrome)
        .text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          this.pressed = i;
          // Opening a session reads it: the dot goes away with the visit.
          const list = shared("bs.unread") ?? [];
          if (lead?.terminal && list.includes(lead.terminal)) setShared("bs.unread", list.filter((x) => x !== lead.terminal));
          if (e.click_count === 2) openOverlay({ mod: "my-tabs", kind: "popup", width: 340, height: 64, props: { rename: c.id, seed: seedFor(c.id) } });
        })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        // No fixed width or height: the popup fits its rows and the app's default width.
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "my-menu", kind: "popup", props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        // One mark per tab: unread takes the status slot only where nothing louder is running.
        .when(unread && c.status !== "working" && c.status !== "blocked", el => el.child(div().size(7).rounded(4).flex_none().bg(t.blocked)))
        .when(!unread && c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(!unread && (c.status === "blocked" || c.status === "done"), el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        // The close control is an action, so it wears the pointer, not the tab's grab cursor.
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).cursor_pointer()
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); closeTab(c.id, cx); })
          .child(svg("mods/pane/close.svg").size(12))))
        // A: the accent sits under the tab, as a 2 px border.
        .when(st === "A", el => el.border_b(2).border_color(c.active ? t.accent : t.chrome));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    railToHidden(sidebar);
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    // Only panels the side panel has: Issues and Automations are popups now (sidebar-nav).
    const enabled = (shared("workspace.panels") ?? ["files", "changes"]).filter(id => body?.children?.some(c => c.id === id));
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).child(label);
    };
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      // The strip scrolls, it does not page: a wheel over the tabs used to jump tabs, so a
      // person with more tabs than fit could not reach the hidden ones.
      .on_mouse_up("left", () => { this.pressed = null; })
      .when(Boolean(sidebar), el => el.child(button("sidebar-toggle", svg("mods/workspace-chrome/sidebar.svg").size(15), () => run("layout.toggle", { id: "sidebar" }))
        .tooltip(sidebar.hidden ? "Show sidebar" : "Hide sidebar")))
      // Three ways back: reopen the last closed tab, then the tab shown before this one, then forward.
      .child(h_flex().id("tab-step").flex_none().gap(1).items_center()
        .child(button("tab-reopen", "↩", () => reopenLast()))
        .child(button("tab-prev", "‹", () => stepFocus(-1), canStep(-1)))
        .child(button("tab-next", "›", () => stepFocus(1), canStep(1))))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "my-new-menu", kind: "popup", width: 250, height: 543 })))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .child(h_flex().id("excalidraw").h(26).px(8).gap(5).flex_none().items_center().rounded(6).text_size(12).text_color(t.muted)
        .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Open a drawing (⌘⇧E)").on_mouse_down("left", stop)
        .on_click(() => run("mod.open", { name: "excalidraw" }))
        .child(svg("mods/excalidraw/icons/freedraw.svg").size(14)).child("Excalidraw"))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/my-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/my-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/my-tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
