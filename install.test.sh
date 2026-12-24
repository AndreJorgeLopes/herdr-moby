#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "$0")" && pwd)"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
export HOME="$stage/user"
export HERDR_APP_HOME="$HOME/.config/herdr-app"
export HERDR_AUTOMATIONS_BIN_DIR="$stage/bin"
export HERDR_AUTOMATIONS_VERSION=fixture
export HERDR_AUTOMATIONS_UPDATE=0
export PATH="$HERDR_AUTOMATIONS_BIN_DIR:$PATH"
mkdir -p "$HOME" "$HERDR_AUTOMATIONS_BIN_DIR"

# Preinstall the requested version to skip the release download. Prevent mod
# checks from reaching a live scheduler, core or provider.
cat > "$HERDR_AUTOMATIONS_BIN_DIR/herdr-automations" <<'SH'
#!/usr/bin/env bash
if [ "$#" -eq 1 ] && [ "$1" = version ]; then
  echo fixture
else
  echo "Unexpected Automations CLI invocation: $*" >&2
  exit 1
fi
SH
chmod +x "$HERDR_AUTOMATIONS_BIN_DIR/herdr-automations"
for command in hc gh glab curl; do
  ln -s /usr/bin/false "$HERDR_AUTOMATIONS_BIN_DIR/$command"
done

fail() { echo "$*" >&2; exit 1; }
orca_layouts=(orca orca-a orca-b orca-c orca-moby)
check_orca_defaults() {
  local name
  for name in "${orca_layouts[@]}"; do
    [ -f "$HERDR_APP_HOME/layouts/$name.json" ] || fail "Missing installed layout: $name"
    jq -e --arg scope "layout:$name" --slurpfile defaults "$repo/keys.orca.json" '
      .[$scope] == $defaults[0]
      and .[$scope]["cmd-shift-e"] == "mod.open:automations"
      and .[$scope]["cmd-shift-i"] == "mod.open:moby-issues"
    ' "$HERDR_APP_HOME/keys.json" >/dev/null || fail "Incorrect defaults for $name"
  done
}

# Panel-only deployment must leave even same-name managed mods intact.
panels_home="$stage/panels"
printf '%s\n' 'local customization' > "$stage/local-mod.js"
unrelated=(better-sidebar/views/agents.js my-menu/main.js my-tabs/main.js automations/main.js gitlab/main.js)
for file in "${unrelated[@]}"; do
  mkdir -p "$(dirname "$panels_home/mods/$file")"
  cp "$stage/local-mod.js" "$panels_home/mods/$file"
done
HERDR_APP_HOME="$panels_home" bash "$repo/install.sh" --panels-only
for file in "${unrelated[@]}"; do
  cmp "$stage/local-mod.js" "$panels_home/mods/$file" || fail "Panel-only install changed $file"
done
[ ! -e "$panels_home/mods/tabs-settled" ] || fail "Panel-only install added unrelated mods"
(HERDR_APP_HOME="$panels_home" check_orca_defaults)
for name in moby-issues moby-shortcuts sidebar-nav forge-window forge-requests forge-milestones forge-velocity forge-ci forge-runners forge-issues; do
  [ -f "$panels_home/mods/$name/main.js" ] || fail "Panel-only install missed $name"
done
jq -e 'any(.palette[]; .title == "Shortcuts" and .command == "mod.open" and .args.name == "moby-shortcuts")' \
  "$panels_home/mods/moby-shortcuts/mod.json" >/dev/null || fail "The installed Shortcuts panel has no palette entry"
# Import the installed model and run its OMP reader, not the files in the checkout.
cmp "$repo/mods/my-tabs/commands.js" "$panels_home/mods/my-tabs/commands.js" || fail "Panel-only install missed the command plan"
node --test "$panels_home/mods/moby-shortcuts/"{edit,model,omp}.test.mjs "$repo/mods/my-tabs/commands.test.mjs"
HERDR_APP_HOME="$panels_home" HERDR_AUTOMATIONS_UPDATE=1 bash "$repo/install.sh" --panels-only
echo 'PASS: panel-only install preserves unrelated mods and skips the Automations CLI'

