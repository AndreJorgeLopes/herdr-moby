#!/usr/bin/env bash
# Install the fork in the Herdr app home. Use --panels-only to install the
# Issues and Forge panels without updating other mods or the Automations CLI.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
mods="$home/mods"
layouts="$home/layouts"
bin_dir="${HERDR_AUTOMATIONS_BIN_DIR:-$HOME/.local/bin}"
automations_version="${HERDR_AUTOMATIONS_VERSION:-0.15.0}"

case "$#:${1-}" in
  0:) mod_dirs=("$here"/mods/*/) ;;
  1:--panels-only)
    mod_dirs=("$here"/mods/{moby-issues,sidebar-nav,forge-window,forge-issues,forge-requests,forge-ci,forge-runners,forge-milestones,forge-velocity}/)
    ;;
  *) echo "Usage: $0 [--panels-only]" >&2; exit 2 ;;
esac

[ -d "$mods" ] || { echo "no Herdr app home at $home" >&2; exit 1; }
orca_layouts=(orca orca-a orca-b orca-c)

sha256() {
  if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  else sha256sum "$1" | awk '{print $1}'; fi
}

# The Automations panel is a thin front end: every action runs
# `herdr-automations --json`. Without that binary the panel opens with
# "cannot find ... herdr-automations", so install it as part of the fork.
ensure_automations_cli() {
  local target="$bin_dir/herdr-automations" os arch asset url tmp want got
  if [ "${HERDR_AUTOMATIONS_UPDATE:-0}" != "1" ] && [ -x "$target" ] &&
     [ "$("$target" version 2>/dev/null)" = "$automations_version" ]; then
    echo "herdr-automations $automations_version: already installed"
    return 0
  fi
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) echo "herdr-automations: unsupported OS $(uname -s); install it by hand" >&2; return 1 ;;
  esac
  case "$(uname -m)" in
    arm64|aarch64) arch=arm64 ;;
    x86_64|amd64) arch=amd64 ;;
    *) echo "herdr-automations: unsupported arch $(uname -m)" >&2; return 1 ;;
  esac
  asset="herdr-automations_${os}_${arch}"
  url="https://github.com/DnzzL/herdr-automations/releases/download/v${automations_version}"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  curl -sfL --max-time 60 "$url/checksums.txt" -o "$tmp/checksums.txt"
  curl -sfL --max-time 180 "$url/$asset" -o "$tmp/binary"
  want="$(awk -v a="$asset" '$2 == a { print $1 }' "$tmp/checksums.txt")"
  [ -n "$want" ] || { echo "herdr-automations: no checksum for $asset" >&2; return 1; }
  got="$(sha256 "$tmp/binary")"
  [ "$want" = "$got" ] || { echo "herdr-automations: checksum mismatch for $asset" >&2; return 1; }
  mkdir -p "$bin_dir"
  install -m 755 "$tmp/binary" "$target"
  echo "herdr-automations $automations_version: installed to $target"
}

install_keys() (
  keys="$home/keys.json"
  source="$keys"
  [ -e "$keys" ] || source=/dev/null
  tmp="$(mktemp "$keys.tmp.XXXXXXXX")"
  trap 'rm -f "$tmp"' EXIT
  shipped="$(jq -cn '$ARGS.positional' --args "${orca_layouts[@]}")"
  bound_layouts=("${orca_layouts[@]}")
  for file in "$layouts"/*.json; do
    [ -f "$file" ] || continue
    name="$(basename "$file" .json)"
    case "$name" in orca|orca-a|orca-b|orca-c) continue ;; esac
    if jq -e '[.. | objects | .content? | objects | .mod] | index("sidebar-nav") != null and index("my-tabs") != null' "$file" >/dev/null 2>&1; then
      bound_layouts+=("$name")
    fi
  done
  jq -en --slurpfile current "$source" --slurpfile defaults "$here/keys.orca.json" --argjson shipped "$shipped" '
    ($defaults[0] | {"cmd-shift-e", "cmd-shift-i"}) as $panel_keys |
    (if $current == [] then {} else $current[0] end) |
    if type != "object" then error("keys.json must contain an object") else . end |
    reduce $ARGS.positional[] as $layout (.;
      .["layout:" + $layout] |= (
        (if $shipped | index($layout) then $defaults[0] else {} end) + (. // {}) + $panel_keys |
        if .["cmd-shift-g"] == "mod.open:gitlab" then del(.["cmd-shift-g"]) else . end
      )
    )
  ' --args "${bound_layouts[@]}" > "$tmp"
  if [ -e "$keys" ]; then
    # Preserve the original formatting if no values changed.
    if jq -e --slurpfile updated "$tmp" '. == $updated[0]' "$keys" >/dev/null; then
      return 0
    fi
    backup="$(mktemp "$keys.bak-$(date +%Y%m%d-%H%M%S)-XXXXXXXX")"
    cp -p "$keys" "$backup"
  fi
  mv "$tmp" "$keys"
)

copy_mod() {
  local dir="$1" name="$2"
  shift 2
  mkdir -p "$mods/$name"
  rsync -a --delete \
    --exclude gpui-kit.d.ts --exclude jsconfig.json \
    "$@" "$dir" "$mods/$name/"
}

for dir in "${mod_dirs[@]}"; do
  name="$(basename "$dir")"
  case "$name" in
    forge-*)
      copy_mod "$dir" "$name" --filter 'P /LICENSE'
      if [ ! -f "$mods/$name/LICENSE" ] || ! cmp -s "$here/vendor/forge.LICENSE" "$mods/$name/LICENSE"; then
        cp "$here/vendor/forge.LICENSE" "$mods/$name/LICENSE"
      fi
      ;;
    *) copy_mod "$dir" "$name" ;;
  esac
done

mkdir -p "$layouts"
for name in "${orca_layouts[@]}"; do
  target="$layouts/$name.json"
  # Do not replace a layout the user might have edited.
  if [ ! -e "$target" ] && [ ! -L "$target" ]; then
    cp "$here/layouts/$name.json" "$target"
  fi
done

install_keys
if [ "$#" -eq 0 ]; then
  ensure_automations_cli
fi

for dir in "${mod_dirs[@]}"; do
  name="$(basename "$dir")"
  herdr-app check "$mods/$name" >/dev/null || { echo "check failed: $name" >&2; exit 1; }
done

echo "installed. switch with: herdr-app do layout.switch '{\"name\":\"orca\"}'"
if [ "$#" -eq 0 ]; then
  echo "the Automations panel needs a scheduler to fire on time:"
  echo "  herdr-automations service install   # launchd/systemd unit, runs when the app is closed"
  echo "  herdr-automations list              # what is scheduled"
fi
