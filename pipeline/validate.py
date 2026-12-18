"""build.py 결과를 원본 CSV와 대조합니다.

검사 항목:
  1. 무작위 시행 N개의 모든 프레임 관절 좌표가 원본과 소수점 3자리까지 같습니다.
  2. 기준 이벤트 시각이 0ms입니다.
  3. 앞발 최대 수직력이 0.5~4 BW 범위에 있습니다.
사용: python -I pipeline/validate.py --motion hitting [--raw DIR] [--out DIR] [--n 3]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

KEYS = {"hitting": ("session_swing", "contact"), "pitching": ("session_pitch", "ball_release")}


def load(out: Path, tid: str) -> tuple[dict, np.ndarray]:
    h = json.loads((out / "trials" / f"{tid}.json").read_text())
    a = np.fromfile(out / "trials" / f"{tid}.bin", "<f4").reshape(h["frames"], len(h["columns"]))
    return h, a


def main(motion: str, raw: Path, out: Path, n: int) -> int:
    key, zero_name = KEYS[motion]
    trials = pd.read_csv(out / "trials.csv", dtype={"id": str})
    lm = pd.read_csv(raw / "landmarks.csv")
    failures = []

    sample = trials[trials.quality_status == "ok"].sample(n, random_state=7)["id"]
    for tid in sample:
        h, a = load(out, tid)
        src = lm[lm[key].astype(str) == h["source_id"]].sort_values("time")
        zero = src[[c for c in src.columns if c.endswith("_time")]].iloc[0]
        cols = [c for c in h["columns"] if c in src.columns and c != "time"]
        t_src = (src["time"].to_numpy() - zero.get("contact_time", zero.get("BR_time"))) * 1000.0
        idx = np.searchsorted(t_src, a[:, 0] - 1e-3)
        diff = np.nanmax(np.abs(src[cols].to_numpy()[idx] - a[:, [h["columns"].index(c) for c in cols]]))
        if diff > 1e-3:
            failures.append(f"{tid}: 좌표 최대 오차 {diff:.5f}")
        if abs(h["events_ms"].get(zero_name, 1)) > 1e-6:
            failures.append(f"{tid}: 기준 이벤트가 0ms가 아닙니다")

    for tid in trials[trials.has_force]["id"]:
        h, a = load(out, tid)
        if "lead_force_z_bw" not in h["columns"]:
            continue
        peak = np.nanmax(a[:, h["columns"].index("lead_force_z_bw")])
        if not 0.5 <= peak <= 4.0:
            failures.append(f"{tid}: 앞발 최대 수직력 {peak:.2f} BW (범위 밖)")

    print(f"{motion}: 좌표 대조 {len(sample)}개, 힘 범위 {int(trials.has_force.sum())}개 검사")
    for f in failures:
        print("  FAIL", f)
    print("  결과:", "통과" if not failures else f"{len(failures)}건 확인 필요")
    return 0 if not failures else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--motion", choices=KEYS.keys(), default="hitting")
    ap.add_argument("--raw", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--n", type=int, default=3)
    a = ap.parse_args()
    sys.exit(main(a.motion, a.raw or Path("data/raw") / a.motion, a.out or Path("pipeline/out") / a.motion, a.n))
