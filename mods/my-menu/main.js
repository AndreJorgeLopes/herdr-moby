// Context menus (Herdr's items). Opened as a popup with
// props { tab: "pane" | "tab" | "space" | "global", target }.
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog instead.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { home, focused as focusedNow, run, props, closeOverlay, openOverlay, theme, keys, terminals, spaces, panes, exec, shared, setShared, notify } from "herdr";

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// This Mac: its home; another machine: space.new starts in that machine's home by itself.
const newSpaceArgs = () => {
  const m = spaces().find((x) => x.id === focusedNow()?.space)?.machine ?? null;
  return m ? { machine: m } : { machine: "", folder: home() };
};

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

// One shape for a session wherever it is right-clicked: the tab strip and a sidebar row
// offer the same base, and each place adds only what it alone can do. Pin lives with the
// rows, New tab with the strip, and both get the base in the same order.
function sessionBase(tg) {
  const tab = tg.tab ?? tg.id;
  const address = tg.address ?? panes().find((p) => p.tab === tab)?.terminal;
  return [
    ["Rename", "zz.rename", { tab }],
    ["Fork session", "zz.fork", { pane: tg.pane }],
    // A submenu: moving is a choice of space, not a list that crowds the menu.
    ["Move to space…", "zz.submenu", { title: "Move to space", items: spaces()
      .filter((s) => s.id !== tg.space)
      .map((s) => [s.name, "zz.move-space", { tab, space: tg.space, target: s.id }]) }],
    [(address && unread().includes(address) ? "Mark as read" : "Mark as unread"), "zz.toggle-unread", { address, tab }],
    ["Settle tab", "tab.settle", { id: tab }],
  ];
}

function items(p, git) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      return [
        ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
        ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
        ["Zoom", "pane.zoom", { pane: tg.pane }],
        ...(term
          ? [
              toProgram
                ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
                : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }],
            ]
          : []),
        ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
        ["Close pane", `my-tabs.close-pane:${tg.pane}`, {}],
      ];
    }
    case "tab":
      return [
        ...sessionBase(tg),
        ["New tab", "tab.new", { space: tg.space }],
        // my-tabs checks it: the last tab of a worktree space removes the worktree instead.
        ["Close", `my-tabs.close-tab:${tg.id}`, {}],
      ];
    case "agent":
      return [
        ["Open", "pane.focus", { pane: tg.pane }],
        ...sessionBase(tg),
        tg.pinned
          ? ["Unpin", "terminal.pin", { terminal: tg.address, pinned: false }]
          : ["Pin to the top", "terminal.pin", { terminal: tg.address, pinned: true }],
        ["Close tab", `my-tabs.close-tab:${tg.tab}`, {}],
      ];
    case "sub":
      return tg.items ?? [];
    case "space":
      return [
        ["Rename", "space.rename", { id: tg.id }],
        ...(git ? [["Project settings…", "project-settings", { space: tg.id }]] : []),
        ...(git ? [["New worktree", "worktree", { space: tg.id, action: "new" }], ["Open worktree", "worktree", { space: tg.id, action: "open" }]] : []),
        // hibernate mod: stop a space's programs (on this computer or another machine), or start them again.
        // better-sidebar's folders: a repo files with its worktrees, any other space by itself.
        // better-sidebar's worktree notes: one note per checkout, edited in its dialog.
        ["Note…", "note", { space: tg.id }],
        ["Move to folder…", "move-folder", { space: tg.id }],
        ...(tg.id ? [shared("hibernate.sleeping")?.[tg.id] ? ["Wake space", "hibernate", { action: "wake", space: tg.id }] : ["Sleep space", "hibernate", { action: "sleep", space: tg.id }]] : []),
        // Settled tabs left the strip; this brings every one of them back.
        ...(settledIn(tg.id).length
          ? [[`Bring back ${settledIn(tg.id).length} settled tab${settledIn(tg.id).length === 1 ? "" : "s"}`, "zz.unsettle-all", { space: tg.id }]]
          : []),
        // A worktree space closes by removing its worktree (the dialog checks for unsaved work first).
        git === "linked" ? ["Close & remove worktree", "worktree", { space: tg.id, action: "remove" }] : ["Close", "space.close", { id: tg.id }],
      ];
    default:
      return [
        // At home, not in the focused (maybe worktree) folder: a second space there shares its removal.
        ["New space", "space.new", newSpaceArgs()],
        ["Keybinds", "app.help", {}],
        // One layout, many looks: the palette and the shape switch here, not by editing layouts.
        ["Look…", "zz.submenu", { title: "Look", items: [
          ["Palette: Ember (warm)", "app.theme", { name: "moby-ember" }],
          ["Palette: Purple (violet)", "app.theme", { name: "moby-purple" }],
          ["Palette: Cobalt (blue)", "app.theme", { name: "moby-cobalt" }],
          ["Palette: Teal (sea)", "app.theme", { name: "moby-teal" }],
          ["Shape: Liquid glass", "zz.style", { style: "B2" }],
          ["Shape: Framed card", "zz.style", { style: "B1" }],
          ["Shape: Quiet rule", "zz.style", { style: "B3" }],
          ["Shape: Dense ledger", "zz.style", { style: "A" }],
          ["Shape: Color rail", "zz.style", { style: "C" }],
        ] }],
      ];
  }
}

