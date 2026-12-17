#!/usr/bin/env bash
# Build the UK (and Ireland) map as one PMTiles file with Planetiler (OpenMapTiles schema, same as OpenFreeMap),
# keeping only the layers src/client/map/style.ts draws and English names.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p build
VER=0.11.2
[ -f build/planetiler.jar ] || curl -fsSL -o build/planetiler.jar "https://github.com/onthegomap/planetiler/releases/download/v${VER}/planetiler.jar"
java -Xmx10g -jar build/planetiler.jar \
  --download --area="${AREA:-britain-and-ireland}" \
  --download_dir=build/sources --tmpdir=build/tmp \
  --only_layers=water,waterway,landcover,landuse,park,building,transportation,transportation_name,water_name,place \
  --languages=en \
  --output=build/uk.pmtiles --force
ls -la build/uk.pmtiles
