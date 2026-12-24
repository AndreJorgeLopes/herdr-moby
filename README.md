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
| Filter | An input above the agent rows filters by session title, space, program or address. |
| Styles | Three visual directions, one per layout: `orca-a` dense ledger, `orca-b` soft plates, `orca-c` color rail. A layout sets `props: { style: "A" }` on its `better-sidebar` and `my-tabs` nodes; without it, `shared("ui.style")` decides. |
| Session label | The omp hook `~/.omp/agent/hooks/pre/herdr-session-label.js` writes `herdr.session=<id>` on the terminal, so Fork resumes that exact session. |

## The three styles

| Layout | Rows | Tabs |
|---|---|---|
| `orca-a` | 24 px, no radius, 3 px state rail on the left edge | flat, 2 px accent under the active tab |
| `orca-b` | 30 px, radius 10, glyph in a tinted tile | pill, accent border on the active tab |
| `orca-c` | 26 px, radius 4, the focused row is tinted | compact, tinted background |

```sh
herdr-app do layout.switch '{"name":"orca-a"}'
herdr-app do layout.switch '{"name":"orca-b"}'
herdr-app do layout.switch '{"name":"orca-c"}'
```
| Automations | The `automations` panel ships with the fork, and `install.sh` installs the `herdr-automations` CLI it shells out to (pinned version, checksum verified). The panel used to open with "cannot find ... herdr-automations". |
| Panel keys | `cmd-shift-e` opens Automations, `cmd-shift-i` opens Issues, both layout-scoped to orca. |

## Install

```sh
./install.sh
herdr-app do layout.switch '{"name":"orca"}'
```

`install.sh` copies `mods/*` and `layouts/orca.json`, merges only the `layout:orca` keys
into `keys.json` (an upstream `global` block would take `cmd-n`), and runs
`herdr-app check` on every mod.

It also installs the `herdr-automations` CLI, which the Automations panel needs: every
action in that panel runs `herdr-automations --json`, and without the binary the panel
opens with an error. The version is pinned in `install.sh` and the download is checked
against the release's `checksums.txt`. Override with `HERDR_AUTOMATIONS_VERSION`, force a
refresh with `HERDR_AUTOMATIONS_UPDATE=1`, or choose another directory with
`HERDR_AUTOMATIONS_BIN_DIR` (default `~/.local/bin`).

Schedules fire only while a scheduler runs. Either press **Start** in the panel, or run
`herdr-automations service install` once to install the launchd/systemd unit.

Editing live and then saving back:

```sh
./export.sh     # app home -> this repo
git diff
```

Warning: `install.sh` overwrites live mods. Run `export.sh` first if you edited live.

## Keys

| Key | Action |
|---|---|
| `cmd-shift-s` | settle the shown tab (out of the strip, still running) |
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