# Upgrade from the prior installer with a hand-edited variant and an Orca clone.
mkdir -p "$HERDR_APP_HOME/mods/"{local-mod,gitlab,forge-window} "$HERDR_APP_HOME/layouts/.state"
cp "$repo/vendor/forge.LICENSE" "$stage/license-reference"
ln -s "$stage/license-reference" "$HERDR_APP_HOME/mods/forge-window/LICENSE"
printf '%s\n' 'local mod' > "$HERDR_APP_HOME/mods/local-mod/note"
cp "$stage/local-mod.js" "$HERDR_APP_HOME/mods/gitlab/main.js"
printf '%s\n' '{"id":"local","type":"block","content":{"tab":"active"}}' > "$stage/local.json"
cp "$stage/local.json" "$HERDR_APP_HOME/layouts/orca.json"
cp "$stage/local.json" "$HERDR_APP_HOME/layouts/orca-a.json"
printf '%s\n' '{"id":"local","type":"block","content":{"mod":"sidebar-nav"}}' > "$stage/personal.json"
cp "$stage/personal.json" "$HERDR_APP_HOME/layouts/personal.json"
cp "$repo/layouts/orca-b.json" "$HERDR_APP_HOME/layouts/orca-moby.json"
cp "$repo/layouts/orca-b.json" "$HERDR_APP_HOME/layouts/personal-moby.json"
printf '%s\n' 'saved click state' > "$HERDR_APP_HOME/layouts/.state/orca.json"
cat > "$stage/original-keys.json" <<'JSON'
{
  "global": { "cmd-shift-g": "mod.open:gitlab", "cmd-n": "tab.new", "cmd-w": "space.next", "cmd-]": "agent.next", "shift-cmd-e": { "command": "mod.open", "args": { "name": "my-files" } } },
  "terminal": { "cmd-shift-i": "pane.split", "cmd-alt-k": "terminal.search" },
  "layout:personal": { "cmd-shift-g": "mod.open:gitlab" },
  "layout:orca": { "cmd-shift-g": "mod.open:gitlab", "cmd-shift-i": "mod.open:issues", "cmd-w": "pane.close", "cmd-k": "space.new" },
  "layout:orca-b": { "cmd-shift-g": "tab.new", "cmd-shift-a": "agent.focus", "cmd-shift-e": "space.next", "cmd-shift-i": "pane.split" },
  "layout:orca-moby": { "cmd-shift-g": "mod.open:gitlab", "cmd-shift-a": "agent.focus" },
  "layout:orca-c": { "cmd-shift-g": "mod.open:gitlab", "cmd-shift-e": null, "cmd-shift-i": "" },
  "layout:personal-moby": { "cmd-shift-i": "tab.new", "cmd-w": "pane.close", "alt-cmd-[": "agent.next", "cmd-alt-k": { "command": "mod.open", "args": { "name": "moby-shortcuts" } } }
}
JSON
cp "$stage/original-keys.json" "$HERDR_APP_HOME/keys.json"

bash "$repo/install.sh"
jq -e --slurpfile original "$stage/original-keys.json" --slurpfile defaults "$repo/keys.orca.json" '
  ($defaults[0] | del(.["cmd-w"], .["cmd-shift-e"])) as $defaults |
  .global == $original[0].global and .terminal == $original[0].terminal
  and .["layout:personal"] == $original[0]["layout:personal"]
  and .["layout:orca"] == ($defaults + {"cmd-w": "pane.close", "cmd-k": "space.new"})
  and .["layout:orca"]["cmd-shift-i"] == "mod.open:moby-issues"
  and .["layout:orca-b"] == ($defaults + $original[0]["layout:orca-b"])
  and .["layout:orca-moby"] == ($defaults + {"cmd-shift-a": "agent.focus"})
  and .["layout:orca-c"] == $defaults
  and .["layout:personal-moby"] == (($defaults | del(.["cmd-alt-["])) + $original[0]["layout:personal-moby"])
  and .["layout:orca-a"]["cmd-shift-i"] == "mod.open:moby-issues"
  and .["layout:orca-moby"]["cmd-]"] == "better-sidebar.next-agent"
  and (."layout:orca-a" | has("cmd-w") or has("cmd-shift-e") | not)
  and (."layout:orca-moby" | has("cmd-w") or has("cmd-shift-e") | not)
  and (."layout:personal-moby" | has("cmd-shift-e") | not)
