#!/usr/bin/env bash
# Copy the two map fonts (glyph ranges for Latin text, incl. Welsh and Irish letters) from OpenFreeMap,
# so the map's labels load from our own site too.
set -euo pipefail
out="${1:?usage: fonts.sh <outDir>}"
for font in "Noto Sans Regular" "Noto Sans Bold"; do
  enc="${font// /%20}"
  mkdir -p "$out/$font"
  for r in 0-255 256-511 512-767 768-1023 7680-7935 8192-8447; do
    curl -fsSL --retry 3 -o "$out/$font/$r.pbf" "https://tiles.openfreemap.org/fonts/$enc/$r.pbf"
  done
done
du -sh "$out"
