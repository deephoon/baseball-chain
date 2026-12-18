"""OpenBiomechanics full-signal CSV를 시행(trial)별 재생 파일로 바꿉니다.

출력 (pipeline/out/{motion}/):
  trials/{id}.bin   Float32 little-endian, 프레임 순서 x 열 순서
  trials/{id}.json  열 이름, 프레임 수, 이벤트 시각(ms), 단위
  trials.csv        DB trials 테이블 행

시간 기준: 기준 이벤트(타격=contact, 투구=ball release)를 0ms로 둡니다.
사용: python -I pipeline/build.py --motion hitting [--limit 20]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

CONFIG = {
    "hitting": {
        "key": "session_swing",
        "zero_event": "contact_time",
        "events": {"fp_10_time": "front_foot_contact", "fp_100_time": "front_foot_plant", "contact_time": "contact"},
        "window_ms": (-1200, 300),
        "result_col": "exit_velo_mph_x",
        "mass_col": "session_mass_lbs",
        "hand_col": "hitter_side",
    },
    # TODO(pitching): 투구 full_sig의 이벤트 열 이름을 내려받은 파일에서 확인한 뒤 채웁니다.
    "pitching": {
        "key": "session_pitch",
        "zero_event": "BR_time",
        "events": {},
        "window_ms": (-1500, 300),
        "result_col": "pitch_speed_mph",
        "mass_col": "session_mass_kg",
        "hand_col": "p_throws",
    },
}

LBS_TO_KG = 0.45359237
G = 9.81
MOCAP_HZ = 360.0


def body_weight_n(meta_row: pd.Series, mass_col: str) -> float:
    mass = float(meta_row[mass_col])
    kg = mass * LBS_TO_KG if mass_col.endswith("lbs") else mass
    return kg * G


def build(motion: str, raw: Path, out: Path, limit: int | None) -> None:
    cfg = CONFIG[motion]
    key = cfg["key"]
    lm = pd.read_csv(raw / "landmarks.csv")
    fp = pd.read_csv(raw / "force_plate.csv")
    meta = pd.read_csv(raw / "metadata.csv", dtype={"user": str, "session": str}).set_index(key)

    event_cols = list(cfg["events"].keys())
    value_cols = [c for c in lm.columns if c not in {key, "time", *event_cols}]
    force_cols = [c for c in fp.columns if c.endswith(("_x", "_y", "_z")) and "force" in c]

    (out / "trials").mkdir(parents=True, exist_ok=True)
    rows = []
    trial_ids = lm[key].unique()[:limit] if limit else lm[key].unique()
    lm_groups = lm.groupby(key)
    fp_groups = fp.groupby(key)

    for tid in trial_ids:
        g = lm_groups.get_group(tid).sort_values("time")
        zero = g[cfg["zero_event"]].iloc[0]
        status = "ok"
        if pd.isna(zero):
            continue  # 기준 이벤트가 없으면 정렬할 수 없습니다.
        t_ms = (g["time"].to_numpy() - zero) * 1000.0
        lo, hi = cfg["window_ms"]
        mask = (t_ms >= lo) & (t_ms <= hi)
        t_ms = t_ms[mask]
        frames = g.loc[mask, value_cols].to_numpy(dtype=np.float32)

        cols = ["t_ms", *value_cols]
        data = [t_ms.astype(np.float32)[:, None], frames]

        has_force = tid in fp_groups.groups
        if has_force and tid in meta.index:
            f = fp_groups.get_group(tid).sort_values("time")
            bw = body_weight_n(meta.loc[tid], cfg["mass_col"])
            f_ms = (f["time"].to_numpy() - zero) * 1000.0
            # 1,080Hz 힘을 360Hz 관절 프레임 시각에 맞춥니다 (선형 보간, BW 단위).
            for c in force_cols:
                data.append((np.interp(t_ms, f_ms, f[c].to_numpy()) / bw).astype(np.float32)[:, None])
                cols.append(f"{c}_bw")
        else:
            has_force = False
            status = "partial"

        matrix = np.hstack(data).astype("<f4")
        if np.isnan(matrix).any():
            status = "partial"
        matrix.tofile(out / "trials" / f"{tid}.bin")

        events = {
            name: round(float((g[col].iloc[0] - zero) * 1000.0), 2)
            for col, name in cfg["events"].items()
            if not pd.isna(g[col].iloc[0])
        }
        header = {
            "id": str(tid),
            "motion": motion,
            "columns": cols,
            "frames": int(matrix.shape[0]),
            "sample_hz": MOCAP_HZ,
            "events_ms": events,
            "units": {"position": "m", "force": "BW", "time": "ms"},
            "license": "OpenBiomechanics Project, CC BY-NC-SA 4.0",
        }
        (out / "trials" / f"{tid}.json").write_text(json.dumps(header, ensure_ascii=False))

        m = meta.loc[tid] if tid in meta.index else None
        rows.append(
            {
                "id": str(tid),
                "athlete_id": str(m["user"]) if m is not None else None,
                "motion_type": "swing" if motion == "hitting" else "pitch",
                "result_mph": None if m is None or pd.isna(m.get(cfg["result_col"])) else float(m[cfg["result_col"]]),
                "events": json.dumps(events),
                "has_force": has_force,
                "quality_status": status,
                "file_path": f"trials/{tid}",
                "frame_count": int(matrix.shape[0]),
                "sample_hz": MOCAP_HZ,
            }
        )

    pd.DataFrame(rows).to_csv(out / "trials.csv", index=False)
    print(f"{motion}: {len(rows)} trials -> {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--motion", choices=CONFIG.keys(), default="hitting")
    ap.add_argument("--raw", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--limit", type=int)
    a = ap.parse_args()
    raw = a.raw or Path("data/raw") / a.motion
    out = a.out or Path("pipeline/out") / a.motion
    build(a.motion, raw, out, a.limit)
