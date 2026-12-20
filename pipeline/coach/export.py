"""analyze.py 결과 → 앱이 읽는 public/data/coach/{pitch,swing}.json.

숫자는 유효숫자 4자리(시행 지표 값·곡선은 3자리). 시행은 이벤트 검사 통과 시행만. 곡선 채널은 시행 .bin 열 이름과 같은 것만.
사용: python -I pipeline/coach/export.py
"""
from __future__ import annotations

import datetime as dt
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from analyze import ENERGY, OUTCOME, trial_table  # noqa: E402
from catalog import P, evidence_of  # noqa: E402
from common import RESULTS, ROOT, build, raw_dir  # noqa: E402

OUT = ROOT / "public" / "data" / "coach"
LICENSE = "OpenBiomechanics Project (Driveline Baseball), CC BY-NC-SA 4.0"
APP = {"pitching": ("pitch", "pitch"), "hitting": ("swing", "swing")}
BANNED = ["원인", "때문", "오릅니다", "개선", "새어 나갑니다", "약점"]

# 국면 이름 → lib/trial.ts EVENT_LABELS 키. 구간 지표는 구간 끝 이벤트. 앱에 없는 이벤트(첫 움직임·로드 등)는 None
EVENT = {
    "pitching": {"다리 최고점": "peak_knee_height", "다리 최고점→착지": "foot_contact", "다리 들기→착지": "foot_contact",
                 "스트라이드": "foot_contact", "착지 전후": "foot_contact", "착지": "foot_plant",
                 "착지→릴리스": "ball_release", "다리 최고점→릴리스": "ball_release", "레이백": "max_external_rotation",
                 "레이백 전후": "max_external_rotation", "릴리스": "ball_release", "릴리스 직전": "ball_release",
                 "릴리스 직후": "max_internal_rotation"},
    "hitting": {"착지": "front_foot_plant", "스트라이드": "front_foot_plant", "스윙": "contact", "임팩트": "contact",
                "착지→임팩트": "contact", "첫 움직임": None, "로드": None, "최대 분리": None, "다운스윙 시작": None},
}
# 두 동작이 함께 쓰는 파생 지표 문구를 동작별로 바꿈
SHARED = {"pitching": {"릴리스·임팩트": "릴리스", "다리 들기·스트라이드→착지": "다리 최고점→착지"},
          "hitting": {"릴리스·임팩트": "임팩트", "다리 들기·스트라이드→착지": "스트라이드"}}

FORCE_KO = {"lead_force_x": "앞발 힘 앞뒤(x, + = 홈 쪽)", "lead_force_y": "앞발 힘 좌우(y)", "lead_force_z": "앞발 수직 힘",
            "rear_force_x": "뒷발 힘 앞뒤(x, + = 홈 쪽)", "rear_force_y": "뒷발 힘 좌우(y)", "rear_force_z": "뒷발 수직 힘"}
JOINT_KO = {"elbow": "던지는 팔꿈치", "glove_elbow": "글러브 팔꿈치", "shoulder": "던지는 어깨", "glove_shoulder": "글러브 어깨",
            "lead_hip": "앞 고관절", "rear_hip": "뒤 고관절", "lead_knee": "앞무릎", "rear_knee": "뒷무릎"}
SEG_KO = {"upper_arm": "던지는 위팔", "forearm": "던지는 아래팔", "glove_upper_arm": "글러브 위팔", "glove_forearm": "글러브 아래팔",
          "thorax": "몸통", "pelvis": "골반", "lead_thigh": "앞 허벅지", "lead_shank": "앞 정강이", "rear_thigh": "뒤 허벅지",
          "rear_shank": "뒤 정강이"}
END_KO = {"dist_glove": "글러브 어깨 쪽", "prox": "몸 쪽", "dist": "바깥 쪽", "leadhip": "앞 고관절 쪽",
          "rearhip": "뒤 고관절 쪽", "thorax": "몸통 쪽"}
