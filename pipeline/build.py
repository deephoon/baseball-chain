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
import re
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


# 관절 각도·각속도 표에서 재생 파일에 넣는 열. 표가 없으면 건너뜀(이전 파일과 같은 열 구성).
# 축 의미는 POI 값과 대조해 확인: 투구 x = 굽힘·앞 숙임, y = 옆 기울기, z = 회전·외회전(pipeline/coach/catalog.py 참고).
JOINT_COLUMNS = {
    "pitching": {
        "joint_angles": ["pelvis_angle_z", "torso_angle_z", "torso_pelvis_angle_z", "lead_knee_angle_x",
                         "torso_angle_x", "torso_angle_y", "shoulder_angle_z", "elbow_angle_x"],
        "joint_velos": ["pelvis_velo_z", "torso_velo_z", "lead_knee_velo_x", "shoulder_velo_z", "elbow_velo_x"],
    },
    "hitting": {
        "joint_angles": ["pelvis_angle_z", "torso_angle_z", "torso_pelvis_angle_z", "lead_knee_angle_x",
                         "torso_angle_x", "torso_angle_y"],
        "joint_velos": ["pelvis_angular_velocity_z", "torso_angular_velocity_z", "lead_knee_angular_velocity_x"],
    },
}
JOINT_LABELS = {
    "pelvis_angle_z": "골반 회전", "torso_angle_z": "몸통 회전", "torso_pelvis_angle_z": "골반-몸통 분리",
    "lead_knee_angle_x": "앞무릎 굽힘", "torso_angle_x": "몸통 앞뒤 기울기(x)", "torso_angle_y": "몸통 옆 기울기(y)",
    "shoulder_angle_z": "어깨 외회전", "elbow_angle_x": "팔꿈치 굽힘",
    "pelvis_velo_z": "골반 회전 속도", "torso_velo_z": "몸통 회전 속도", "lead_knee_velo_x": "앞무릎 펴는 속도",
    "shoulder_velo_z": "어깨 내회전 속도", "elbow_velo_x": "팔꿈치 펴는 속도",
    "pelvis_angular_velocity_z": "골반 회전 속도", "torso_angular_velocity_z": "몸통 회전 속도",
    "lead_knee_angular_velocity_x": "앞무릎 각속도(x)",
    "bat_vertical_angle": "배트 수직 각도(+ = 헤드가 손보다 높음)",
    "bat_horizontal_angle": "배트 수평 방향(0 = 투수 쪽, + = 당기는 쪽)",
}


GROUP_UNITS = {"joint_angle": "deg", "joint_velo": "deg/s", "bat_angle": "deg"}
GROUP_EVIDENCE = {"joint_angle": "computed", "joint_velo": "computed", "bat_angle": "computed"}


def bat_angles(g: pd.DataFrame, side: str) -> dict[str, np.ndarray]:
    """손잡이(blast_hand) → 스윗스폿 벡터의 각도(deg). 좌타는 y를 뒤집어 + = 당기는 쪽으로 맞춤."""
    v = g[[f"sweet_spot_{c}" for c in "xyz"]].to_numpy() - g[[f"blast_hand_{c}" for c in "xyz"]].to_numpy()
    vy = v[:, 1] * (-1.0 if side == "L" else 1.0)
    return {
        "bat_vertical_angle": np.degrees(np.arctan2(v[:, 2], np.hypot(v[:, 0], v[:, 1]))),
        "bat_horizontal_angle": np.degrees(np.arctan2(vy, v[:, 0])),
    }


# 원시 마커(C3D)에서 추가로 쓰는 마커입니다. 모두 실측입니다.
# 머리 4점, 척추·흉골 4점, 골반 4점, 발 8점, 손 6점, 어깨(견봉) 2점.
MARKERS = [
    "LFHD", "RFHD", "LBHD", "RBHD",
    "C7", "T10", "CLAV", "STRN",
    "LASI", "RASI", "LPSI", "RPSI",
    "LHEE", "LTOE", "LANK", "LMANK", "RHEE", "RTOE", "RANK", "RMANK",
    "LWRA", "LWRB", "LFIN", "RWRA", "RWRB", "RFIN",
    "LSHO", "RSHO",
]


def c3d_index(raw: Path) -> dict[str, Path]:
    """raw/c3d 아래 C3D 파일을 파일 이름으로 찾을 수 있게 모읍니다. 정적 모델 파일은 뺍니다."""
    root = raw / "c3d"
    if not root.exists():
        return {}
    return {p.name: p for p in root.rglob("*.c3d") if not p.name.endswith("_model.c3d")}


