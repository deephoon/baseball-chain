"""합성 데이터로 build.py와 validate.py의 핵심 동작을 검사합니다."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build  # noqa: E402
import validate  # noqa: E402

HZ = 360.0


def make_hitting(raw: Path, lead_peak_bw: float = 2.0) -> None:
    raw.mkdir(parents=True)
    t = np.arange(0, 2.0, 1 / HZ)
    contact = 1.5
    lm = {"session_swing": "1_1", "time": t}
    names = ["lhjc", "left_hip", "lsjc", "lejc", "lkjc", "lajc", "lwjc", "rhjc", "right_hip", "rsjc", "rejc",
             "rkjc", "rajc", "rwjc", "thorax_ap", "thorax_dist", "thorax_prox", "centerofmass", "blast_hand",
             "sweet_spot"]
    for i, n in enumerate(names):
        for j, ax in enumerate("xyz"):
            lm[f"{n}_{ax}"] = np.sin(t * (i + 1)) * 0.1 + j  # 매끄러운 가짜 궤적
    lm.update({"fp_10_time": 1.32, "fp_100_time": 1.34, "contact_time": contact})
    pd.DataFrame(lm).to_csv(raw / "landmarks.csv", index=False)

    tf = np.arange(0, 2.0, 1 / 1080.0)
    mass_lbs = 200.0
    bw = mass_lbs * build.LBS_TO_KG * build.G
    lead_z = np.exp(-((tf - 1.35) ** 2) / 0.002) * lead_peak_bw * bw
    fp = pd.DataFrame({"session_swing": "1_1", "time": tf, "rear_force_x": 0.0, "rear_force_y": 0.0,
                       "rear_force_z": bw - lead_z, "lead_force_x": 0.0, "lead_force_y": 0.0, "lead_force_z": lead_z,
                       "fp_10_time": 1.32, "fp_100_time": 1.34, "contact_time": contact})
    fp.to_csv(raw / "force_plate.csv", index=False)
    pd.DataFrame([{"session_swing": "1_1", "session_mass_lbs": mass_lbs, "session_height_in": 72.0,
                   "highest_playing_level": "college", "hitter_side": "R", "exit_velo_mph_x": 95.0,
                   "user": "000001", "session": "000002"}]).to_csv(raw / "metadata.csv", index=False)


def test_hitting_build_aligns_and_normalizes(tmp_path: Path) -> None:
    raw, out = tmp_path / "raw", tmp_path / "out"
    make_hitting(raw)
    build.build("hitting", raw, out, None)

    trials = pd.read_csv(out / "trials.csv")
    assert trials.loc[0, "id"] == "swing-1_1"
    assert trials.loc[0, "athlete_id"] == "obp-000001"
    assert trials.loc[0, "quality_status"] == "ok"

    h = json.loads((out / "trials" / "swing-1_1.json").read_text())
    a = np.fromfile(out / "trials" / "swing-1_1.bin", "<f4").reshape(h["frames"], len(h["columns"]))
    assert h["events_ms"]["contact"] == 0.0
    assert abs(h["events_ms"]["front_foot_contact"] - (-180.0)) < 1e-6
    assert a[0, 0] >= -1200 and a[-1, 0] <= 300
    peak = a[:, h["columns"].index("lead_force_z_bw")].max()
    assert abs(peak - 2.0) < 0.05
    assert any(c.startswith("ke_") for c in h["columns"])
    assert {s["name"] for s in h["segments"]} >= {"pelvis", "torso", "bat", "thigh_lead"}


def test_off_plate_force_is_dropped(tmp_path: Path) -> None:
    raw, out = tmp_path / "raw", tmp_path / "out"
    make_hitting(raw, lead_peak_bw=0.1)
    build.build("hitting", raw, out, None)
    trials = pd.read_csv(out / "trials.csv")
    assert not trials.loc[0, "has_force"]
    assert trials.loc[0, "quality_status"] == "partial"


def test_validate_passes_on_build_output(tmp_path: Path) -> None:
    raw, out = tmp_path / "raw", tmp_path / "out"
    make_hitting(raw)
    build.build("hitting", raw, out, None)
    assert validate.main("hitting", raw, out, 1) == 0


def test_force_signs_match_lab_frame() -> None:
    # 원본 C3D 힘판과 비교해 찾은 부호 규칙입니다 (투구 401, 타격 655 시행 전수).
    assert build.force_signs("pitching", "R") == {"rear": (1, 1, 1), "lead": (-1, 1, 1)}
    assert build.force_signs("pitching", "L") == {"rear": (1, 1, 1), "lead": (-1, -1, 1)}
    assert build.force_signs("hitting", "R") == {"rear": (1, -1, 1), "lead": (1, -1, 1)}
    assert build.force_signs("hitting", "L") == {"rear": (1, 1, 1), "lead": (1, 1, 1)}


def test_build_applies_force_signs(tmp_path: Path) -> None:
    raw, out = tmp_path / "raw", tmp_path / "out"
    make_hitting(raw)
    fp = pd.read_csv(raw / "force_plate.csv")
    fp["lead_force_y"] = 100.0  # 우타자: y 부호가 바뀌어야 합니다.
    fp.to_csv(raw / "force_plate.csv", index=False)
    build.build("hitting", raw, out, None)
    h = json.loads((out / "trials" / "swing-1_1.json").read_text())
    a = np.fromfile(out / "trials" / "swing-1_1.bin", dtype="<f4").reshape(-1, len(h["columns"]))
    assert h["force_signs_fixed"] is True
    assert (a[:, h["columns"].index("lead_force_y_bw")] < 0).all()


def test_marker_label_strips_model_prefix() -> None:
    # 투구 1759 C3D 3개는 'Skeleton_001_' 접두어가 붙어 마커 28개가 모두 걸러졌음
    assert build.marker_label("Skeleton_001_LSHO") == "LSHO"
    assert build.marker_label(" Skeleton_001_C7 ") == "C7"
    assert build.marker_label("LFHD") == "LFHD"
    assert build.marker_label("RWRB") == "RWRB"
    assert all(build.marker_label(m) == m for m in build.MARKERS)