# 설명용 지표(lib/coach.ts EXPLAIN_ONLY와 같은 목록, 시험으로 맞춤). 결과 바로 앞 단계라 점검 대상에서 뺌(REPORT 「한계」)
EXPLAIN_ONLY = ["thorax_distal_transfer_fp_br", "upper_arm_speed_mag_swing_max_velo_x"]
# 타격 머신 공 속도(mph). REPORT 「데이터」 "약 59 mph 머신 공"
MACHINE_MPH = 59
# 에너지 흐름 순서(features.energy_sequence)에 쓰는 채널은 C 통과와 상관없이 곡선에 넣음
SEQ = ["pelvis_leadhip_seg_pwr", "pelvis_rearhip_seg_pwr", "thorax_prox_seg_pwr", "upper_arm_prox_seg_pwr", "forearm_prox_seg_pwr"]


def sig(x, n: int = 4):
    """유효숫자 n자리. NaN·inf는 None."""
    if x is None:
        return None
    if isinstance(x, (list, tuple, np.ndarray)):
        return [sig(v, n) for v in x]
    if isinstance(x, (bool, np.bool_)):
        return bool(x)
    x = float(x)
    if not math.isfinite(x):
        return None
    if x == 0:
        return 0
    v = round(x, n - 1 - int(math.floor(math.log10(abs(x)))))
    return int(v) if v == int(v) and abs(v) < 1e15 else v


def flow_name(col: str) -> str:
    if col.endswith("_seg_pwr"):
        base = col[: -len("_seg_pwr")]
        for end, ko in END_KO.items():
            if base.endswith("_" + end):
                return f"{SEG_KO[base[: -len(end) - 1]]} {ko} 끝 파워(+ = 분절로 들어옴)"
    for suf, ko in (("_energy_transfer_stp", "에너지 전달 속도(관절 토크 몫)"), ("_energy_transfer_jfp", "에너지 전달 속도(관절 힘 몫)"),
                    ("_energy_generated", "에너지 생성 속도")):
        if col.endswith(suf):
            return f"{JOINT_KO[col[: -len(suf)]]} {ko}"
    raise KeyError(col)


def assoc_block(e: dict) -> dict:
    return {"r": sig(e["r"]), "ci": sig(e["ci"]), "p": sig(e["p"]), "q": sig(e["q"]), "pass": e["pass"], "tier": e["tier"],
            "dir": e["dir"], "within": {"same_sign": e["within_same_sign"], "ci": sig(e["within_ci"])},
            "college_same_sign": e["college_same_sign"]}


def localize(text: str, motion: str) -> str:
    for a, b in SHARED[motion].items():
        text = text.replace(a, b)
    return text


def curves_block(motion: str, C: dict) -> dict:
    """C 결과에서 시행 .bin 열과 같은 채널만. 이름 = .bin 열 이름."""
    joint = {c for cols in build.JOINT_COLUMNS[motion].values() for c in cols}
    P_ = C["n_points"]
    nph = len(C["phases"])
    out = []
    for ch in C["channels"]:
        table, col = ch["channel"].split(":")
        windows = [[cl["start"], cl["end"]] for cl in ch["clusters"] if cl.get("pass")]
        if table in ("joint_angles", "joint_velos") and col in joint:
            code, name = col, build.JOINT_LABELS[col]
        elif table == "force_plate":
            code, name = f"{col}_bw", FORCE_KO[col]
        elif table == "energy_flow" and (windows or col in SEQ):
            code, name = col, flow_name(col)
        else:
            continue
        out.append({"code": code, "name": name, "unit": C["units"][ch["channel"]],
                    "fast": {"mean": sig(ch["fast_mean"], 3), "sd": sig(ch["fast_sd"], 3)},
                    "all": {"mean": sig(ch["all_mean"], 3), "sd": sig(ch["all_sd"], 3)}, "windows": windows})
    return {"phase_marks": [k * P_ for k in range(nph + 1)], "phases": C["phases"], "n_points_per_phase": P_,
            "fast_rule": f"선수 평균 {OUTCOME[motion][1]} 상위 1/3 ({C['n_fast']}명, {sig(C['fast_cut'])} mph 이상)",
            "fast_cut": fast_cut(C["fast_cut"]), "n_fast": int(C["n_fast"]), "channels": out}


def fast_cut(mph: float) -> dict:
    return {"value": sig(mph), "unit": "mph"}


