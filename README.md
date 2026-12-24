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

## The three styles

| Layout | Rows | Tabs |
|---|---|---|
| `orca-a` | 24 px, no radius, 3 px state rail on the left edge | flat, 2 px accent under the active tab |
| `orca-b` | 30 px, radius 10, glyph in a tinted tile | pill, accent border on the active tab |
| `orca-c` | 26 px, radius 4, the focused row is tinted | compact, tinted background |

Three variants use the `orca-b` style with different pane frames: `orca-b1` (card),
`orca-b2` (glass), and `orca-b3` (rule).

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
The panel never runs an action from the list. It changes a binding only after you preview the
change and select **Save**.

**All shortcuts** is one list for Herdr and OMP. Each row has a source label. Search by key
(`cmd-]`, `⌘]`, `ctrl w`), action, or words. Exact and prefix matches come first. Typo matching
runs only when they find nothing. A `send:` binding shows the key it types (`Send ⌃W`). The
text says "Usually" where the terminal program decides the meaning.

- **Herdr rows** come from the app. Select **Focus** to compare app, terminal, and mod scopes
  in the current layout. **Effective** is the configured winner. It does not account for keys
  handled inside mods or by the system.
- **Custom commands** with no key are marked **Unbound**: mod command handlers, command palette
  entries, and `omp-fork`. They come from the mod files, not from a fixed list.
- **OMP rows** are the OMP 19.8.14 defaults plus the local `keybindings.yml` remaps of the
  selected profile. They are not read from a running session. `app.session.fork` is OMP's own
  fork, not `omp-fork`.

**OMP extensions** lists the keys and commands that the selected profile's extension and hook
files register, with reserved and conflicting keys marked. Plugin and `--extension` files are
not read. Change an extension key in its source file.

### Change a binding

Use **Add binding**, or **Edit**, **Delete**, or **Bind** on a row. **Preview change** shows the
exact file lines, other holders of the chord, and what applies after a removal. **Save** is
refused when the file changed since the preview. Each save keeps a `.bak-<time>` copy.

- **Herdr** writes `keys.json`. Scopes: one layout, all Orca layouts (the shipped ones and
  local layouts that use `sidebar-nav` and `my-tabs`), global, terminal, or a mod. An all-Orca
  change leaves a layout alone when it has its own binding there. Herdr applies the file at once.
  Herdr does not restore a shipped default that you delete. `install.sh` adds the default panel
  keys back to Orca layouts.
- **OMP** writes one action in the profile's `keybindings.yml` and keeps comments and other
  lines. A profile with a `PROFILE-FROZEN.md` file is never written. Named profiles inherit the
  default profile. A running OMP session keeps its old keys until you restart it.

## Install

```sh
./install.sh
herdr-app do layout.switch '{"name":"orca"}'
```

`install.sh` copies `mods/*`, installs all missing Orca layouts, and runs `herdr-app check` on
the mods. It adds missing default keys to the seven shipped Orca layouts and to local clones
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

To save changes from the app home to this repo, run `export.sh`. It copies all seven shipped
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
