#!/usr/bin/env bash
# Build the UK (and Ireland) map as one PMTiles file with Planetiler (OpenMapTiles schema, same as OpenFreeMap),
# keeping only the layers src/client/map/style.ts draws and English names.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p build/sources
VER=0.11.2
[ -f build/planetiler.jar ] || curl -fsSL --retry 3 -o build/planetiler.jar "https://github.com/onthegomap/planetiler/releases/download/v${VER}/planetiler.jar"

# OpenStreetMap extract of Britain and Ireland: Geofabrik, or the openstreetmap.fr mirror (UK + Ireland, merged).
PBF=build/sources/isles.osm.pbf
if [ ! -s "$PBF" ]; then
  if ! curl -fL --retry 4 --retry-delay 20 --connect-timeout 30 -o "$PBF" https://download.geofabrik.de/europe/britain-and-ireland-latest.osm.pbf; then
    echo "Geofabrik unreachable, using download.openstreetmap.fr"
    sudo apt-get install -y -q osmium-tool >/dev/null
    curl -fL --retry 4 -o build/sources/uk.osm.pbf https://download.openstreetmap.fr/extracts/europe/united_kingdom-latest.osm.pbf
    curl -fL --retry 4 -o build/sources/ie.osm.pbf https://download.openstreetmap.fr/extracts/europe/ireland-latest.osm.pbf
    osmium merge build/sources/uk.osm.pbf build/sources/ie.osm.pbf -o "$PBF" --overwrite
  fi
fi
ls -la "$PBF"
[ "${1:-}" = download ] && exit 0

java -Xmx10g -jar build/planetiler.jar \
  --osm_path="$PBF" --download --bounds=-10.8,49.8,1.9,60.95 \
  --download_dir=build/sources --tmpdir=build/tmp \
  --only_layers=water,waterway,landcover,landuse,park,building,transportation,transportation_name,water_name,place \
  --languages=en \
  --output=build/full.mbtiles --force
ls -la build/full.mbtiles

# Keep only what the app's map style draws (much smaller), then pack as PMTiles.
node tools/tiles/slim.mjs build/full.mbtiles build/slim.mbtiles
rm -f build/full.mbtiles
if [ ! -x build/pmtiles ]; then
  url="$(curl -fsSL https://api.github.com/repos/protomaps/go-pmtiles/releases/latest | jq -r '.assets[].browser_download_url | select(test("Linux_x86_64.tar.gz$"))')"
  curl -fsSL --retry 3 "$url" | tar -xz -C build pmtiles
fi
build/pmtiles convert build/slim.mbtiles build/uk.pmtiles
ls -la build/uk.pmtiles
