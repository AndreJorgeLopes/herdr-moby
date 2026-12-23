# herdr-orca-fork

Our own copy of the Orca layout for the Herdr app, with the fixes and features we
need. Upstream: `VladTemp27/herdr-orca`. The commit we started from is in
`vendor/herdr-orca.commit`.

The app loads mods from `~/.config/herdr-app/mods/` and layouts from
`~/.config/herdr-app/layouts/`. It ignores edits behind symlinks, so this repo is
the source of truth and `install.sh` copies the files in.

## What this fork changes

`better-sidebar`

- Session titles: a row or a tab shows the agent's own session title
  (`📋 STAND: Summarize work since Friday`), not `oh-my-pi` and not a number.
  Upstream picked the program name for every unnamed tab.
- One week rule: an agent that has said nothing for 7 days leaves the list,
  unless it is pinned, focused, working, or blocked. Same rule in the Agents
  panel and in the spaces list. The Agents header menu has
  "Show agents older than 7 days" to turn it off.
- Right-click a row for the agent menu: open, mark unread, pin, settle its tab,
  close tab. An unread row wears a dot until you open it.
- Space rows show the grab cursor while reordering, and the grabbing cursor
  while a drag is in flight.

`my-tabs`

- Unnamed tabs are named after their session title, not `1` or `oh-my-pi`.
- Grab and grabbing cursors while reordering tabs.

`my-menu`

- Tab menu: settle (put away, keeps running), mark unread, rename, new, close.
- New agent menu (above).

`tabs-settled`

- A clone of the shipped `tabs` mod that hides settled tabs. `main-edited` uses
  it; `orca` uses `my-tabs`.

## Install

```sh
./install.sh
```

It copies `mods/*` and `layouts/orca.json` into `~/.config/herdr-app/`, merges
the `layout:orca` keys into `keys.json` (backing it up first), and checks every
mod.

Force the agent menu and the settle items to take effect:

```sh
herdr-app do layout.switch '{"name":"orca"}'
```

## Keys this fork adds

| Key | Action |
|---|---|
| `cmd-shift-s` | settle the shown tab: out of the tab strip, still running |
| right-click a tab | settle, mark unread, rename, new, close |
| right-click an agent row | open, mark unread, pin, settle, close |

A settled tab comes back when its agent needs you, or from
`herdr-app do tab.unsettle '{"id":"<full tab id>"}'`.

## Updating from upstream

1. `git clone https://github.com/VladTemp27/herdr-orca /tmp/orca-upstream`
2. `diff -ru /tmp/orca-upstream/mods/better-sidebar mods/better-sidebar`
3. Port what upstream fixed into our copies, run `./install.sh`, then
   `herdr-app check mods/<name>` for each.
