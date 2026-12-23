#!/usr/bin/env bash
# Copy this repo into the Herdr app home and make sure the CLI the Automations
# panel shells out to is present. Safe to run twice.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
mods="$home/mods"
layouts="$home/layouts"
bin_dir="${HERDR_AUTOMATIONS_BIN_DIR:-$HOME/.local/bin}"
automations_version="${HERDR_AUTOMATIONS_VERSION:-0.15.0}"

[ -d "$mods" ] || { echo "no Herdr app home at $home" >&2; exit 1; }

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

for dir in "$here"/mods/*/; do
  name="$(basename "$dir")"
  mkdir -p "$mods/$name"
  rsync -a --delete \
    --exclude gpui-kit.d.ts --exclude jsconfig.json \
    "$dir" "$mods/$name/"
done

cp "$here/layouts/orca.json" "$layouts/orca.json"

# The layout section only: an upstream global block would take common chords.
if [ -f "$here/keys.orca.json" ]; then
  cp "$home/keys.json" "$home/keys.json.bak-$(date +%Y%m%d-%H%M%S)"
  jq --slurpfile k "$here/keys.orca.json" '.["layout:orca"] = $k[0]' \
    "$home/keys.json" > "$home/keys.json.tmp"
  mv "$home/keys.json.tmp" "$home/keys.json"
fi

ensure_automations_cli

for name in $(ls "$here/mods"); do
  herdr-app check "$mods/$name" >/dev/null || { echo "check failed: $name" >&2; exit 1; }
done

echo "installed. switch with: herdr-app do layout.switch '{\"name\":\"orca\"}'"
echo "the Automations panel needs a scheduler to fire on time:"
echo "  herdr-automations service install   # launchd/systemd unit, runs when the app is closed"
echo "  herdr-automations list              # what is scheduled"
