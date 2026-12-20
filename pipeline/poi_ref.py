"""OBP 타격 POI 배트 지표 → 앱 기준표(public/data/bat-ref.json).

배트 지표 정의(OBP baseball_hitting/README.md "Point of Interest"):
  blast_bat_speed_mph_x     접촉 순간 배트 속도, Blast Motion 센서 측정 → 실측
  bat_speed_mph_contact_x   접촉 순간 배트 속도(합성) → 마커 기반 계산으로 봄(README에 측정 방식 없음, 추론)
  attack_angle_contact_x    접촉 순간 수직 어택 앵글, 위로 + → 마커 기반 계산으로 봄(추론)
  exit_velo_mph_x           타구 속도 → 실측(측정 장비는 README에 없음)
hand_speed_mag_max_x는 README 단위가 deg/sec로 적혀 있어 의미가 불분명하므로 싣지 않음.

확인: sweet_spot 궤적(360 Hz)으로 접촉 순간 어택 앵글을 다시 계산해 POI 값과 비교(중앙 절대 오차 ≤ 3°면 통과).
- 접촉 프레임 앞뒤 중앙 차분(idx-2 → idx+2)은 미통과. 접촉 순간 공에 맞아 궤적이 꺾이기 때문으로 봄(추론)
- 대조 시점은 같은 데이터로 고르고 판정하지 않음: 선수(session) 단위로 A · B 반을 나눠
  A 반에서 격자(구간 끝 -12~+4프레임, 2프레임 간격 × 구간 길이 1·3프레임 = 18개) 중 중앙 오차가 가장 작은 시점을 고르고,
  B 반 중앙 절대 오차로 통과 여부를 판정(select_window, split_players). 결과: bat-ref.json check_attack_angle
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
# 대조 시점 격자: (구간 끝 프레임 − 접촉 idx, 구간 길이). 끝 -12..+4(2칸 간격) 9개 × 길이 1·3
WINDOW_GRID = [(end, span) for end in range(-12, 5, 2) for span in (1, 3)]

# 궤적 1개 = (sweet spot xyz 배열, 접촉 시각에 가장 가까운 프레임 번호)
Track = tuple[np.ndarray, int]


def attack_angle(xyz: np.ndarray, start: int, end: int) -> float:
    """배트 sweet spot이 프레임 start → end 사이에 움직인 방향의 수직 각도(도, 위로 +).

    수평 기준 = 수평면 이동 거리(x, y 합성). 범위를 벗어나면 NaN.
    """
    if start < 0 or end >= len(xyz) or start >= end:
        return float("nan")
    d = xyz[end] - xyz[start]
    return float(np.degrees(np.arctan2(d[2], np.hypot(d[0], d[1]))))


def player_of(session_swing: str) -> str:
    """session_swing("103_1")의 앞부분 = 선수(session)."""
    return str(session_swing).split("_")[0]


def split_players(ids) -> tuple[set[str], set[str]]:
    """선수 단위 A · B 반. 선수 id를 정렬해 번갈아 나눔(같은 선수 스윙은 한쪽에만)."""
    players = sorted({player_of(s) for s in ids})
    a_players = set(players[0::2])
    a = {str(s) for s in ids if player_of(s) in a_players}
    return a, {str(s) for s in ids} - a


def window_errors(tracks: dict[str, Track], poi: dict[str, float], ids, end: int, span: int) -> np.ndarray:
    """ids 스윙마다 |구간(idx+end-span → idx+end) 각도 − POI|. 계산 불가(NaN)는 뺌."""
    err = []
    for sid in ids:
        if sid not in tracks or sid not in poi or pd.isna(poi[sid]):
            continue
        xyz, idx = tracks[sid]
        e = abs(attack_angle(xyz, idx + end - span, idx + end) - poi[sid])
        if not np.isnan(e):
            err.append(e)
    return np.array(err)


def select_window(tracks: dict[str, Track], poi: dict[str, float], ids) -> dict:
    """WINDOW_GRID 중 ids 스윙의 중앙 절대 오차가 가장 작은 시점. 같으면 격자 앞쪽."""
    best = None
    for end, span in WINDOW_GRID:
        err = window_errors(tracks, poi, ids, end, span)
        if not len(err):
            continue
        med = float(np.median(err))
        if best is None or med < best["median_abs_err_deg"]:
            best = {"end": end, "span": span, "median_abs_err_deg": med, "n": int(len(err))}
    if best is None:
        raise ValueError("대조할 스윙이 없음")
    return best


def load_tracks(raw: Path, ids: set[str]) -> dict[str, Track]:
    """landmarks.csv에서 sweet spot 궤적과 접촉 프레임만 읽음."""
    cols = ["session_swing", "time", "sweet_spot_x", "sweet_spot_y", "sweet_spot_z", "contact_time"]
    lm = pd.read_csv(raw / "landmarks.csv", usecols=cols)
    out: dict[str, Track] = {}
    for sid, g in lm.groupby("session_swing"):
        if str(sid) not in ids:
            continue
        g = g.sort_values("time")
        ct = g["contact_time"].iloc[0]
        if pd.isna(ct):
            continue
        idx = int(np.argmin(np.abs(g["time"].to_numpy() - ct)))
        out[str(sid)] = (g[["sweet_spot_x", "sweet_spot_y", "sweet_spot_z"]].to_numpy(), idx)
    return out


def kmh(v) -> float | None:
    # + 0.0: 반올림한 -0.0을 0.0으로(JSON에 -0.0이 나오지 않게)
    return None if pd.isna(v) else round(float(v) * MPH_TO_KMH, 1) + 0.0


def r1(v) -> float | None:
    return None if pd.isna(v) else round(float(v), 1) + 0.0


def r2(v: float) -> float:
    return round(float(v), 2) + 0.0


def check_attack_angle(tracks: dict[str, Track], poi: dict[str, float]) -> dict:
    """A 반에서 시점을 고르고 B 반에서 판정. 접촉 중앙 차분(처음 시도)도 함께 기록."""
    ids = sorted(set(tracks) & set(poi))
    a, b = split_players(ids)
    sel = select_window(tracks, poi, a)
    hold = window_errors(tracks, poi, b, sel["end"], sel["span"])
    central = window_errors(tracks, poi, ids, 2, 4)
    every = window_errors(tracks, poi, ids, sel["end"], sel["span"])
    check = {
        "n": len(every),
        "median_abs_err_deg_central_at_contact": r2(np.median(central)),
        "selection": "players split by sorted session id (alternating) into A/B; window picked on A from "
                     "end offset -12..+4 step 2 x span 1,3 (18 combos); judged on B",
        "aligned_window": f"frames idx{sel['end'] - sel['span']:+d} -> idx{sel['end']:+d} (idx = frame nearest contact_time)",
        "players_a": len({player_of(s) for s in a}),
        "players_b": len({player_of(s) for s in b}),
        "n_a": sel["n"],
        "n_b": len(hold),
        "median_abs_err_deg_a_selected": r2(sel["median_abs_err_deg"]),
        "median_abs_err_deg_b_holdout": r2(np.median(hold)),
        "median_abs_err_deg_aligned": r2(np.median(every)),
        "gate_deg": GATE_MAE_DEG,
    }
    check["pass"] = check["median_abs_err_deg_b_holdout"] <= GATE_MAE_DEG
    return check


def main(raw: Path, trials_csv: Path, out: Path) -> None:
    poi = pd.read_csv(raw / "poi_metrics.csv", dtype={"session_swing": str})
    trials = pd.read_csv(trials_csv, dtype={"id": str})
    # 앱 시행 id = "swing-{session_swing}" (build.py와 같음)
    trials["session_swing"] = trials["id"].str.removeprefix("swing-")
    df = trials.merge(poi, on="session_swing", how="inner")

    tracks = load_tracks(raw, set(df["session_swing"]))
    poi_aa = dict(zip(df["session_swing"], df["attack_angle_contact_x"]))
    check = check_attack_angle(tracks, poi_aa)
    print(f"attack angle recompute: n={check['n']} central={check['median_abs_err_deg_central_at_contact']}° "
          f"window {check['aligned_window']} A={check['median_abs_err_deg_a_selected']}° "
          f"B(holdout)={check['median_abs_err_deg_b_holdout']}° gate≤{GATE_MAE_DEG}° pass={check['pass']}")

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
