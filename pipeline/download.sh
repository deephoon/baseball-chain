#!/usr/bin/env bash
# OpenBiomechanics dataset-v1 내려받기 (CC BY-NC-SA 4.0)
# 사용: pipeline/download.sh hitting|pitching
set -euo pipefail
motion="${1:-hitting}"
base="https://github.com/drivelineresearch/openbiomechanics/releases/download/dataset-v1"
raw="https://raw.githubusercontent.com/drivelineresearch/openbiomechanics/main"
out="data/raw/${motion}"
mkdir -p "$out"
tables=(landmarks force_plate)
[ "$motion" = "pitching" ] && tables+=(energy_flow forces_moments)
for t in "${tables[@]}"; do
  echo "download ${motion}_${t}.zip"
  curl -fL -o "$out/${t}.zip" "$base/${motion}_${t}.zip"
  unzip -o -q "$out/${t}.zip" -d "$out"
done
dir="baseball_${motion}/data"
curl -fsL -o "$out/metadata.csv" "$raw/$dir/metadata.csv"
curl -fsL -o "$out/poi_metrics.csv" "$raw/$dir/poi/poi_metrics.csv"
echo "done: $out"
