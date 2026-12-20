#!/usr/bin/env bash
# Rebuild census-keyed district boundaries for the demo map (raw downloads must already exist).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
R="$ROOT/Demo/raw/boundaries"
P="$ROOT/Demo/pipeline"
LK="$ROOT/data/processed/census2026_district_lookup.csv"
XW="$ROOT/data/processed/census2026_soato_crosswalk_draft.csv"
mkdir -p "$P/out" "$ROOT/Demo/app/data"
cd "$ROOT"  # comma-joined list below uses relative paths (Git Bash does not convert paths inside it)
RO="Demo/raw/boundaries/osm"
python -I -X utf8 "$P/step1_match_gb.py" "$R/geoboundaries/geoBoundaries-UZB-ADM2.geojson" \
  "$R/geoboundaries/geoBoundaries-UZB-ADM1.geojson" "$LK" "$P/out/gb_match_raw.csv"
SIMPLIFY_TOL=0.001 python -I -X utf8 "$P/step2_build.py" "$R/geoboundaries/geoBoundaries-UZB-ADM2.geojson" \
  "$P/out/gb_match_raw.csv" "$RO/osm_patch_geom.json,$RO/osm_patch_geom2.json,$RO/osm_city_geom.json" \
  "$LK" "$XW" "$P/out/boundary_match.csv" "$ROOT/Demo/app/data"
python -I -X utf8 "$P/step3_validate.py" "$ROOT/Demo/app/data" "$LK" "$R/geoboundaries/geoBoundaries-UZB-ADM1.geojson"
