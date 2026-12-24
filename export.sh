#!/usr/bin/env bash
# Copy local mods and Orca layouts back into this repo. Keep vendored mods pinned.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"

for dir in better-sidebar my-tabs my-menu tabs-settled moby-issues; do
  [ -d "$home/mods/$dir" ] || continue
  mkdir -p "$here/mods/$dir"
  rsync -a --delete \
    --exclude gpui-kit.d.ts --exclude jsconfig.json \
    "$home/mods/$dir/" "$here/mods/$dir/"
done

for name in orca orca-a orca-b orca-b1 orca-b2 orca-b3 orca-c; do
  source="$home/layouts/$name.json"
  if [ -f "$source" ]; then
    cp "$source" "$here/layouts/$name.json"
  fi
done
git -C "$here" status --short
