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
check_panel_keys() {
  local name
  for name in orca orca-a orca-b orca-c; do
    [ -f "$HERDR_APP_HOME/layouts/$name.json" ] || fail "Missing installed layout: $name"
    jq -e --arg scope "layout:$name" \
      '.[$scope]["cmd-shift-e"] == "mod.open:automations"' "$HERDR_APP_HOME/keys.json" >/dev/null ||
      fail "Automations key is missing from $name"
  done
  for name in orca orca-a orca-b orca-c; do
    jq -e --arg scope "layout:$name" \
      '.[$scope]["cmd-shift-i"] == "mod.open:moby-issues"' "$HERDR_APP_HOME/keys.json" >/dev/null ||
      fail "Issues key does not open moby-issues from $name"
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
(HERDR_APP_HOME="$panels_home" check_panel_keys)
for name in moby-issues sidebar-nav forge-window forge-requests forge-milestones forge-velocity forge-ci forge-runners forge-issues; do
  [ -f "$panels_home/mods/$name/main.js" ] || fail "Panel-only install missed $name"
done
HERDR_APP_HOME="$panels_home" HERDR_AUTOMATIONS_UPDATE=1 bash "$repo/install.sh" --panels-only
echo 'PASS: panel-only install preserves unrelated mods and skips the Automations CLI'

# Upgrade from the prior installer with an Orca variant copied by hand.
mkdir -p "$HERDR_APP_HOME/mods/local-mod" "$HERDR_APP_HOME/mods/gitlab" "$HERDR_APP_HOME/layouts/.state"
printf '%s\n' 'local mod' > "$HERDR_APP_HOME/mods/local-mod/note"
cp "$stage/local-mod.js" "$HERDR_APP_HOME/mods/gitlab/main.js"
printf '%s\n' '{"id":"local","type":"block","content":{"tab":"active"}}' > "$stage/local.json"
cp "$stage/local.json" "$HERDR_APP_HOME/layouts/orca.json"
cp "$stage/local.json" "$HERDR_APP_HOME/layouts/orca-a.json"
cp "$stage/local.json" "$HERDR_APP_HOME/layouts/personal.json"
cp "$repo/layouts/orca-b.json" "$HERDR_APP_HOME/layouts/orca-b1.json"
printf '%s\n' 'saved click state' > "$HERDR_APP_HOME/layouts/.state/orca.json"
cat > "$stage/original-keys.json" <<'JSON'
{
  "global": { "cmd-shift-g": "mod.open:gitlab", "cmd-n": "tab.new" },
  "terminal": { "cmd-shift-i": "pane.split" },
  "layout:personal": { "cmd-shift-g": "mod.open:gitlab" },
  "layout:orca": { "cmd-shift-g": "mod.open:gitlab", "cmd-shift-i": "mod.open:issues", "cmd-w": "pane.close", "cmd-k": "space.new" },
  "layout:orca-b": { "cmd-shift-g": "tab.new", "cmd-shift-a": "agent.focus" },
  "layout:orca-b1": { "cmd-shift-g": "mod.open:gitlab", "cmd-shift-a": "agent.focus" },
  "layout:orca-c": { "cmd-shift-g": "mod.open:gitlab" }
}
JSON
cp "$stage/original-keys.json" "$HERDR_APP_HOME/keys.json"

bash "$repo/install.sh"
check_panel_keys
jq -e --slurpfile original "$stage/original-keys.json" '
  .global == $original[0].global and .terminal == $original[0].terminal
  and .["layout:personal"] == $original[0]["layout:personal"]
  and (.["layout:orca"] | has("cmd-shift-g") | not)
  and .["layout:orca"]["cmd-w"] == "pane.close"
  and .["layout:orca"]["cmd-k"] == "space.new"
  and .["layout:orca-b"]["cmd-shift-g"] == "tab.new"
  and .["layout:orca-b"]["cmd-shift-a"] == "agent.focus"
  and .["layout:orca-b1"] == {"cmd-shift-a":"agent.focus", "cmd-shift-e":"mod.open:automations", "cmd-shift-i":"mod.open:moby-issues"}
  and (.["layout:orca-c"] | has("cmd-shift-g") | not)
' "$HERDR_APP_HOME/keys.json" >/dev/null || fail "Upgrade changed or kept the wrong keys"
cmp "$stage/local.json" "$HERDR_APP_HOME/layouts/orca.json"
cmp "$stage/local.json" "$HERDR_APP_HOME/layouts/orca-a.json"
cmp "$stage/local.json" "$HERDR_APP_HOME/layouts/personal.json"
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
mkdir -p "$HERDR_APP_HOME/mods"
bash "$repo/install.sh"
check_panel_keys
jq -e 'keys == ["layout:orca", "layout:orca-a", "layout:orca-b", "layout:orca-c"]' \
  "$HERDR_APP_HOME/keys.json" >/dev/null || fail "Fresh install wrote keys outside the Orca layouts"
[ -f "$HERDR_APP_HOME/mods/moby-issues/main.js" ] || fail "The Issues key has no installed launcher"
[ ! -e "$HERDR_APP_HOME/mods/gitlab" ] || fail "Fresh install shipped the old standalone GitLab mod"
for name in forge-window forge-requests forge-milestones forge-velocity forge-ci forge-runners forge-issues; do
  [ -f "$HERDR_APP_HOME/mods/$name/mod.json" ] || fail "Missing Forge layout mod: $name"
  cmp "$repo/vendor/forge.LICENSE" "$HERDR_APP_HOME/mods/$name/LICENSE"
done
[ ! -e "$HERDR_APP_HOME/layouts/forge.json" ] || fail "The launcher must generate the Forge layout"
[ ! -e "$HOME/Library/LaunchAgents" ] && [ ! -e "$HOME/.config/systemd" ] || fail "Install changed scheduler files"
echo 'PASS: fresh install ships the four Orca layouts and the Forge layout mods'

export_repo="$stage/export"
mkdir -p "$export_repo/layouts" "$export_repo/mods/forge-window"
git -C "$export_repo" init -q
cp "$repo/export.sh" "$export_repo/export.sh"
printf '%s\n' 'pinned original' > "$stage/original-forge.js"
cp "$stage/original-forge.js" "$export_repo/mods/forge-window/main.js"
cp "$stage/local.json" "$HERDR_APP_HOME/layouts/orca-c.json"
bash "$export_repo/export.sh"
cmp "$stage/local.json" "$export_repo/layouts/orca-c.json"
cmp "$stage/original-forge.js" "$export_repo/mods/forge-window/main.js"
echo 'PASS: export includes variant edits and does not replace pinned Forge mods'
