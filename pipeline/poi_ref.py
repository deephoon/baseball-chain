"""OBP 타격 POI 배트 지표 → 앱 기준표(public/data/bat-ref.json).

배트 지표 정의(OBP baseball_hitting/README.md "Point of Interest"):
  blast_bat_speed_mph_x     접촉 순간 배트 속도, Blast Motion 센서 측정 → 실측
  bat_speed_mph_contact_x   접촉 순간 배트 속도(합성) → 마커 기반 계산으로 봄(README에 측정 방식 없음, 추론)
  attack_angle_contact_x    접촉 순간 수직 어택 앵글, 위로 + → 마커 기반 계산으로 봄(추론)
  exit_velo_mph_x           타구 속도 → 실측(측정 장비는 README에 없음)
hand_speed_mag_max_x는 README 단위가 deg/sec로 적혀 있어 의미가 불분명하므로 싣지 않음.

확인: sweet_spot 궤적(360 Hz)으로 접촉 순간 어택 앵글을 다시 계산해 POI 값과 비교(중앙 절대 오차 ≤ 3°면 통과).
- 접촉 프레임 앞뒤 중앙 차분은 중앙 오차 6.9°로 미통과. 접촉 순간 공에 맞아 궤적이 꺾이기 때문으로 봄(추론)
- 접촉 표시 프레임보다 2프레임 앞 1프레임 구간(idx-3 → idx-2) 진행 방향이 POI와 중앙 오차 0.9°로 일치
  (시점 -12~+4프레임 × 구간 1·3프레임, 18개 조합 중 선택. 시험 기록: check_attack_angle)
- 각도가 접촉 근처에서 프레임당 약 3.5° 바뀜 → 영상 추정에서 임팩트 프레임 1개 오차가 수 도 오차가 됨
좌표: +x = 홈 → 마운드, +y = 우타석 쪽, +z = 위 (README "Global Coordinate System").

사용: python -I pipeline/poi_ref.py [--raw data/raw/hitting] [--trials data/out/hitting/trials.csv] [--out public/data/bat-ref.json]
"""
from __future__ import annotations

import argparse
import json
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

MPH_TO_KMH = 1.609344
GATE_MAE_DEG = 3.0


def attack_angle(xyz: np.ndarray, start: int, end: int) -> float:
    """배트 sweet spot이 프레임 start → end 사이에 움직인 방향의 수직 각도(도, 위로 +).

    수평 기준 = 수평면 이동 거리(x, y 합성). 범위를 벗어나면 NaN.
    """
    if start < 0 or end >= len(xyz) or start >= end:
        return float("nan")
    d = xyz[end] - xyz[start]
    return float(np.degrees(np.arctan2(d[2], np.hypot(d[0], d[1]))))


def recompute(raw: Path, ids: set[str]) -> pd.DataFrame:
    """landmarks.csv에서 sweet spot 궤적만 읽어 접촉 순간 어택 앵글 재계산."""
    cols = ["session_swing", "time", "sweet_spot_x", "sweet_spot_y", "sweet_spot_z", "contact_time"]
    lm = pd.read_csv(raw / "landmarks.csv", usecols=cols)
    out = []
    for sid, g in lm.groupby("session_swing"):
        if str(sid) not in ids:
            continue
        g = g.sort_values("time")
        t = g["time"].to_numpy()
        ct = g["contact_time"].iloc[0]
        if pd.isna(ct):
            continue
        idx = int(np.argmin(np.abs(t - ct)))
        xyz = g[["sweet_spot_x", "sweet_spot_y", "sweet_spot_z"]].to_numpy()
        out.append({
            "session_swing": str(sid),
            # 접촉 프레임 앞뒤 2프레임 중앙 차분(처음 시도)
            "aa_central": attack_angle(xyz, idx - 2, idx + 2),
            # 접촉 2프레임 전 1프레임 구간(POI와 맞춘 시점)
            "aa_aligned": attack_angle(xyz, idx - 3, idx - 2),
        })
    return pd.DataFrame(out)


def kmh(v) -> float | None:
    return None if pd.isna(v) else round(float(v) * MPH_TO_KMH, 1)


def r1(v) -> float | None:
    return None if pd.isna(v) else round(float(v), 1)


def main(raw: Path, trials_csv: Path, out: Path) -> None:
    poi = pd.read_csv(raw / "poi_metrics.csv", dtype={"session_swing": str})
    trials = pd.read_csv(trials_csv, dtype={"id": str})
    # 앱 시행 id = "swing-{session_swing}" (build.py와 같음)
    trials["session_swing"] = trials["id"].str.removeprefix("swing-")
    df = trials.merge(poi, on="session_swing", how="inner")

    re = recompute(raw, set(df["session_swing"]))
    chk = df.merge(re, on="session_swing")
    err_c = (chk["aa_central"] - chk["attack_angle_contact_x"]).abs().dropna()
    err_a = (chk["aa_aligned"] - chk["attack_angle_contact_x"]).abs().dropna()
    check = {
        "n": int(len(err_a)),
        "median_abs_err_deg_central_at_contact": round(float(err_c.median()), 2),
        "median_abs_err_deg_aligned": round(float(err_a.median()), 2),
        "aligned_window": "frames idx-3 -> idx-2 (idx = frame nearest contact_time)",
        "aligned_selected_from": "offset -12..+4 frames x span 1,3 frames (18 combos)",
        "gate_deg": GATE_MAE_DEG,
    }
    check["pass"] = check["median_abs_err_deg_aligned"] <= GATE_MAE_DEG
    print(f"attack angle recompute: n={check['n']} median |err| central={check['median_abs_err_deg_central_at_contact']}° "
          f"aligned={check['median_abs_err_deg_aligned']}° gate≤{GATE_MAE_DEG}° pass={check['pass']}")

    rows = [
        {
            "id": r["id"],
            "level": None if pd.isna(r["level"]) else r["level"],
            "hand": r["handedness"],
            "batSensorKmh": kmh(r["blast_bat_speed_mph_x"]),
            "batContactKmh": kmh(r["bat_speed_mph_contact_x"]),
            "attackDeg": r1(r["attack_angle_contact_x"]),
            "exitKmh": kmh(r["exit_velo_mph_x"]),
        }
        for _, r in df.sort_values("id").iterrows()
    ]
    doc = {
        "version": 1,
        "built": date.today().isoformat(),
        "note": "OBP 타격 POI 배트 지표. 속도는 km/h, 각도는 도. batSensor = Blast 센서(실측), "
                "batContact·attack = 모션캡처 마커 기반(계산), exit = 타구 속도(실측).",
        "license": "OpenBiomechanics Project (Driveline Baseball), CC BY-NC-SA 4.0",
        "check_attack_angle": check,
        "swing": rows,
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    print(f"wrote {len(rows)} swings -> {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", type=Path, default=Path("data/raw/hitting"))
    ap.add_argument("--trials", type=Path, default=Path("data/out/hitting/trials.csv"))
    ap.add_argument("--out", type=Path, default=Path("public/data/bat-ref.json"))
    a = ap.parse_args()
    main(a.raw, a.trials, a.out)
