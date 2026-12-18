#!/usr/bin/env bash
# OpenBiomechanics dataset-v1 내려받기 (CC BY-NC-SA 4.0)
# 사용: pipeline/download.sh hitting|pitching [--c3d]
#   --c3d: 원시 마커 파일도 받습니다(투구 185MB, 타격 432MB). 머리·손·발 방향 실측에 씁니다.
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
if [ "${2:-}" = "--c3d" ]; then
  echo "download ${motion}_c3d.zip"
  curl -fL -o "$out/c3d.zip" "$base/${motion}_c3d.zip"
  unzip -o -q "$out/c3d.zip" -d "$out"  # → $out/c3d/{user}/*.c3d
fi
dir="baseball_${motion}/data"
curl -fsL -o "$out/metadata.csv" "$raw/$dir/metadata.csv"
curl -fsL -o "$out/poi_metrics.csv" "$raw/$dir/poi/poi_metrics.csv"
echo "done: $out"