def c3d_candidates(index: dict[str, Path], meta_row: pd.Series, result: float | None) -> list[Path]:
    """시행에 맞는 C3D 후보입니다.
    투구: 메타데이터의 filename_new로 바로 찾습니다.
    타격: 메타데이터에 파일 이름이 없습니다. 파일 이름 규칙(USER_SESSION_HEIGHT_WEIGHT_SIDE_NUMBER_EV)으로
    같은 선수·세션 파일을 모으고, 타구 속도(EV×10)가 같은 파일을 앞에 둡니다. 최종 확인은 프레임 수로 합니다."""
    name = meta_row.get("filename_new")
    if isinstance(name, str):
        return [index[name]] if name in index else []
    user, session = str(meta_row["user"]), str(meta_row["session"])
    same = [p for n, p in index.items() if n.split("_")[:2] == [user, session]]
    if result is not None and not pd.isna(result):
        ev = f"{round(float(result) * 10):d}"
        same.sort(key=lambda p: p.stem.split("_")[-1] != ev)
    return same


def marker_label(raw: str) -> str:
    """C3D 마커 라벨 정규화. 일부 파일(예: 투구 1759)의 'Skeleton_001_' 같은 모델 접두어 제거"""
    return re.sub(r"^[A-Za-z]+_\d+_", "", str(raw).strip())


def read_markers(path: Path, n_frames: int) -> dict[str, np.ndarray] | None:
    """C3D 마커 좌표(m)를 읽습니다. 프레임 수가 full-signal과 다르거나 맞는 마커가 하나도 없으면 쓰지 않습니다."""
    import ezc3d  # 선택 의존성: C3D가 있을 때만 필요합니다.

    c = ezc3d.c3d(str(path))
    labels = [marker_label(lb) for lb in c["parameters"]["POINT"]["LABELS"]["value"]]
    unit = c["parameters"]["POINT"]["UNITS"]["value"][0].strip().lower()
    k = 0.001 if unit == "mm" else 1.0
    pts = c["data"]["points"]
    if pts.shape[2] != n_frames:
        return None
    out = {}
    for m in MARKERS:
        if m not in labels:
            continue
        xyz = pts[:3, labels.index(m), :].T * k
        xyz[np.all(xyz == 0, axis=1)] = np.nan  # 0,0,0은 가려진 프레임입니다.
        out[m] = xyz
    # 맞는 라벨이 없으면 실패로 처리(다음 후보 시도, 누락 집계에 포함)
    return out or None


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


def force_signs(motion: str, side: str) -> dict[str, tuple[float, float, float]]:
    """OBP force_plate.csv의 축 부호를 실험실 좌표(마커와 같은 좌표)에 맞추는 배수입니다.

    원본 C3D 힘판 신호(1,080Hz, 판 모서리 좌표로 변환)와 전체 시행을 비교한 결과입니다
    (투구 401, 타격 655 시행, 상관 |r| >= 0.89, 예외 없음).
      투구 앞발 x: 모든 시행에서 부호가 반대입니다 (제동력이 앞으로 표시됨).
      투구 앞발 y: 좌투수만 부호가 반대입니다.
      타격 y (양발): 우타자만 부호가 반대입니다.
    수직(z)과 나머지 축은 그대로 맞습니다. 근거: 질량중심 가속도와 힘의 충격량 비교도 같은 결론입니다.
    """
    one = (1.0, 1.0, 1.0)
    if motion == "pitching":
        return {"rear": one, "lead": (-1.0, -1.0 if side == "L" else 1.0, 1.0)}
    flip_y = (1.0, -1.0, 1.0) if side == "R" else one
    return {"rear": flip_y, "lead": flip_y}


