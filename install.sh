#!/usr/bin/env bash
# Copy this repo into the Herdr app home. Safe to run twice.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
mods="$home/mods"
layouts="$home/layouts"

[ -d "$mods" ] || { echo "no Herdr app home at $home" >&2; exit 1; }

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

for name in $(ls "$here/mods"); do
  herdr-app check "$mods/$name" >/dev/null || { echo "check failed: $name" >&2; exit 1; }
done

echo "installed. switch with: herdr-app do layout.switch '{\"name\":\"orca\"}'"
