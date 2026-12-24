# ~/.config/shortcuts: custom commands and keybinds

The Shortcuts panel of the Herdr app reads this folder. To add a command that a person
can run from Herdr or OMP, add one file here. Do not write a command anywhere else.

`install.sh` in `AndreJorgeLopes/herdr-moby` owns this file (`shortcuts/AGENTS.md`
there). The files in `commands/` belong to the person: yadm tracks them.

## Add a command

Make `commands/<id>.json`. `<id>` uses `a-z`, `0-9` and `-`.

```json
{
  "title": "Git status in a new tab",
  "description": "One sentence that says what it does.",
  "command": "git status",
  "show": "tab",
  "apps": ["herdr"]
}
```

| Field | Meaning |
|---|---|
| `title` | Required. The name in the panel. |
| `description` | What it does. |
| `command` | Shell text (zsh). Use this or `argv`. |
| `argv` | Program and arguments, for example `["omp-fork", "{session}"]`. |
| `show` | `tab` (default), `right`, `down` (split), `background`, `type` (type it into the focused terminal). |
| `apps` | `["herdr"]` (default), `["omp"]` or both. |
| `ompKey` | OMP keybind, for example `alt+k`. Only with `omp` in `apps`. |

`{session}` (OMP session id), `{cwd}` and `{terminal}` come from the focused terminal.
A command that needs one of them does not run when it is empty.

## Where each keybind is written

| Keybind | File | Format |
|---|---|---|
| A custom command in Herdr | `~/.config/herdr-app/keys.json` | `"cmd-shift-k": "my-tabs.run-<id>"` in each `layout:orca*` section, or in `terminal` |
| A Herdr action | `~/.config/herdr-app/keys.json` | `"cmd-shift-k": "tab.new"` |
| A custom command in OMP | the command file here | `"ompKey": "alt+k"` |
| An OMP action | `~/.omp/agent/keybindings.yml` (default profile only) | `app.session.fork: "Alt+K"` |

- `my-tabs.run-<id>` works only in layouts that show the `my-tabs` tab strip (the Orca
  layouts).
- Herdr applies `keys.json` at once. A running OMP session reads new commands and keys
  only after a restart.
- A keybind that Herdr takes never reaches OMP.
- `disabled.json` holds the keybinds turned off in the panel. Let the panel write it.
- Do not add an OMP key in an extension when a command file here can hold it.