def energy_block(E: dict) -> dict:
    """E 결과 → 앱 energy. 설명용 관절은 E의 cue와 무관하게 cue false."""
    return {"joints": [{"code": j["code"], "name": P[j["code"]][0], "kind": j["kind"],
                        "cue": bool(j["cue"]) and j["code"] not in EXPLAIN_ONLY} for j in E["joints"]],
            "fast_median": {j["code"]: sig(j["fast_median"]) for j in E["joints"]},
            "unit": "J/kg", "fast_rule": f"선수 평균 구속 상위 1/3 ({E['n_fast']}명, {sig(E['fast_cut_mph'])} mph 이상)",
            "fast_cut": fast_cut(E["fast_cut_mph"]), "n_fast": int(E["n_fast"])}


def consistency_block(F: dict, codes: list[str]) -> dict:
    """F 결과 → 앱 consistency. SEM = 선수 안 SD, MDC95 = 1.96 × √2 × SEM(REPORT F)."""
    return {c: {k: sig(F[c].get(k), 3) for k in ("icc", "within_cv", "sem", "mdc95")} for c in codes}


def export(motion: str) -> Path:
    app, prefix = APP[motion]
    T, cat = trial_table(motion, raw_dir(motion))
    load = lambda n: json.loads((RESULTS / n).read_text())
    B, C, F, G = (load(f"{x}_{motion}.json") for x in ("B_assoc", "C_curves", "F_reliability", "G_similar"))
    H, I = load("H_video.json")[motion], load("I_meta.json")[motion]
    cols = [e for e in cat["columns"] if e["status"] == "use"]
    reps = {c["representative"]: c for c in cat["clusters"]}
    rep_of = {m: c["representative"] for c in cat["clusters"] if len(c["members"]) > 1 for m in c["members"]}

    metrics = []
    for e in cols:
        phase = localize(e["phase"], motion)
        m = {"code": e["code"], "name": localize(e["name"], motion), "unit": e["unit"], "phase": phase,
             "event": EVENT[motion].get(phase), "part": e["body"], "evidence": e["evidence"], "icc": sig(e["icc"], 3),
             "candidate": e["code"] in reps}
        if e["code"] in rep_of:
            m["cluster"] = rep_of[e["code"]]
        if e["code"] in B["metrics"]:
            m["assoc"] = assoc_block(B["metrics"][e["code"]])
        metrics.append(m)
    codes = [e["code"] for e in cols]
    # 에너지 경로 표의 설명용 관절(결과 인접이라 use 아님)도 시행 값은 넣음. 화면 표와 백분위용
    extra = []
    if motion == "pitching":
        extra = [j["code"] for j in load("E_energy.json")["joints"] if j["code"] not in codes and j["code"] in T.columns]

    trials = {}
    for sid, row in T.iterrows():
        v = {c: sig(row[c], 3) for c in codes + extra if pd.notna(row[c])}
        trials[f"{prefix}-{sid}"] = {"athlete": row["user"], "outcome": sig(row["outcome"]), "level": row["level"], "v": v}

    peers = {}
    for sid, row in T.iterrows():
        # outcome = 상대 선수 평균 결과. 지표 차이는 앱 엔진(lib/coach.ts peersFor)이 시행 값으로 계산하므로 G의 diffs는 싣지 않음
        peers[f"{prefix}-{sid}"] = [{"trial": f"{prefix}-{p['trial']}", "athlete": p["athlete"], "outcome": sig(p["outcome"]),
                                     "dist": sig(p["dist"], 3)}
                                    for p in G.get(row["user"], [])]

    doc = {
        "version": 1, "built": dt.date.today().isoformat(), "license": LICENSE,
        "outcome": {"code": OUTCOME[motion][0], "name": OUTCOME[motion][1], "unit": "mph",
                    "evidence": evidence_of(OUTCOME[motion][0], "계산")},
        "n_athletes": int(T["user"].nunique()), "n_trials": int(len(T)),
        "metrics": metrics, "trials": trials, "curves": curves_block(motion, C),
        "consistency": consistency_block(F, codes),
        "fast_vs_slow": {c: {"diff": sig(F[c]["fast_vs_slow"]["diff"]), "ci": sig(F[c]["fast_vs_slow"]["ci"])}
                         for c in codes if "fast_vs_slow" in F[c]},
        "peers": peers,
        "video": {"metrics": [{"code": c, "name": {"foot_to_hand_ms": "앞발 착지 → 손 최고 속도 시간",
                                                    "foot_to_pelvis45_ms": "앞발 착지 → 골반 45° 회전 시간"}[c],
                               "unit": "ms", "assoc": assoc_block(e)} for c, e in H["metrics"].items()]},
        "meta": {"n_athletes": I["n_athletes"], "spearman": {k: {"rho": sig(v["rho"], 3), "ci": sig(v["ci"], 3), "sd": sig(v["sd"], 3)}
                                                               for k, v in I["spearman"].items()},
                 "levels": {k: {"n": v["n"], "outcome_median": sig(v["outcome_median"])} for k, v in I["levels"].items()},
                 "note": "설명용. 수준 20명 미만은 '그 외'로 합침. 배트 무게·길이는 선수 간 차이가 0.5 oz·0.5 in 정도라 해석하지 않음."},
    }
    if motion == "pitching":
        E = load("E_energy.json")
        doc["energy"] = energy_block(E)
        assert len(E["joints"]) == len(ENERGY)
    else:
        D = load("D_batted_ball.json")
        la = D["la_model"]
        doc["batted"] = {
            # slope = 스윙 단위(선수 사이 차이 섞임), within_slope = 같은 선수 안. 화면은 숫자 없이 95% 범위 부호 · 크기 비교만(R-10). 연관 등급 없음(PREREG D 기술만)
            "ev_slope": {"slope": sig(D["ev_slope"]["slope"]), "ci": sig(D["ev_slope"]["ci"]),
                         "within_slope": sig(D["ev_slope"]["within_slope"]), "within_ci": sig(D["ev_slope"]["within_ci"]),
                         "n": D["ev_slope"]["n"], "n_athletes": D["ev_slope"]["n_athletes"]},
            # n · n_athletes = 모델 표본(스윙 수 · 측정 선수 수). 화면 "설명용 · 측정 선수 N명 · 스윙 M개"(R-10)
            "la_model": {"pass": la["pass"], "cv_r2": sig(la["cv_r2"], 3), "ci": sig(la["ci"], 3),
                         "coef": {k: sig(v) for k, v in la["coef"].items()},
                         "n": int(la["n"]), "n_athletes": int(la["n_athletes"])},
            # 같은 모델을 모션캡처 접촉 깊이(시행 v의 contact_depth, 키 대비 비율)로 적합. 시행 값만으로 발사각 추정용
            "la_model_mocap": {"pass": D["la_model_mocap_depth"]["pass"], "cv_r2": sig(D["la_model_mocap_depth"]["cv_r2"], 3),
                               "ci": sig(D["la_model_mocap_depth"]["ci"], 3),
                               "coef": {k: sig(v) for k, v in D["la_model_mocap_depth"]["coef"].items()},
                               "n": int(D["la_model_mocap_depth"]["n"]), "n_athletes": int(D["la_model_mocap_depth"]["n_athletes"]),
                               "depth": "contact_depth (키 대비 비율)"},
            "distance": {"coef": {k: sig(v) for k, v in D["distance"]["coef"].items()}, "r2": sig(D["distance"]["r2"], 3),
                         "n": D["distance"]["n"], "note": "설명용. 비거리(ft) ≈ 절편 + 타구 속도(mph)·계수 + 발사각(°)·계수 + 발사각²·계수"},
            "by_zone": [{"zone": z["zone"], "n": z["n"], "ev_median": sig(z["ev_median"]), "la_median": sig(z["la_median"]),
                         "attack_median": sig(z["attack_median"], 3)} for z in D["by_zone"]],
            "machine_mph": MACHINE_MPH,
            "note": f"머신 공(약 {MACHINE_MPH} mph)·HitTrax. 접촉 깊이 = HitTrax poi_z(인치, + = 투수 쪽). 선수별 코스 분석은 스윙 수가 적어 하지 않음.",
        }
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    for w in BANNED:
        assert w not in text, f"금지 단어 '{w}'"
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{app}.json"
    path.write_text(text)
    print(f"{path}: {len(text.encode()) / 1e6:.2f} MB, metrics {len(metrics)}, trials {len(trials)}, channels {len(doc['curves']['channels'])}")
    return path


if __name__ == "__main__":
    for motion in ("pitching", "hitting"):
        export(motion)