def build(motion: str, raw: Path, out: Path, limit: int | None) -> None:
    cfg = CONFIG[motion]
    key = cfg["key"]
    lm = pd.read_csv(raw / "landmarks.csv")
    fp = pd.read_csv(raw / "force_plate.csv")
    extras = {t: pd.read_csv(raw / f"{t}.csv").groupby(key) for t in cfg["extra_tables"]}
    joint_tables = {
        t: pd.read_csv(raw / f"{t}.csv", usecols=[key, "time", *jc]).groupby(key)
        for t, jc in JOINT_COLUMNS[motion].items() if (raw / f"{t}.csv").exists()
    }
    meta = pd.read_csv(raw / "metadata.csv", dtype={"user": str, "session": str}).set_index(key)
    poi = pd.read_csv(raw / "poi_metrics.csv").set_index(key) if (raw / "poi_metrics.csv").exists() else None

    event_cols = list(cfg["events"].keys())
    skip = {key, "time", *event_cols}
    force_cols = [c for c in fp.columns if "force" in c and c.endswith(("_x", "_y", "_z"))]
    segs = segments(motion)
    c3ds = c3d_index(raw)
    if c3ds:
        print(f"{motion}: C3D {len(c3ds)} files found, adding {len(MARKERS)} markers")
    marker_miss = 0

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

        # 원시 마커(실측): 같은 360Hz, 같은 프레임 순서입니다. 좌표계도 같습니다.
        markers_added: list[str] = []
        if c3ds:
            mk = None
            for path in c3d_candidates(c3ds, m, m.get(cfg["result_col"])):
                mk = read_markers(path, len(g))
                if mk is not None:
                    break
            if mk is None:
                marker_miss += 1
            else:
                for name, xyz in mk.items():
                    for i, ax in enumerate("xyz"):
                        cols.append(f"mk_{name}_{ax}")
                        data.append(xyz[mask, i])
                    markers_added.append(name)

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
                signs = force_signs(motion, side)
                for c in force_cols:
                    plate, axis = c.split("_force_")
                    k = signs.get(plate, (1.0, 1.0, 1.0))["xyz".index(axis)]
                    cols.append(f"{c}_bw")
                    data.append(k * np.interp(t_ms, f_ms, f[c].to_numpy()) / bw)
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

        # 관절 각도·각속도(실측), 배트 각도(계산). 품질 판정(status)에는 넣지 않아 기존 판정 그대로 유지
        groups: dict[str, list[str]] = {}
        for t, grp in joint_tables.items():
            if tid not in grp.groups:
                continue
            j = grp.get_group(tid).sort_values("time")
            j_ms = (j["time"].to_numpy() - zero) * 1000.0
            name = "joint_angle" if t == "joint_angles" else "joint_velo"
            for c in JOINT_COLUMNS[motion][t]:
                cols.append(c)
                data.append(np.interp(t_ms, j_ms, j[c].to_numpy()))
                groups.setdefault(name, []).append(c)
        if motion == "hitting":
            for c, arr in bat_angles(g, side).items():
                cols.append(c)
                data.append(arr[mask])
                groups.setdefault("bat_angle", []).append(c)
        added = {c for v in groups.values() for c in v}

        matrix = np.column_stack(data).astype("<f4")
        # 위치·힘에 결측이 있으면 partial입니다. 에너지 흐름은 경계 몇 프레임의 결측을 허용합니다.
        core = [i for i, c in enumerate(cols) if i > 0 and not c.startswith("mk_") and c not in added
                and not c.endswith(("_stp", "_jfp", "_generated", "_pwr"))]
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
            "markers": markers_added,
            "segments": segs,
            "units": {"position": "m", "force": "BW", "time": "ms", "ke": "J", "energy_flow": "W (원본 문서 미기재, 확인 필요)",
                      **{k: v for k, v in GROUP_UNITS.items() if k in groups}},
            "evidence": {"position": "measured", "force": "measured", "ke": "estimated", "energy_flow": "computed",
                         **{k: v for k, v in GROUP_EVIDENCE.items() if k in groups}},
            # 새 열의 묶음(units·evidence 키)과 한글 이름. 없는 파일은 이전 형식 그대로
            **({"column_groups": groups, "column_labels": {c: JOINT_LABELS[c] for c in added}} if groups else {}),
            "body_mass_kg": round(kg, 2),
            # 힘 부호를 실험실 좌표로 고친 파일입니다. 뷰어는 이 값이 없으면 같은 보정을 직접 합니다.
            "force_signs_fixed": True,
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
    if c3ds:
        print(f"{motion}: markers missing for {marker_miss} trials (no C3D, frame mismatch, or no label match)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--motion", choices=CONFIG.keys(), default="hitting")
    ap.add_argument("--raw", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--limit", type=int)
    a = ap.parse_args()
    build(a.motion, a.raw or Path("data/raw") / a.motion, a.out or Path("pipeline/out") / a.motion, a.limit)
