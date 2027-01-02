// Context menus (Herdr's items). Opened as a popup with
// props { tab: "pane" | "tab" | "space" | "global", target }.
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog instead.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { home, focused as focusedNow, run, props, closeOverlay, openOverlay, theme, keys, terminals, spaces, panes, exec, shared, setShared, notify, pickFolder } from "herdr";
import { baseFolder, setSpaceFolder } from "./space-folder.js";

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

// A new tab starts in its space's base folder, else this machine's home.
function newTabArgs(spaceId) {
  const s = spaces().find((x) => x.id === spaceId);
  const folder = baseFolder(s);
  return { ...(spaceId ? { space: spaceId } : {}), ...(folder ? { folder } : {}) };
}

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
    ["Move to space… (beta)", "zz.submenu", { title: "Move to space", items: spaces()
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
        ["New tab", "tab.new", newTabArgs(tg.space)],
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
        ...(spaces().find((s) => s.id === tg.id && !s.machine) ? [["Change base folder…", "zz.space-folder", { space: tg.id }]] : []),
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

// `terminals()` does not carry labels (`hc ls` reports them as null), so the label the omp hook
// wrote is read from `hc get`, which does. Without this the fork fell back to "newest session".
const hcBin = () => `${home()}/.local/bin/hc`;
const sessionOf = async (terminal) => {
  if (!terminal) return "";
  const r = await exec(hcBin(), ["get", terminal, "--json"]).catch(() => null);
  if (!r || r.code !== 0) return "";
  try {
    return JSON.parse(r.stdout ?? "{}")?.labels?.["herdr.session"] ?? "";
  } catch {
    return "";
  }
};

// Sessions that started before the hook existed carry no label. omp records every session in
// one table, so a tab with no label can still be resolved: only when exactly ONE session in
// that folder was touched in the last half hour, which cannot be somebody else's agent.
const resolveSession = async (terminal, cwd) => {
  const label = await sessionOf(terminal);
  if (label) return label;
  if (!cwd) return "";
  const db = `${home()}/.omp/agent/agent.db`;
  const since = Math.floor(Date.now() / 1000) - 1800;
  const q = `select id from threads where cwd='${cwd.replace(/'/g, "''")}' and updated_at>${since} order by updated_at desc limit 2`;
  const r = await exec("sqlite3", ["-json", db, q]).catch(() => ({ code: -1, stdout: "" }));
  const rows = r?.code === 0 ? JSON.parse(r.stdout || "[]") : [];
  logLine(`resolve terminal=${terminal} cwd=${cwd} recent=${rows.length} label=${label || "-"}`);
  return rows.length === 1 ? rows[0].id : "";
};

// A letter per row: type it and that row is chosen, without moving the cursor first.
// The first letter of the label, except where a keyword says more ("Mark as unread" is U).
function letterMap(list) {
  const used = new Set();
  return list.map((it) => {
    const l = String(it[0]).toLowerCase();
    const hint =
      l.includes("unread") || l.includes("as read") ? "u"
      : l.startsWith("move") ? "m"
      : l.startsWith("new") ? "n"
      : l.startsWith("close") ? "c"
      : (l.match(/[a-z]/g) ?? []).join("");
    for (const ch of hint) {
      const up = ch.toUpperCase();
      if (!used.has(up)) { used.add(up); return up; }
    }
    return "";
  });
}

// A GUI app does not inherit a login PATH: omp-fork lives in ~/.local/bin, so it is named
// outright and checked once. Without this the fork ran, found nothing, and said nothing.
let forkBin = null;
const findFork = async (on) => {
  if (forkBin) return forkBin;
  const guess = `${home()}/.local/bin/omp-fork`;
  const r = await exec("sh", ["-c", `[ -x "${guess}" ] && echo yes || command -v omp-fork || true`], on ? { on } : {});
  forkBin = String(r.stdout ?? "").trim().split("\n").pop() || "omp-fork";
  return forkBin;
};

// Failures land in one file, so a move that did nothing can be read afterwards.
const logLine = (text) => {
  const dir = `${home()}/.local/state/herdr-moby`;
  void exec("sh", ["-c", `mkdir -p "${dir}" && printf '%s\\t%s\\n' "$(date -u +%FT%TZ)" '${String(text).replace(/'/g, "")}' >> "${dir}/menu.log"`]);
};

// omp-fork opens a copy of a session in its own tab, in the session's folder and profile.
const fork = async (pane) => {
  const row = panes().find((p) => p.pane === pane);
  const cwd = row?.cwd;
  const bin = await findFork();
  const sid = await resolveSession(row?.terminal, cwd);
  logLine(`fork binary=${bin} id=${sid || "-"} cwd=${cwd || "-"}`);
  if (!sid) return notify({ title: "Fork needs this session's id", body: "Start a message in the tab, or run Fork from the tab menu.", level: "warning" });
  const r = await exec(bin, [sid], cwd ? { cwd } : {}).catch((e) => ({ code: -1, stderr: String(e) }));
  if (!r || r.code !== 0)
    notify({ title: "Fork failed", body: String(r?.stderr || r?.stdout || "no output").trim().slice(0, 140), level: "error" });
};

// Beta: fork the session into the chosen space, then close this tab so the session
// continues there instead of running twice. A tab that never landed keeps this one: an
// empty session used to vanish when the close ran before the fork existed.
const moveSpace = async (cx, tab, space, target, base = null, tries = 0) => {
  if (!target) return;
  const pane = panes().find((p) => p.tab === tab);
  const cwd = pane?.cwd;
  const id = await resolveSession(pane?.terminal, cwd);
  logLine(`move tab=${tab} target=${target} id=${id || "-"} cwd=${cwd || "-"} try=${tries}`);
  // Without this session's own id, omp-fork would fork the newest session in the folder,
  // which is how a shell tab once moved somebody else's agent.
  if (!id) {
    notify({
      title: "This tab has no omp session to move",
      body: "It is a shell, or a session that has not sent a message yet.",
      level: "warning",
    });
    return;
  }
  const count = () => spaces().find((s) => s.id === target)?.tabs?.length ?? 0;
  // The count taken before the fork is the only honest baseline: comparing against zero
  // would close this tab even when the fork never appeared.
  const start = base ?? count();
  if (!tries)
    void (async () => {
      const bin = await findFork();
      const r = await exec(bin, [id, "--space", target, "--no-focus"], cwd ? { cwd } : {}).catch((e) => ({ code: -1, stderr: String(e) }));
      logLine(`move exec=${bin} code=${r?.code ?? "?"} out=${String(r?.stdout ?? "").trim().slice(0, 120)} err=${String(r?.stderr ?? "").trim().slice(0, 160)}`);
    })();
  // No setTimeout in a mod: waiting is a timer or an awaited command. This waited with
  // setTimeout, which threw, so the close after a move never ran at all.
  void cx.spawn(async () => {
    for (let round = 0; round < 4; round++) {
      await exec("sleep", ["1.2"]).catch(() => null);
      if (count() > start) {
        logLine(`move ok tab=${tab} -> ${target}, closing the original`);
        run("tab.close", { id: tab });
        return;
      }
    }
    logLine(`move gave up tab=${tab} target=${target} start=${start} now=${count()}`);
    notify({ title: "Move did not land", body: "This tab stays here. Log: ~/.local/state/herdr-moby/menu.log", level: "warning" });
  });
};

function menuIcon(it) {
  const command = it[1];
  if (command === "hibernate") return `mods/hibernate/${it[2].action === "wake" ? "sun" : "moon"}.svg`;
  if (command === "zz.submenu") return "mods/workspace-chrome/arrow-right.svg";
   const name = closes(it) ? "x" : command === "tab.settle" || command === "zz.unsettle-all" ? "archive" : command === "zz.fork" ? "git-branch" : command === "zz.move-space" ? "arrow-right" : command === "zz.toggle-unread" ? "circle-check" : command === "terminal.pin" ? "pin" : command === "pane.focus" ? "terminal" : command === "zz.rename" || command.endsWith(".rename") || command.startsWith("my-tabs.rename-tab") ? "square-pen" : command.endsWith(".new") ? "plus" : command === "worktree" ? "git-branch" : command === "move-folder" || command === "zz.space-folder" ? "folder" : command === "note" ? "file-text" : command === "app.help" ? "terminal" : command === "app.theme" || command === "project-settings" ? "settings" : command === "pane.split" ? "panel-right" : command === "pane.zoom" ? "square" : "terminal";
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
    else if (it[1] === "zz.space-folder") {
      const s = spaces().find((x) => x.id === it[2]?.space);
      if (!s || s.machine) return;
      void (async () => {
        try {
          const picked = await pickFolder({ prompt: `Base folder for ${s.name}` });
          if (!picked) return;
          await setSpaceFolder(s, picked);
          notify({ title: "Base folder changed", body: picked, timeout: 2500 });
        } catch (e) {
          notify({ title: "Could not change the base folder", body: String(e?.message ?? e).slice(0, 140), level: "error" });
        }
      })();
    }
    else if (it[1] === "zz.submenu") {
      const rows = it[2]?.items ?? [];
      // A popup fits its height to the rows and uses the app's default width,
      // wide enough for every item; no fixed box to clip the last row.
      openOverlay({ mod: "my-menu", kind: "popup", props: { tab: "sub", target: { items: rows, title: it[2]?.title } } });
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
    else if (it[1] === "zz.move-space") void moveSpace(cx, it[2]?.tab, it[2]?.space, it[2]?.target);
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
    const letters = letterMap(list);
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
        else if (e.key.length === 1) {
          // A letter picks its row outright: the menu is a list of commands, so typing
          // the letter that row shows is the same act as clicking it.
          const i = letters.indexOf(e.key.toUpperCase());
          if (i < 0) return;
          this.at = i;
          this.choose(i, cx);
        }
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
            .child(div().text_size(11).text_color(t.dim).child(it[1] === "zz.submenu" ? "›" : shortcut(it[1], it[2]) || letters[i]))),
        ),
      );
  }
}