' "$HERDR_APP_HOME/keys.json" >/dev/null || fail "Upgrade changed or kept the wrong keys"
[ ! -L "$HERDR_APP_HOME/mods/forge-window/LICENSE" ] || fail "Upgrade kept a linked license"
cmp "$stage/license-reference" "$repo/vendor/forge.LICENSE"
cmp "$HERDR_APP_HOME/mods/forge-window/LICENSE" "$repo/vendor/forge.LICENSE"
cmp "$stage/local.json" "$HERDR_APP_HOME/layouts/orca.json"
cmp "$stage/local.json" "$HERDR_APP_HOME/layouts/orca-a.json"
cmp "$stage/personal.json" "$HERDR_APP_HOME/layouts/personal.json"
cmp "$repo/layouts/orca-b.json" "$HERDR_APP_HOME/layouts/orca-moby.json"
cmp "$repo/layouts/orca-b.json" "$HERDR_APP_HOME/layouts/personal-moby.json"
test "$(cat "$HERDR_APP_HOME/layouts/.state/orca.json")" = 'saved click state'
test "$(cat "$HERDR_APP_HOME/mods/local-mod/note")" = 'local mod'
cmp "$stage/local-mod.js" "$HERDR_APP_HOME/mods/gitlab/main.js" || fail "Upgrade replaced the old standalone GitLab mod"
set -- "$HERDR_APP_HOME"/keys.json.bak-*
[ "$#" -eq 1 ] || fail "Upgrade did not write one key backup"
cmp "$stage/original-keys.json" "$1"
cp "$HERDR_APP_HOME/keys.json" "$stage/upgraded-keys.json"
bash "$repo/install.sh"
cmp "$stage/upgraded-keys.json" "$HERDR_APP_HOME/keys.json"
set -- "$HERDR_APP_HOME"/keys.json.bak-*
[ "$#" -eq 1 ] || fail "Reinstall added a redundant key backup"
cmp "$stage/original-keys.json" "$1"
echo 'PASS: upgrade preserves custom settings and is idempotent'

export HERDR_APP_HOME="$stage/fresh"
mkdir -p "$HERDR_APP_HOME/mods" "$HOME/.omp/agent"
printf '%s\n' '{"title":"Mine","command":"true"}' > "$stage/mine.json"
mkdir -p "$stage/shortcuts/commands"
cp "$stage/mine.json" "$stage/shortcuts/commands/omp-fork.json"
bash "$repo/install.sh"
check_orca_defaults
cmp "$stage/mine.json" "$stage/shortcuts/commands/omp-fork.json" || fail "Install replaced a command file of the person"
cmp "$repo/shortcuts/AGENTS.md" "$stage/shortcuts/AGENTS.md"
cmp "$repo/mods/my-tabs/commands.js" "$HOME/.omp/agent/extensions/shortcuts-commands/commands.js"
jq -e 'keys == ["layout:orca", "layout:orca-a", "layout:orca-b", "layout:orca-c", "layout:orca-moby"]' \
  "$HERDR_APP_HOME/keys.json" >/dev/null || fail "Fresh install wrote keys outside the Orca layouts"
[ -f "$HERDR_APP_HOME/mods/moby-issues/main.js" ] || fail "The Issues key has no installed launcher"
[ ! -e "$HERDR_APP_HOME/mods/gitlab" ] || fail "Fresh install shipped the old standalone GitLab mod"
for name in forge-window forge-requests forge-milestones forge-velocity forge-ci forge-runners forge-issues; do
  [ -f "$HERDR_APP_HOME/mods/$name/mod.json" ] || fail "Missing Forge layout mod: $name"
  cmp "$repo/vendor/forge.LICENSE" "$HERDR_APP_HOME/mods/$name/LICENSE"
done
[ ! -e "$HERDR_APP_HOME/layouts/forge.json" ] || fail "The launcher must generate the Forge layout"
[ ! -e "$HOME/Library/LaunchAgents" ] && [ ! -e "$HOME/.config/systemd" ] || fail "Install changed scheduler files"
echo 'PASS: fresh install ships all five Orca layouts and the Forge layout mods'

export_repo="$stage/export"
mkdir -p "$export_repo/layouts" "$export_repo/mods/forge-window"
git -C "$export_repo" init -q
cp "$repo/export.sh" "$export_repo/export.sh"
printf '%s\n' 'pinned original' > "$stage/original-forge.js"
cp "$stage/original-forge.js" "$export_repo/mods/forge-window/main.js"
for name in "${orca_layouts[@]}"; do
  jq --arg name "$name" '.id = $name' "$stage/local.json" > "$HERDR_APP_HOME/layouts/$name.json"
done
cp "$stage/personal.json" "$HERDR_APP_HOME/layouts/personal-moby.json"
bash "$export_repo/export.sh"
for name in "${orca_layouts[@]}"; do
  cmp "$HERDR_APP_HOME/layouts/$name.json" "$export_repo/layouts/$name.json"
done
[ ! -e "$export_repo/layouts/personal-moby.json" ] || fail "Export copied a personal clone"
cmp "$stage/original-forge.js" "$export_repo/mods/forge-window/main.js"
echo 'PASS: export includes variant edits and does not replace pinned Forge mods'
