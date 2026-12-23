#!/usr/bin/env bash
# Copy the Herdr app's live mods back into this repo (the reverse of install.sh).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"

for dir in better-sidebar my-tabs my-menu tabs-settled; do
  mkdir -p "$here/mods/$dir"
  rsync -a --delete \
    --exclude gpui-kit.d.ts --exclude jsconfig.json \
    "$home/mods/$dir/" "$here/mods/$dir/"
done

cp "$home/layouts/orca.json" "$here/layouts/orca.json"
git -C "$here" status --short
