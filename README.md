# herdr-moby

Our own copy of the Orca layout for the [Herdr app](https://herdr.dev), with the fixes and
features we need. Upstream: `VladTemp27/herdr-orca`; the commit we started from is in
`vendor/herdr-orca.commit`.

A sperm whale is the one animal that fights back against a pod of orcas. This fork is that.

The app loads mods from `~/.config/herdr-app/mods/` and layouts from
`~/.config/herdr-app/layouts/`. It ignores edits behind symlinks, so this repo is the
source of truth and `install.sh` copies the files in.

## What this fork changes

| Area | Change |
|---|---|
| Session titles | A tab or a row shows the agent's own session title (`📋 STAND: Summarize work since Friday`), never `oh-my-pi` and never a bare number. The `π >` glyph and the spinner are stripped. |
| Faces | A name without an emoji gets one from its words (`template` → 💬, `release` → 🚀, `diagnose` → 🩺, `terraform` → 🧱, `auth` → 🔑). The same label wears the same face everywhere: tab strip, agents panel, spaces rows. |
| Settle | A settled tab leaves the strip and keeps running. Right-click a tab → **Settle tab**, `cmd-shift-s`, or the space menu → **Bring back N settled tabs**. |
| One week | A tab quiet for 7 days is settled, not deleted: it comes back from the space menu. Agents panel: header menu → **Hide agents older than 7 days** (off by default). |
| Right-click menus | Tabs: rename, settle, mark read/unread, move to next space (beta), new, close. Agents: open, fork, mark read/unread, pin, settle tab, close tab. |
| Rename | The input opens with the automatic name, so a shorter version keeps the emoji and the shape. |
| Unread | A red dot marks a row or tab you marked unread until you open it. The app has no read flag; the list lives in `shared("bs.unread")`. |
| Drag | Tab and space reorder work; the grabbing cursor appears only while a drag is in flight. |
| Quotas | `better-changes` is now installed and `better-config` opens from `cmd-alt-,`. |
| Sidebar | Open **Automations**, **Issues**, **Forge**, **Shortcuts**, or **Mod settings** above the Spaces list. |
| Filter | An input above the agent rows filters by session title, space, program or address. |
| Styles | Three visual directions, one per layout: `orca-a` dense ledger, `orca-b` soft plates, `orca-c` color rail. A layout sets `props: { style: "A" }` on its `better-sidebar` and `my-tabs` nodes; without it, `shared("ui.style")` decides. |
| Session label | The omp hook `~/.omp/agent/hooks/pre/herdr-session-label.js` writes `herdr.session=<id>` on the terminal, so Fork resumes that exact session. |
| Space folder | A new tab starts in the shown space's base folder, else the machine's home; a new space starts in its machine's home, not in the focused terminal's folder. The space menu's **Change base folder…** picks a new base folder. When the first session of a space starts in a folder other than home, that folder is saved as the space's base folder. |
| Pin | The Agents panel pin button and the row menu use the terminal's own `herdr.pinned`, so both stay in sync. |
| Menus | Right-click menus use the app's default width and fit their height to the rows; no fixed box clips the last row. |

## The three styles

| Layout | Rows | Tabs |
|---|---|---|
| `orca-a` | 24 px, no radius, 3 px state rail on the left edge | flat, 2 px accent under the active tab |
| `orca-b` | 30 px, radius 10, glyph in a tinted tile | pill, accent border on the active tab |
| `orca-c` | 26 px, radius 4, the focused row is tinted | compact, tinted background |

`orca-moby` uses the `orca-b` style with its own pane frame.

```sh
herdr-app do layout.switch '{"name":"orca-a"}'
herdr-app do layout.switch '{"name":"orca-b"}'
herdr-app do layout.switch '{"name":"orca-c"}'
```

## Issues and Forge

- **Issues** opens a project chooser in Orca. **Terminal project** shows the GitHub or GitLab
  project from the focused terminal's Git `origin`. If the pane shows a replacement terminal,
  the chooser uses the replacement. If no terminal has focus, it uses a terminal in the shown
  tab. If Git cannot identify a supported project, use **Other project**.
- **Other project** lets you select GitHub or GitLab and enter a project URL or a project path
  such as `owner/repo` or `group/subgroup/project`. A path alone uses `github.com` or
  `gitlab.com`. Those are the only hosts that work without configuration. For a trusted
  self-hosted server, add its exact lowercase host and provider to `forges` in
  `~/.config/herdr-app/forge.json`, for example `{"forges":{"git.example.com":"gitlab"}}`.
  Then enter the full project URL. Custom web ports and path segments that start with a
  period, such as `owner/.github`, are not supported by the pinned Issues backend.
- Both choices open the same Forge Issues dialog. They do not move the terminal or change
  layouts. Opening the dialog does not edit issues, create a worktree, or start triage.
  Close it with **×** or **Esc**. If a search or menu is active, use **×** to close the
  dialog directly. To change projects, open the chooser again and select a project. The new
  dialog replaces the previous one.
- **Open GitHub PRs & Projects** opens the separately installed `issues` mod. Its Projects,
  pull requests, and worktree tools are separate from Forge Issues. Existing GitHub badges
  still open their original viewer. On a clean install without `issues`, the chooser tells
  you which mod is missing.
- **Forge** switches the full Herdr window to the Forge layout. It opens the last Forge project
  or, on first use, uses the focused terminal's project. Use **Other project** in the Forge bar
  to select a project and **Back** to return to Orca. Full Forge uses the same `forge.json`
  host list for self-hosted servers. Forge uses the sidebar button, not an Orca shortcut.

## Shortcuts

Open **Shortcuts** in the Orca sidebar or the Herdr command palette. The installer adds no
key for this panel, so it does not take a key from an existing action or terminal program.
The panel never runs an action from the list.

**All shortcuts** is one list for Herdr, OMP and your own commands. Search by key (`cmd-]`,
`⌘]`, `ctrl w`), name, or words. **Works in** says where the keybind works in your layout:

| Works in | Meaning |
|---|---|
| App and terminal | Everywhere in Herdr. |
| Terminal only | Only while you type in a terminal. |
| App only | Not while you type in a terminal (the terminal has its own binding). |
| Terminal (OMP) | Inside an OMP session. |
| Herdr takes this key | An OMP keybind that Herdr uses first, so OMP never gets it. |

**OMP extensions** lists the keys and commands that the default profile's extension and hook
files register. Change an extension key in its source file.

### Change a keybind

**Add keybind** or **Edit** asks only for the keybind: press **Record** and then the keys, or
type them. **Save** shows what the change replaces, **Confirm** writes it. **Disable**,
**Enable** and **Delete** are on the row and also ask for confirmation. Each `keys.json` save
keeps a `.bak-<time>` copy.

- **Herdr** writes `keys.json`, in all Orca layouts (the shipped ones and local layouts that use
  `sidebar-nav` and `my-tabs`). A layout with its own binding on that key keeps it.
- **OMP** writes one action in the default profile's `keybindings.yml` and keeps comments and
  other lines. No other profile is written. Restart running OMP sessions to use a change.

### Your own commands

**New command** adds a terminal command (new tab, split, background, or typed into the
terminal) or a text to type, with an optional keybind. Commands are files in
`~/.config/shortcuts/commands/`, one per command. `~/.config/shortcuts/AGENTS.md` gives the
format, so another agent session can add one that shows in this panel. The installer adds
`omp-fork` there, the Herdr runner is in `my-tabs`, and `omp-extension/` registers the
commands marked for OMP as `/<name>`. Keybinds of your own commands need the full install,
because `--panels-only` does not replace `my-tabs`.

## Install

```sh
./install.sh
herdr-app do layout.switch '{"name":"orca"}'
```

`install.sh` copies `mods/*`, installs all missing Orca layouts, and runs `herdr-app check` on
the mods. It adds missing default keys to the five shipped Orca layouts and to local clones
that use both the `sidebar-nav` and `my-tabs` mods. It keeps explicit layout bindings and does
not add a layout key that would override a custom global binding. It can replace an empty panel
key or the old `cmd-shift-i` binding to `mod.open:issues` with the current default if no global
binding blocks it. It removes the old layout `cmd-shift-g` binding to `mod.open:gitlab`. It does not change
global or terminal keys.

To install or update only the Issues chooser, Shortcuts, sidebar navigation, and pinned Forge mods, run
`./install.sh --panels-only`. This also installs missing Orca layouts and adds the same keys.
It does not install, update, or check Automations, or overwrite other installed mods. Use the
full install on a clean app if you also need Automations.

The installer includes the Forge mods from
[`greenflagged/herdr-forge` at `79537a4`](https://github.com/greenflagged/herdr-forge/tree/79537a428014206499489eb4dda5bba5c1c46883).
Project detection needs `git`. Forge needs Python 3 and a signed-in provider CLI on the same
Herdr machine: `gh auth login` for GitHub or `glab auth login` for GitLab. The Issues chooser
uses the terminal's machine for both detected and manually entered projects. If the tab has
no terminal, it uses the computer that runs the Herdr app. **Mod settings** uses the
separately installed `better-config` mod.

It also installs the `herdr-automations` CLI, which the Automations panel needs: every
action in that panel runs `herdr-automations --json`, and without the binary the panel
opens with an error. The version is pinned in `install.sh` and the download is checked
against the release's `checksums.txt`. Override with `HERDR_AUTOMATIONS_VERSION`, force a
refresh with `HERDR_AUTOMATIONS_UPDATE=1`, or choose another directory with
`HERDR_AUTOMATIONS_BIN_DIR` (default `~/.local/bin`).

The installer does not start, stop, or change the scheduler. Schedules fire only while a
scheduler runs.

To save changes from the app home to this repo, run `export.sh`. It copies all five shipped
Orca layouts, but not personal clones or pinned Forge mods:

```sh
./export.sh     # app home -> this repo
git diff
```

Warning: `install.sh` overwrites live mods. Run `export.sh` first if you edited live.

## Keys

| Key | Action |
|---|---|
| `cmd-shift-e` | Default: open Automations in the shipped Orca layouts and their supported clones. |
| `cmd-shift-i` | Default: open the Issues chooser in those same layouts. |
| `cmd-shift-s` | Settle the shown tab. The tab leaves the strip and continues to run. |
| `ctrl-alt-e` / `i` / `a` / `b` | Linux and Windows form of `cmd-shift-e` / `i` / `a` / `b`, where `cmd` is the Super key. |
| `ctrl-alt-]` / `[` | Next or previous agent. |
| `ctrl-alt-pagedown` / `pageup` | Next or previous space. |
| `ctrl-alt-w` / `ctrl-alt-shift-w` | Close the tab or the pane. |
| `ctrl-shift-t` / `ctrl-shift-n` | In the Orca layouts, start a new tab in the shown space's base folder, or a new space in the machine's home. |
| right-click a tab | rename, settle, mark read/unread, move space, new, close |
| right-click an agent row | open, fork, mark read/unread, pin, settle, close |

## What the app does not offer

- No read/unread flag, so unread is ours.
- No cross-space `tab.move`: "Move to next space" opens the same terminal there and closes
  this tab.
- No session id on `AgentInfo` or `PaneInfo`, so the fork action calls `omp-fork`, which
  resolves the newest session in that folder.
- No age filter, no archive list, no mark-read command.

## Updating from upstream

```sh
git clone https://github.com/VladTemp27/herdr-orca /tmp/orca-upstream
diff -ru /tmp/orca-upstream/mods/better-sidebar mods/better-sidebar
```

Port what upstream fixed into our copies, then `./install.sh`.