const closes = (it) => it[0].startsWith("Close");

// Tabs put away with tab.settle: still running, out of the strip.
const settledIn = (space) => (spaces().find((s) => s.id === space)?.tabs ?? []).filter((c) => c.settled);

// The app keeps no read flag: this list is the unread state, cleared when a row is opened.
const unread = () => shared("bs.unread") ?? [];
const isUnread = (tab) => unread().includes(panes().find((p) => p.tab === tab)?.terminal);

// The session id the omp hook wrote on the terminal, so the fork is this session, not the newest one.
const sessionOf = (terminal) =>
  terminals().find((t) => t.address === terminal)?.labels?.["herdr.session"] ?? "";

// omp-fork opens a copy of a session in its own tab, in the session's folder and profile.
const fork = (pane) => {
  const row = panes().find((p) => p.pane === pane);
  const cwd = row?.cwd;
  const id = sessionOf(row?.terminal);
  void exec("omp-fork", id ? [id] : [], cwd ? { cwd } : {});
};

// Beta: fork the session into the chosen space, then close this tab so the session
// continues there instead of running twice. A tab that never landed keeps this one: an
// empty session used to vanish when the close ran before the fork existed.
const moveSpace = (tab, space, target, base = null, tries = 0) => {
  if (!target) return;
  const pane = panes().find((p) => p.tab === tab);
  const id = sessionOf(pane?.terminal);
  const cwd = pane?.cwd;
  // Without this session's own id, omp-fork would fork the newest session in the folder,
  // which is how a shell tab once moved somebody else's agent.
  if (!id) {
    notify("This tab has no omp session to move. Start a session in it first.");
    return;
  }
  const count = () => spaces().find((s) => s.id === target)?.tabs?.length ?? 0;
  // The count taken before the fork is the only honest baseline: comparing against zero
  // would close this tab even when the fork never appeared.
  const start = base ?? count();
  if (!tries) {
    void exec("omp-fork", id ? [id, "--space", target, "--no-focus"] : ["--space", target, "--no-focus"], cwd ? { cwd } : {});
  }
  setTimeout(() => {
    if (count() > start) {
      run("tab.close", { id: tab });
      return;
    }
    // Four tries, then the tab stays: a lost tab is worse than a second one.
    if (tries < 4) moveSpace(tab, space, target, start, tries + 1);
  }, 1200);
};

