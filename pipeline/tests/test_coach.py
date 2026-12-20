"""pipeline/coach 핵심 계산과 build.py 관절 열 추가를 합성 데이터로 검사."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "coach"))
import build  # noqa: E402
import catalog  # noqa: E402
import common  # noqa: E402
import curves  # noqa: E402
import features  # noqa: E402
from test_build import make_hitting  # noqa: E402

RNG = np.random.default_rng(20261220)


def write_joint_tables(raw: Path, nan_rows: slice | None = None) -> None:
    """make_hitting과 같은 시각축의 관절 표. 값 = 열 순번 × 시각."""
    lm = pd.read_csv(raw / "landmarks.csv")
    for t, cols in build.JOINT_COLUMNS["hitting"].items():
        d = pd.DataFrame({"session_swing": "1_1", "time": lm["time"]})
        for i, c in enumerate(cols):
            d[c] = (i + 1) * lm["time"]
        if nan_rows is not None:
            d.loc[d.index[nan_rows], cols[0]] = np.nan
        d.to_csv(raw / f"{t}.csv", index=False)


def read_trial(out: Path):
    h = json.loads((out / "trials" / "swing-1_1.json").read_text())
    a = np.fromfile(out / "trials" / "swing-1_1.bin", "<f4").reshape(h["frames"], len(h["columns"]))
    return h, a


def test_build_adds_joint_columns_without_changing_old_ones(tmp_path: Path) -> None:
    raw, out0, out1 = tmp_path / "raw", tmp_path / "out0", tmp_path / "out1"
    make_hitting(raw)
    build.build("hitting", raw, out0, None)
    write_joint_tables(raw)
    build.build("hitting", raw, out1, None)
    h0, a0 = read_trial(out0)
    h1, a1 = read_trial(out1)
    # 기존 열(새 묶음 밖)은 앞쪽 같은 순서, 같은 값. 관절 표가 없어도 타격은 배트 각도만 붙음
    assert h0["column_groups"] == {"bat_angle": ["bat_vertical_angle", "bat_horizontal_angle"]}
    n0 = len(h0["columns"]) - 2
    assert h1["columns"][:n0] == h0["columns"][:n0]
    assert np.array_equal(a1[:, :n0], a0[:, :n0], equal_nan=True)
    added = build.JOINT_COLUMNS["hitting"]
    assert h1["column_groups"]["joint_angle"] == added["joint_angles"]
    assert h1["column_groups"]["joint_velo"] == added["joint_velos"]
    assert h1["units"]["joint_angle"] == "deg" and h1["evidence"]["joint_velo"] == "computed"
    assert h1["evidence"]["bat_angle"] == "computed"
    assert set(h1["column_labels"]) == {c for v in h1["column_groups"].values() for c in v}
    # 값: 열 순번 × 원본 시각(s). t_ms는 contact 기준이므로 원본 시각 = t_ms/1000 + 1.5
    j = h1["columns"].index("torso_angle_z")
    t_src = a1[:, 0] / 1000.0 + 1.5
    assert np.allclose(a1[:, j], 2 * t_src, atol=1e-3)


def test_build_status_ignores_joint_table_gaps(tmp_path: Path) -> None:
    raw, out = tmp_path / "raw", tmp_path / "out"
    make_hitting(raw)
    write_joint_tables(raw, nan_rows=slice(500, 520))
    build.build("hitting", raw, out, None)
    assert pd.read_csv(out / "trials.csv").loc[0, "quality_status"] == "ok"


def test_bat_angles_geometry() -> None:
    # 헤드가 손보다 투수 쪽·당기는 쪽으로 각 0.6 m, 30° 아래 → 수직 -30°, 수평 +45°. 좌타는 y 거울 반전으로 -45°
    dz = -0.6 * np.tan(np.radians(30))
    g = pd.DataFrame({"blast_hand_x": [0.0], "blast_hand_y": [0.0], "blast_hand_z": [1.0],
                      "sweet_spot_x": [0.6], "sweet_spot_y": [0.6], "sweet_spot_z": [1.0 + dz * np.sqrt(2)]})
    r = build.bat_angles(g, "R")
    assert abs(r["bat_vertical_angle"][0] + 30) < 1e-6
    assert abs(r["bat_horizontal_angle"][0] - 45) < 1e-6
    assert abs(build.bat_angles(g, "L")["bat_horizontal_angle"][0] + 45) < 1e-6


def test_icc1_extremes() -> None:
    g = np.repeat(np.arange(30), 5)
    athlete = np.repeat(RNG.normal(0, 10, 30), 5)
    assert common.icc1(athlete + RNG.normal(0, 0.1, len(g)), g) > 0.99
    assert abs(common.icc1(RNG.normal(0, 1, len(g)), g)) < 0.15
    # 시행 1개뿐인 선수와 결측은 빼고 계산
    x = athlete + RNG.normal(0, 0.1, len(g))
    x[:3] = np.nan
    assert common.icc1(np.append(x, 99.0), np.append(g, 999)) > 0.99


def test_valid_events_rules() -> None:
    hit = pd.DataFrame({"fp_10_time": [1.0, 1.0, 1.0], "fp_100_time": [1.2, 1.5, np.nan], "contact_time": [1.35, 1.4, 1.5]})
    assert common.valid_events(hit, "hitting").tolist() == [True, False, False]
    pit = pd.DataFrame({"pkh_time": [0.5, 0.5], "fp_10_time": [1.2, 1.5], "fp_100_time": [1.21, 1.51],
                        "MER_time": [1.33, 1.4], "BR_time": [1.36, 1.43], "MIR_time": [1.4, 1.5]})
    assert common.valid_events(pit, "pitching").tolist() == [True, False]


def test_force_features_impulses(tmp_path: Path) -> None:
    # 투구 오른손: 원본 앞발 x는 실험실과 부호 반대(build.force_signs) → 원본 +0.5 BW가 제동 0.5 BW
    bw = 900.0
    t = np.arange(0, 2.0, 1 / 1080.0)
    fc, end, pkh = 1.2, 1.3, 0.7
    on = (t >= fc) & (t <= end)
    fp = pd.DataFrame({"session_pitch": "1_1", "time": t,
                       "rear_force_x": np.where((t >= pkh) & (t <= fc), 0.3 * bw, 0.0), "rear_force_y": 0.0, "rear_force_z": bw,
                       "lead_force_x": np.where(on, 0.5 * bw, 0.0), "lead_force_y": 0.0,
                       "lead_force_z": np.where(on, 2.0 * bw, 0.0)})
    tmp_path.mkdir(exist_ok=True)
    fp.to_csv(tmp_path / "force_plate.csv", index=False)
    meta = pd.DataFrame({"side": ["R"], "bw_n": [bw], "height_m": [1.85]}, index=pd.Index(["1_1"], name="session_pitch"))
    ev = pd.DataFrame({"pkh_time": [pkh], "fp_10_time": [fc], "BR_time": [end]}, index=meta.index)
    f = features.force_features("pitching", tmp_path, meta, ev).loc["1_1"]
    assert abs(f["lead_brake_impulse"] - 0.05) < 2e-3
    assert abs(f["lead_vert_impulse"] - 0.2) < 4e-3
    assert abs(f["lead_vert_peak"] - 2.0) < 1e-9
    assert abs(f["rear_prop_impulse"] - 0.15) < 2e-3


def test_energy_sequence_order(tmp_path: Path) -> None:
    t = np.arange(0, 1.6, 1 / 360.0)
    bump = lambda c: np.exp(-((t - c) ** 2) / 1e-4) * 1000
    br = 1.4
    d = pd.DataFrame({"session_pitch": "1_1", "time": t, "pelvis_leadhip_seg_pwr": bump(br - 0.15),
                      "pelvis_rearhip_seg_pwr": 0.0, "thorax_prox_seg_pwr": bump(br - 0.075),
                      "upper_arm_prox_seg_pwr": bump(br - 0.05), "forearm_prox_seg_pwr": bump(br - 0.04)})
    d.to_csv(tmp_path / "energy_flow.csv", index=False)
    ev = pd.DataFrame({"pkh_time": [0.6], "BR_time": [br]}, index=pd.Index(["1_1"], name="session_pitch"))
    f = features.energy_sequence(tmp_path, ev).loc["1_1"]
    assert abs(f["ef_gap_pelvis_trunk"] - 75) < 3
    assert f["ef_in_order"] == 1.0
    d["forearm_prox_seg_pwr"] = bump(br - 0.06)
    d.to_csv(tmp_path / "energy_flow.csv", index=False)
    assert features.energy_sequence(tmp_path, ev).loc["1_1", "ef_in_order"] == 0.0


def test_resample_phases_and_no_extrapolation() -> None:
    t = np.linspace(0.0, 2.0, 721)
    out = curves.resample(t, t.copy(), [(0.0, 1.0), (1.0, 2.0)])
    assert out.shape == (2 * curves.N_POINTS,)
    assert np.allclose(out[:101], np.linspace(0, 1, 101)) and np.allclose(out[101:], np.linspace(1, 2, 101))
    assert np.isnan(curves.resample(t, t.copy(), [(-0.1, 1.0)])).all()
    y = t.copy()
    y[100:400] = np.nan
    assert np.isnan(curves.resample(t, y, [(0.0, 1.0)])).all()


def test_catalog_helpers() -> None:
    name, unit, phase, body, _ = catalog.hitting_spec("torso_pelvis_launchpos_x", "torso-pelvis angle (z) at foot plant (deg)")
    assert "회전" in name and phase == "착지" and unit == "deg"
    st = {c: {"icc": 0.9, "missing_rate": 0.0} for c in ("pelvis_angle_fm_x", "pelvis_fm_x", "a_seq_max_x", "a_swing_max_x")}
    assert catalog.prefer("pelvis_angle_fm_x", "pelvis_fm_x", st) == "pelvis_fm_x"
    assert catalog.prefer("a_seq_max_x", "a_swing_max_x", st) == "a_swing_max_x"
    # 완전 연결: 0-1-2는 서로 모두 0.8, 3은 2와만 0.8 → 3은 따로
    R = np.eye(4)
    for i, j in [(0, 1), (0, 2), (1, 2), (2, 3)]:
        R[i, j] = R[j, i] = 0.8
    groups = sorted(sorted(g) for g in catalog.complete_linkage(R, 0.7))
    assert groups == [[0, 1, 2], [3]]
    meta = pd.DataFrame({"bw_n": [1000.0], "mass_kg": [100.0], "height_m": [2.0]}, index=["a"])
    v, u = catalog.normalize(pd.Series([500.0], index=["a"]), "N·m", meta)
    assert u == "N·m/(BW·H)" and v.iloc[0] == 0.25


# ── 2부 통계 함수 ────────────────────────────────────────────────────────
import stats  # noqa: E402


def test_bh_q_reference() -> None:
    # 정렬 p: .005 .01 .03 .04 → p·m/순위 = .02 .02 .04 .04 (뒤에서부터 최소값 누적)
    q = stats.bh_q([0.01, 0.04, 0.03, 0.005])
    assert np.allclose(q, [0.02, 0.04, 0.04, 0.02])
    assert stats.bh_q([0.9, 0.95]).max() <= 1.0


def test_perm_p_athlete_shuffle() -> None:
    rng = np.random.default_rng(1)
    x = rng.normal(size=60)
    # 강한 관계: 순열 중 어떤 것도 관측 |r|에 못 미침 → 가능한 최소 p
    assert stats.perm_p(x, x + rng.normal(0, 0.1, 60), 999, rng) == 1 / 1000
    # 관계 없음: p가 작지 않음
    assert stats.perm_p(x, rng.normal(size=60), 999, rng) > 0.05


def test_partial_r_removes_covariate() -> None:
    rng = np.random.default_rng(2)
    mass = rng.normal(size=200)
    x, y = mass + rng.normal(0, 0.3, 200), mass + rng.normal(0, 0.3, 200)
    assert stats.corr(x, y) > 0.8
    assert abs(stats.partial_r(x, y, stats.design(mass))) < 0.2


def test_boot_athletes_keeps_trials_together() -> None:
    rng = np.random.default_rng(3)
    groups = [np.array([0, 1, 2]), np.array([3]), np.array([4, 5])]
    for pick in stats.boot_athletes(3, 50, rng):
        idx = stats.expand(groups, pick)
        # 뽑힌 선수 수만큼 그 선수 시행이 통째로 들어감
        for i, g in enumerate(groups):
            assert np.isin(idx, g).sum() == len(g) * (pick == i).sum()


def test_pct_excl_drops_same_athlete() -> None:
    x = np.array([1.0, 2.0, 3.0, 4.0, 3.0, np.nan])
    who = np.array(["a", "a", "b", "c", "d", "d"])
    p = stats.pct_excl(x, who)
    assert p[0] == 0 and p[1] == 0  # a의 기준: 3, 4, 3
    assert abs(p[2] - 100 * (2 + 0.5) / 4) < 1e-9  # b의 기준: 1, 2, 4, 3(같은 값 반)
    assert p[3] == 100
    assert np.isnan(p[5])


def test_run_masses_clusters() -> None:
    t = np.array([0.0, 3.0, 3.0, 0.0, -3.0, 0.0])
    mx, cl = stats.run_masses(t, 2.0)
    assert cl == [(1, 2, 6.0), (4, 4, -3.0)] and mx[0] == 6.0
    # 빠진 점(valid=False)은 군집을 끊음, 여러 행 한 번에
    mx2, _ = stats.run_masses(np.vstack([t, -t]), 2.0, np.array([1, 1, 0, 1, 1, 1], bool))
    assert mx2.tolist() == [3.0, 3.0]


import export  # noqa: E402


def test_export_explain_only_matches_engine() -> None:
    """설명용 목록이 엔진(lib/coach.ts EXPLAIN_ONLY)과 같음."""
    import re
    src = (common.ROOT / "lib" / "coach.ts").read_text()
    m = re.search(r"export const EXPLAIN_ONLY = \[(.*?)\]", src)
    assert m and set(re.findall(r'"([^"]+)"', m.group(1))) == set(export.EXPLAIN_ONLY)


def test_export_energy_block_cue_and_cut() -> None:
    """설명용 관절은 E의 cue와 무관하게 cue false. 빠른 집단 기준은 구조 필드."""
    E = {"n_fast": 34, "fast_cut_mph": 87.2412,
         "joints": [{"code": "thorax_distal_transfer_fp_br", "kind": "transfer", "cue": True, "fast_median": 4.2968},
                    {"code": "shoulder_generation_fp_br", "kind": "generation", "cue": True, "fast_median": 0.41},
                    {"code": "elbow_transfer_fp_br", "kind": "transfer", "cue": False, "fast_median": 4.06}]}
    b = export.energy_block(E)
    assert [j["cue"] for j in b["joints"]] == [False, True, False]
    assert b["fast_cut"] == {"value": 87.24, "unit": "mph"} and b["n_fast"] == 34
    assert "34명" in b["fast_rule"]


def test_export_consistency_sem_mdc95() -> None:
    """SEM · MDC95는 F 결과를 유효숫자 3자리로 그대로."""
    F = {"a": {"icc": 0.940612, "within_cv": 0.01516, "sem": 21.4932, "mdc95": 59.5763},
         "b": {"icc": 0.43, "within_cv": None, "sem": 0.058712, "mdc95": 0.162741}}
    c = export.consistency_block(F, ["a", "b"])
    assert c["a"] == {"icc": 0.941, "within_cv": 0.0152, "sem": 21.5, "mdc95": 59.6}
    assert c["b"] == {"icc": 0.43, "within_cv": None, "sem": 0.0587, "mdc95": 0.163}


def test_evidence_rule_measured_only_for_device_values() -> None:
    """F6 · Q3: 실측은 구속 · 타구 속도 · 배트 센서 · 힘판 힘 최대값만. 마커 기반 값은 계산."""
    ev = catalog.evidence_of
    for code in ("pitch_speed_mph", "exit_velo_mph_x", "blast_bat_speed_mph_x", "lead_grf_z_max", "rear_grf_mag_max", "lead_vert_peak"):
        assert ev(code, "실측") == "실측", code
    for code in ("bat_speed_mph_contact_x", "attack_angle_contact_x", "max_torso_rotational_velo", "max_shoulder_external_rotation",
                 "stride_angle", "torso_rotation_min", "head_dx", "lead_brake_impulse", "lead_grf_angle_at_max", "peak_rfd_lead"):
        assert ev(code, "실측") == "계산", code
    assert ev("session", "") == "" and ev("x", "추정") == "추정"


def test_exported_evidence_follows_rule() -> None:
    """F6 · Q3: 앱 자료(public/data/coach)와 catalog.json의 근거가 규칙과 같음. 결과 변수 근거도 자료에 실림."""
    cat = json.loads((common.RESULTS / "catalog.json").read_text())
    for motion, app in (("pitching", "pitch"), ("hitting", "swing")):
        cols = cat[motion]["columns"]
        for e in cols.values() if isinstance(cols, dict) else cols:
            assert e["evidence"] == catalog.evidence_of(e["code"], e["evidence"] or ""), e["code"]
        doc = json.loads((common.ROOT / "public" / "data" / "coach" / f"{app}.json").read_text())
        for m in doc["metrics"]:
            assert m["evidence"] == catalog.evidence_of(m["code"], "계산"), m["code"]
        want = "실측" if app == "pitch" else "계산"
        assert doc["outcome"].get("evidence") == want
        # F8: 엔진이 안 읽는 peers[].diffs 없음
        assert all("diffs" not in p for ps in doc["peers"].values() for p in ps)


def test_build_joint_groups_are_calculated() -> None:
    """Q3: 관절 각도 · 각속도 열은 마커로 구한 값이라 계산(computed)."""
    assert build.GROUP_EVIDENCE["joint_angle"] == "computed"
    assert build.GROUP_EVIDENCE["joint_velo"] == "computed"
    for p in (common.ROOT / "public" / "samples").glob("*/*.json"):
        ev = json.loads(p.read_text())["evidence"]
        for k in ("joint_angle", "joint_velo"):
            if k in ev:
                assert ev[k] == "computed", f"{p.name} {k}"
