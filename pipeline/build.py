"""OpenBiomechanics full-signal CSV를 시행(trial)별 재생 파일로 바꿉니다.

출력 (pipeline/out/{motion}/):
  trials/{id}.bin   Float32 little-endian, [프레임 x 열] 행 우선
  trials/{id}.json  열 이름, 분절 정의, 이벤트 시각(ms), 단위, 근거 라벨
  trials.csv        DB trials 테이블 행

시간 기준: 기준 이벤트(타격=contact, 투구=ball release)를 0ms로 둡니다.
사용: python -I pipeline/build.py --motion hitting|pitching [--limit 20]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

LBS_TO_KG = 0.45359237
G = 9.81
MOCAP_HZ = 360.0

# de Leva (1996) 남성 분절 질량비. 분절 질량중심은 두 관절의 중점으로 근사합니다(추정).
MASS_FRACTION = {
    "pelvis": 0.1117,
    "torso": 0.3229,
    "upper_arm": 0.0271,
    "forearm": 0.0162,
    "hand": 0.0061,
    "thigh": 0.1416,
    "shank": 0.0433,
}


def hitting_joints(side: str) -> dict[str, str]:
    """타격: 우타자는 왼쪽이 앞(lead)입니다."""
    lead, rear = ("l", "r") if side == "R" else ("r", "l")
    full = {"l": "left", "r": "right"}
    return {
        "lead_hip": f"{full[lead]}_hip", "rear_hip": f"{full[rear]}_hip",
        "lead_knee": f"{lead}kjc", "rear_knee": f"{rear}kjc",
        "lead_ankle": f"{lead}ajc", "rear_ankle": f"{rear}ajc",
        "lead_shoulder": f"{lead}sjc", "rear_shoulder": f"{rear}sjc",
        "lead_elbow": f"{lead}ejc", "rear_elbow": f"{rear}ejc",
        "lead_wrist": f"{lead}wjc", "rear_wrist": f"{rear}wjc",
        "lead_hand": f"{lead}hjc", "rear_hand": f"{rear}hjc",
        "thorax_prox": "thorax_prox", "thorax_dist": "thorax_dist", "thorax_ap": "thorax_ap",
        "com": "centerofmass", "bat_handle": "blast_hand", "bat_sweet_spot": "sweet_spot",
    }


PITCHING_JOINTS = {
    "lead_hip": "lead_hip", "rear_hip": "rear_hip",
    "lead_knee": "lead_knee_jc", "rear_knee": "rear_knee_jc",
    "lead_ankle": "lead_ankle_jc", "rear_ankle": "rear_ankle_jc",
    # 투구는 팔을 throw(던지는 팔)와 glove(글러브 팔)로 나눕니다.
    "throw_shoulder": "shoulder_jc", "glove_shoulder": "glove_shoulder_jc",
    "throw_elbow": "elbow_jc", "glove_elbow": "glove_elbow_jc",
    "throw_wrist": "wrist_jc", "glove_wrist": "glove_wrist_jc",
    "throw_hand": "hand_jc", "glove_hand": "glove_hand_jc",
    "thorax_prox": "thorax_prox", "thorax_dist": "thorax_dist", "thorax_ap": "thorax_ap",
    "com": "centerofmass",
}


def segments(motion: str) -> list[dict]:
    a, b = ("lead", "rear") if motion == "hitting" else ("throw", "glove")
    segs = [
        {"name": "pelvis", "mesh": "pelvis", "from": "rear_hip", "to": "lead_hip"},
        {"name": "torso", "mesh": "torso", "from": "thorax_prox", "to": "thorax_dist"},
    ]
    for leg in ("lead", "rear"):
        segs += [
            {"name": f"thigh_{leg}", "mesh": "thigh", "from": f"{leg}_hip", "to": f"{leg}_knee"},
            {"name": f"shank_{leg}", "mesh": "shank", "from": f"{leg}_knee", "to": f"{leg}_ankle"},
        ]
    for arm in (a, b):
        segs += [
            {"name": f"upper_arm_{arm}", "mesh": "upper_arm", "from": f"{arm}_shoulder", "to": f"{arm}_elbow"},
            {"name": f"forearm_{arm}", "mesh": "forearm", "from": f"{arm}_elbow", "to": f"{arm}_wrist"},
            {"name": f"hand_{arm}", "mesh": "hand", "from": f"{arm}_wrist", "to": f"{arm}_hand"},
        ]
    if motion == "hitting":
        segs.append({"name": "bat", "mesh": "bat", "from": "bat_handle", "to": "bat_sweet_spot"})
    return segs


CONFIG = {
    "hitting": {
        "key": "session_swing",
        "motion_type": "swing",
        "zero_event": "contact_time",
        "events": {"fp_10_time": "front_foot_contact", "fp_100_time": "front_foot_plant", "contact_time": "contact"},
        "window_ms": (-1200, 300),
        "result_col": "exit_velo_mph_x",
        "side_col": "hitter_side",
        "extra_tables": [],
    },
    "pitching": {
        "key": "session_pitch",
        "motion_type": "pitch",
        "zero_event": "BR_time",
        "events": {
            "pkh_time": "peak_knee_height", "fp_10_time": "foot_contact", "fp_100_time": "foot_plant",
            "MER_time": "max_external_rotation", "BR_time": "ball_release", "MIR_time": "max_internal_rotation",
        },
        "window_ms": (-1500, 300),
        "result_col": "pitch_speed_mph",
        "side_col": None,
        "extra_tables": ["energy_flow"],
    },
}


def mass_kg(meta_row: pd.Series) -> float:
    if "session_mass_kg" in meta_row:
        return float(meta_row["session_mass_kg"])
    return float(meta_row["session_mass_lbs"]) * LBS_TO_KG


def segment_energy(g: pd.DataFrame, joints: dict[str, str], segs: list[dict], kg: float) -> dict[str, np.ndarray]:
    """분절 병진 운동에너지 (J, 추정). 회전 에너지는 포함하지 않습니다."""
    out = {}
    for s in segs:
        frac = MASS_FRACTION.get(s["mesh"])
        if frac is None:
            continue
        p0 = g[[f"{joints[s['from']]}_{c}" for c in "xyz"]].to_numpy()
        p1 = g[[f"{joints[s['to']]}_{c}" for c in "xyz"]].to_numpy()
        mid = (p0 + p1) / 2.0
        v = np.gradient(mid, 1.0 / MOCAP_HZ, axis=0)
        out[f"ke_{s['name']}"] = 0.5 * frac * kg * (v**2).sum(axis=1)
    return out


def build(motion: str, raw: Path, out: Path, limit: int | None) -> None:
    cfg = CONFIG[motion]
    key = cfg["key"]
    lm = pd.read_csv(raw / "landmarks.csv")
    fp = pd.read_csv(raw / "force_plate.csv")
    extras = {t: pd.read_csv(raw / f"{t}.csv").groupby(key) for t in cfg["extra_tables"]}
    meta = pd.read_csv(raw / "metadata.csv", dtype={"user": str, "session": str}).set_index(key)
    poi = pd.read_csv(raw / "poi_metrics.csv").set_index(key) if (raw / "poi_metrics.csv").exists() else None

    event_cols = list(cfg["events"].keys())
    skip = {key, "time", *event_cols}
    force_cols = [c for c in fp.columns if "force" in c and c.endswith(("_x", "_y", "_z"))]
    segs = segments(motion)

    (out / "trials").mkdir(parents=True, exist_ok=True)
    rows = []
    ids = lm[key].unique()
    ids = ids[:limit] if limit else ids
    lm_g, fp_g = lm.groupby(key), fp.groupby(key)
    skipped = 0

    for tid in ids:
        g = lm_g.get_group(tid).sort_values("time").reset_index(drop=True)
        zero = g[cfg["zero_event"]].iloc[0]
        if pd.isna(zero) or tid not in meta.index:
            skipped += 1
            continue
        m = meta.loc[tid]
        kg = mass_kg(m)
        bw = kg * G
        if motion == "hitting":
            side = str(m[cfg["side_col"]])
            joints = hitting_joints(side)
        else:
            side = str(poi.loc[tid, "p_throws"]) if poi is not None and "p_throws" in poi.columns else "R"
            joints = PITCHING_JOINTS

        t_all = (g["time"].to_numpy() - zero) * 1000.0
        lo, hi = cfg["window_ms"]
        mask = (t_all >= lo) & (t_all <= hi)
        t_ms = t_all[mask]

        cols = ["t_ms"]
        data = [t_ms]
        value_cols = [c for c in g.columns if c not in skip]
        cols += value_cols
        data += [g.loc[mask, c].to_numpy() for c in value_cols]

        # 분절 운동에너지 (추정): 창을 자르기 전에 미분해 경계 오차를 줄입니다.
        for name, arr in segment_energy(g, joints, segs, kg).items():
            cols.append(name)
            data.append(arr[mask])

        has_force = tid in fp_g.groups
        status = "ok"
        if has_force:
            f = fp_g.get_group(tid).sort_values("time")
            f_ms = (f["time"].to_numpy() - zero) * 1000.0
            # 1,080Hz 힘을 360Hz 프레임 시각에 맞춥니다 (선형 보간, 체중 단위 BW).
            lead_peak = f["lead_force_z"].max() / bw
            if lead_peak < 0.5:
                # 앞발이 힘판 밖에 착지한 시행입니다. 힘 데이터를 쓰지 않습니다.
                has_force = False
                status = "partial"
            else:
                for c in force_cols:
                    cols.append(f"{c}_bw")
                    data.append(np.interp(t_ms, f_ms, f[c].to_numpy()) / bw)
        else:
            status = "partial"

        has_energy = False
        for t, grp in extras.items():
            if tid not in grp.groups:
                status = "partial"
                continue
            e = grp.get_group(tid).sort_values("time").reset_index(drop=True)
            e_cols = [c for c in e.columns if c not in skip]
            e_ms = (e["time"].to_numpy() - zero) * 1000.0
            for c in e_cols:
                cols.append(c)
                data.append(np.interp(t_ms, e_ms, e[c].to_numpy()))
            has_energy = True

        matrix = np.column_stack(data).astype("<f4")
        # 위치·힘에 결측이 있으면 partial입니다. 에너지 흐름은 경계 몇 프레임의 결측을 허용합니다.
        core = [i for i, c in enumerate(cols) if i > 0 and not c.endswith(("_stp", "_jfp", "_generated", "_pwr"))]
        energy = [i for i, c in enumerate(cols) if c.endswith(("_stp", "_jfp", "_generated", "_pwr"))]
        if np.isnan(matrix[:, core]).any():
            status = "partial"
        if energy and np.isnan(matrix[:, energy]).mean() > 0.05:
            status = "partial"
        uid = f"{cfg['motion_type']}-{tid}"  # 종목 간 원본 ID 충돌을 막습니다.
        matrix.tofile(out / "trials" / f"{uid}.bin")

        events = {
            name: round(float((g[col].iloc[0] - zero) * 1000.0), 2)
            for col, name in cfg["events"].items()
            if not pd.isna(g[col].iloc[0])
        }
        header = {
            "id": uid,
            "source_id": str(tid),
            "motion": cfg["motion_type"],
            "handedness": side,
            "columns": cols,
            "frames": int(matrix.shape[0]),
            "sample_hz": MOCAP_HZ,
            "events_ms": events,
            "joints": joints,
            "segments": segs,
            "units": {"position": "m", "force": "BW", "time": "ms", "ke": "J", "energy_flow": "W (원본 문서 미기재, 확인 필요)"},
            "evidence": {"position": "measured", "force": "measured", "ke": "estimated", "energy_flow": "computed"},
            "body_mass_kg": round(kg, 2),
            "license": "OpenBiomechanics Project (Driveline Baseball), CC BY-NC-SA 4.0",
        }
        (out / "trials" / f"{uid}.json").write_text(json.dumps(header, ensure_ascii=False))

        result = m.get(cfg["result_col"])
        rows.append({
            "id": uid,
            "athlete_id": f"obp-{m['user']}",
            "handedness": side,
            "motion_type": cfg["motion_type"],
            "result_mph": None if pd.isna(result) else float(result),
            "level": m.get("playing_level", m.get("highest_playing_level")),
            "height_in": float(m["session_height_in"]) if "session_height_in" in m else round(float(m["session_height_m"]) / 0.0254, 1),
            "mass_lbs": round(kg / LBS_TO_KG, 1),
            "events": json.dumps(events),
            "has_force": has_force,
            "has_energy": has_energy,
            "quality_status": status,
            "file_path": f"{cfg['motion_type']}/{uid}",
            "frame_count": int(matrix.shape[0]),
            "sample_hz": MOCAP_HZ,
        })

    trials = pd.DataFrame(rows)
    trials.to_csv(out / "trials.csv", index=False)
    athletes = (
        trials.sort_values("result_mph", ascending=False)
        .groupby("athlete_id")
        .agg(level=("level", "first"), height_in=("height_in", "median"), mass_lbs=("mass_lbs", "median"),
             best_trial_id=("id", "first"), trial_count=("id", "size"))
        .reset_index()
        .rename(columns={"athlete_id": "id"})
    )
    athletes.to_csv(out / "athletes.csv", index=False)
    print(f"{motion}: {len(rows)} trials written, {skipped} skipped -> {out}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--motion", choices=CONFIG.keys(), default="hitting")
    ap.add_argument("--raw", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--limit", type=int)
    a = ap.parse_args()
    build(a.motion, a.raw or Path("data/raw") / a.motion, a.out or Path("pipeline/out") / a.motion, a.limit)