function menuIcon(it) {
  const command = it[1];
  if (command === "hibernate") return `mods/hibernate/${it[2].action === "wake" ? "sun" : "moon"}.svg`;
  if (command === "zz.submenu") return "mods/workspace-chrome/arrow-right.svg";
   const name = closes(it) ? "x" : command === "tab.settle" || command === "zz.unsettle-all" ? "archive" : command === "zz.fork" ? "git-branch" : command === "zz.move-space" ? "arrow-right" : command === "zz.toggle-unread" ? "circle-check" : command === "terminal.pin" ? "pin" : command === "pane.focus" ? "terminal" : command === "zz.rename" || command.endsWith(".rename") || command.startsWith("my-tabs.rename-tab") ? "square-pen" : command.endsWith(".new") ? "plus" : command === "worktree" ? "git-branch" : command === "move-folder" ? "folder" : command === "note" ? "file-text" : command === "app.help" ? "terminal" : command === "app.theme" || command === "project-settings" ? "settings" : command === "pane.split" ? "panel-right" : command === "pane.zoom" ? "square" : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return k ? k.keys : "";
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  choose(i, cx) {
    const it = items(props(), this.git)[i];
    if (!it) return;
    closeOverlay(props()?.overlay);
    // Remove uses my-worktree's restyled confirm.
    if (it[1] === "project-settings") openOverlay({ mod: "project-settings", kind: "dialog", width: 660, height: 700, props: it[2] });
    else if (it[1] === "worktree" && it[2].action === "remove") openOverlay({ mod: "my-worktree", kind: "dialog", width: 460, height: 350, props: it[2] });
    // New and open use the Create worktree dialog (new-worktree); open starts on its Branch tab.
    else if (it[1] === "worktree") openOverlay({ mod: "new-worktree", kind: "dialog", width: 560, height: 780, props: { space: it[2].space, ...(it[2].action === "open" ? { mode: "branch" } : {}) } });
    else if (it[1] === "move-folder") {
      const s = spaces().find((x) => x.id === it[2].space);
      const key = shared("better-sidebar.space-parents")?.[it[2].space]?.key ?? `space:${it[2].space}`;
      const count = (shared("better-sidebar.groups")?.groups ?? []).length;
      openOverlay({ mod: "better-sidebar", kind: "popup", width: 260, height: Math.min(460, 112 + (count + 1) * 31),
        props: { view: "groups", mode: "move", key, name: s?.name, machine: s?.machine ?? null } });
    }
    else if (it[1] === "note") openOverlay({ mod: "better-sidebar", kind: "dialog", width: 460, height: 290, props: { view: "note", space: it[2].space } });
    else if (it[1] === "zz.unsettle-all") for (const c of settledIn(it[2]?.space)) run("tab.unsettle", { id: c.id });
    else if (it[1] === "zz.submenu") {
      const rows = it[2]?.items ?? [];
      openOverlay({ mod: "my-menu", kind: "popup", width: 240, height: 28 + rows.length * 31, props: { tab: "sub", target: { items: rows, title: it[2]?.title } } });
    }
    // Rename runs here, not as a parameterised command: that is what used to error.
    else if (it[1] === "zz.rename") {
      const id = it[2]?.tab;
      if (id) openOverlay({ mod: "my-tabs", kind: "popup", width: 340, height: 64, props: { rename: id } });
    }
    else if (it[1] === "zz.style") {
      // The shape lives in shared state: every my-tabs and better-sidebar instance reads it.
      setShared("ui.style", it[2]?.style);
    }
    else if (it[1] === "zz.fork") fork(it[2]?.pane);
    else if (it[1] === "zz.move-space") moveSpace(it[2]?.tab, it[2]?.space, it[2]?.target);
    else if (it[1] === "zz.toggle-unread") {
      const address = it[2]?.address ?? panes().find((p) => p.tab === it[2]?.tab)?.terminal;
      if (!address) return;
      const list = unread();
      setShared("bs.unread", list.includes(address) ? list.filter((x) => x !== address) : [...list, address]);
    }
    else if (it[1] === "hibernate") setShared("hibernate.request", { nonce: Date.now(), ...it[2] });
    else run(it[1], it[2]);
  }

  render(cx) {
    const t = theme();
    const list = items(props(), this.git);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(this.at, cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(
        list.map((it, i) =>
          v_flex()
            .when(i > 0 && (closes(it) || it[1] === "app.help" || (it[1] === "app.theme" && list[i - 1][1] !== "app.theme")), el => el.child(div().mx(7).my(4).h(1).bg(t.border)))
            .child(h_flex()
            .id(`mi-${i}`)
            .h(31)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .justify_between()
            .text_color(t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(i, cx))
            .child(svg(menuIcon(it)).size(14).flex_none().text_color(t.muted))
            // In a submenu every row starts with an arrow: the list is the child of an entry.
            .child(div().flex_1().child(props()?.tab === "sub" ? `›  ${it[0]}` : it[0]))
            // A submenu shows the arrow where a keybind would be: it opens another list.
            .child(div().text_size(11).text_color(t.dim).child(it[1] === "zz.submenu" ? "›" : shortcut(it[1], it[2])))),
        ),
      );
  }
}
