"""전체 신호에서 시행별 파생 지표(스칼라) 계산. 결과 변수와의 관계는 보지 않음.

지표 (정의는 FEATURES):
  힘판(1,080 Hz, 두 동작): 앞발 제동·수직 충격량, 앞발 최고 수직력과 그 시각, 뒷발 추진 충격량
  머리 이동(C3D 머리 마커 4개): 착지 → 릴리스·임팩트
  타격 손·배트 경로(landmarks): 손 경로 길이, 배트 가속 시간·경로, 배트 수직 각도, 접촉 깊이
  투구 에너지 흐름 순서(energy_flow): 골반 → 몸통 → 위팔 → 아래팔 유입 최고점 시각 간격

사용: python -I pipeline/coach/features.py --motion pitching|hitting [--raw DIR] [--no-c3d]
출력: pipeline/coach/results/features_{motion}.csv (시행 1행)
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (MOTION, RESULTS, build, c3d_root, first_events, lateral_sign, load_meta,  # noqa: E402
                    raw_dir, read_table, uniform_time, valid_events)

HEAD = ["LFHD", "RFHD", "LBHD", "RBHD"]
SWING_START_FRAC = 0.2  # obp_contact/swing_fit.py와 같은 배트 가속 시작 기준(접촉 속도의 20%)

# code: 이름, 단위, 국면, 부위, 근거, 정의. motion은 해당 동작.
FEATURES = {
    "lead_brake_impulse": dict(motion="both", name="앞발 제동 충격량", unit="BW·s", phase="착지→릴리스·임팩트", body="앞다리",
                               evidence="계산", definition="착지~릴리스(투구)·임팩트(타격) 동안 앞발 힘 중 홈 반대 방향(-x) 성분 적분 / 체중"),
    "lead_vert_impulse": dict(motion="both", name="앞발 수직 충격량", unit="BW·s", phase="착지→릴리스·임팩트", body="앞다리",
                              evidence="계산", definition="같은 구간 앞발 수직 힘 적분 / 체중"),
    "lead_vert_peak": dict(motion="both", name="앞발 최고 수직력", unit="BW", phase="착지→릴리스·임팩트", body="앞다리",
                           evidence="실측", definition="같은 구간 앞발 수직 힘 최대 / 체중"),
    "lead_vert_peak_ms": dict(motion="both", name="앞발 최고 수직력 시각(착지 후)", unit="ms", phase="착지→릴리스·임팩트",
                              body="앞다리", evidence="계산", definition="앞발 최고 수직력 시각 - 착지 시각"),
    "rear_prop_impulse": dict(motion="both", name="뒷발 추진 충격량", unit="BW·s", phase="다리 들기·스트라이드→착지", body="뒷다리",
                              evidence="계산", definition="투구: 다리 최고점~착지, 타격: 착지 400 ms 전~착지 동안 뒷발 힘의 홈 방향(+x) 성분 적분 / 체중"),
    "head_dx": dict(motion="both", name="머리 앞뒤 이동(착지→릴리스·임팩트)", unit="fraction", phase="착지→릴리스·임팩트", body="머리",
                    evidence="계산", definition="머리 마커 4개 중심의 x 이동 / 키. + = 홈(투수)·마운드(타자) 쪽"),
    "head_dy": dict(motion="both", name="머리 좌우 이동(착지→릴리스·임팩트)", unit="fraction", phase="착지→릴리스·임팩트", body="머리",
                    evidence="계산", definition="y 이동 / 키, 좌투·좌타 거울 반전. + = 글러브 쪽(투수)·당기는 쪽(타자)"),
    "head_dz": dict(motion="both", name="머리 높이 변화(착지→릴리스·임팩트)", unit="fraction", phase="착지→릴리스·임팩트", body="머리",
                    evidence="계산", definition="z 이동 / 키. - = 머리가 내려감"),
    "head_disp": dict(motion="both", name="머리 이동 거리(착지→릴리스·임팩트)", unit="fraction", phase="착지→릴리스·임팩트", body="머리",
                      evidence="계산", definition="두 시점 머리 중심 사이 3차원 거리 / 키"),
    "hand_path_fp": dict(motion="hitting", name="손 경로 길이(착지→임팩트)", unit="fraction", phase="착지→임팩트", body="손",
                         evidence="계산", definition="blast_hand 궤적 길이 / 키"),
    "hand_path_swing": dict(motion="hitting", name="손 경로 길이(배트 가속→임팩트)", unit="fraction", phase="스윙", body="손",
                            evidence="계산", definition="배트 가속 시작~임팩트 blast_hand 궤적 길이 / 키"),
    "bat_path_swing": dict(motion="hitting", name="배트 헤드 경로 길이(배트 가속→임팩트)", unit="fraction", phase="스윙", body="배트",
                           evidence="계산", definition="같은 구간 sweet_spot 궤적 길이 / 키"),
    "swing_time_ms": dict(motion="hitting", name="배트 가속 시간", unit="ms", phase="스윙", body="배트", evidence="계산",
                          definition="sweet_spot 속도가 임팩트 속도의 20% 아래였던 마지막 순간 → 임팩트"),
    "bat_vangle_contact": dict(motion="hitting", name="임팩트 때 배트 수직 각도", unit="deg", phase="임팩트", body="배트",
                               evidence="계산", definition="손잡이→스윗스폿 벡터의 수평면 대비 각도. - = 헤드가 손보다 낮음"),
    "bat_vangle_fp": dict(motion="hitting", name="착지 때 배트 수직 각도", unit="deg", phase="착지", body="배트",
                          evidence="계산", definition="같은 정의, 착지 순간"),
    "contact_depth": dict(motion="hitting", name="접촉 깊이(앞발 기준)", unit="fraction", phase="임팩트", body="배트",
                          evidence="계산", definition="(임팩트 때 스윗스폿 x - 앞발목 x) / 키. + = 앞발보다 투수 쪽"),
    "ef_t_pelvis": dict(motion="pitching", name="골반 에너지 유입 최고점 시각", unit="ms", phase="다리 최고점→릴리스", body="골반",
                        evidence="계산", definition="양 고관절에서 골반으로 들어오는 분절 파워 합의 최대 시각 - 릴리스"),
    "ef_t_trunk": dict(motion="pitching", name="몸통 에너지 유입 최고점 시각", unit="ms", phase="다리 최고점→릴리스", body="몸통",
                       evidence="계산", definition="thorax_prox_seg_pwr 최대 시각 - 릴리스"),
    "ef_t_upperarm": dict(motion="pitching", name="위팔 에너지 유입 최고점 시각", unit="ms", phase="다리 최고점→릴리스", body="던지는 팔",
                          evidence="계산", definition="upper_arm_prox_seg_pwr 최대 시각 - 릴리스"),
    "ef_t_forearm": dict(motion="pitching", name="아래팔 에너지 유입 최고점 시각", unit="ms", phase="다리 최고점→릴리스", body="던지는 팔",
                         evidence="계산", definition="forearm_prox_seg_pwr 최대 시각 - 릴리스"),
    "ef_gap_pelvis_trunk": dict(motion="pitching", name="에너지 흐름 간격: 골반→몸통", unit="ms", phase="다리 최고점→릴리스",
                                body="골반·몸통", evidence="계산", definition="ef_t_trunk - ef_t_pelvis. + = 순서대로"),
    "ef_gap_trunk_upperarm": dict(motion="pitching", name="에너지 흐름 간격: 몸통→위팔", unit="ms", phase="다리 최고점→릴리스",
                                  body="몸통·던지는 팔", evidence="계산", definition="ef_t_upperarm - ef_t_trunk"),
    "ef_gap_upperarm_forearm": dict(motion="pitching", name="에너지 흐름 간격: 위팔→아래팔", unit="ms", phase="다리 최고점→릴리스",
                                    body="던지는 팔", evidence="계산", definition="ef_t_forearm - ef_t_upperarm"),
    "ef_in_order": dict(motion="pitching", name="에너지 흐름 순서 지킴(골반→몸통→위팔→아래팔)", unit="0/1", phase="다리 최고점→릴리스",
                        body="전신", evidence="계산", definition="세 간격이 모두 0 이상이면 1"),
}


def nearest(t: np.ndarray, x: float) -> int:
    return int(np.argmin(np.abs(t - x)))


def path_len(p: np.ndarray) -> float:
    return float(np.linalg.norm(np.diff(p, axis=0), axis=1).sum())


def force_features(motion: str, raw: Path, meta: pd.DataFrame, ev: pd.DataFrame) -> pd.DataFrame:
    cfg = MOTION[motion]
    key = cfg["key"]
    fp = read_table(raw, "force_plate")
    rows = []
    for tid, g in fp.groupby(key, sort=False):
        if tid not in ev.index or tid not in meta.index:
            continue
        e, m = ev.loc[tid], meta.loc[tid]
        g = g.sort_values("time")
        t = uniform_time(g["time"].to_numpy())
        signs = build.force_signs(motion, m["side"])
        # 실험실 좌표: +x = 홈(투수)·마운드(타자) 방향. 앞발 제동은 -x
        lx = signs["lead"][0] * g["lead_force_x"].to_numpy() / m["bw_n"]
        lz = g["lead_force_z"].to_numpy() / m["bw_n"]
        rx = signs["rear"][0] * g["rear_force_x"].to_numpy() / m["bw_n"]
        # 앞발이 힘판 밖에 닿은 시행(build.py와 같은 기준 0.5 BW)은 제외
        if not np.nanmax(lz) >= 0.5:
            continue
        fc, end = e[cfg["foot"]], e[cfg["end"]]
        start = e[cfg["start"]] if cfg["start"] else fc - cfg["pre_ms"] / 1000.0
        w = (t >= fc) & (t <= end)
        r = (t >= start) & (t <= fc)
        row = {key: tid}
        if w.sum() >= 3 and np.isfinite(lx[w]).all() and np.isfinite(lz[w]).all():
            i = int(np.argmax(lz[w]))
            row.update(lead_brake_impulse=np.trapezoid(np.clip(-lx[w], 0, None), t[w]),
                       lead_vert_impulse=np.trapezoid(lz[w], t[w]),
                       lead_vert_peak=float(lz[w][i]), lead_vert_peak_ms=float((t[w][i] - fc) * 1000))
        if r.sum() >= 3 and np.isfinite(rx[r]).all():
            row["rear_prop_impulse"] = np.trapezoid(np.clip(rx[r], 0, None), t[r])
        rows.append(row)
    return pd.DataFrame(rows).set_index(key)


def head_features(motion: str, raw: Path, meta: pd.DataFrame, ev: pd.DataFrame, lm: pd.DataFrame) -> pd.DataFrame:
    """C3D 머리 마커. 타격 파일 짝 찾기는 build.c3d_candidates(같은 선수·세션, 타구 속도 일치, 프레임 수 확인)."""
    cfg = MOTION[motion]
    key = cfg["key"]
    root = c3d_root(motion, raw)
    if root is None:
        print(f"{motion}: C3D 없음, 머리 이동 생략")
        return pd.DataFrame(index=pd.Index([], name=key))
    index = build.c3d_index(root)
    mraw = pd.read_csv(raw / "metadata.csv", dtype={"user": str, "session": str}).set_index(key)
    res_col = "pitch_speed_mph" if motion == "pitching" else "exit_velo_mph_x"
    rows, miss = [], 0
    for tid, g in lm.groupby(key, sort=False):
        if tid not in ev.index or tid not in meta.index or tid not in mraw.index:
            continue
        mk = None
        for path in build.c3d_candidates(index, mraw.loc[tid], mraw.loc[tid].get(res_col)):
            mk = build.read_markers(path, len(g))
            if mk is not None:
                break
        if mk is None or not all(h in mk for h in HEAD):
            miss += 1
            continue
        t = uniform_time(g["time"].to_numpy())
        head = np.mean([mk[h] for h in HEAD], axis=0)  # 마커 하나라도 가려지면 그 프레임은 NaN
        e, m = ev.loc[tid], meta.loc[tid]
        d = head[nearest(t, e[cfg["end"]])] - head[nearest(t, e[cfg["foot"]])]
        d[1] *= lateral_sign(m["side"])
        d /= m["height_m"]
        rows.append({key: tid, "head_dx": d[0], "head_dy": d[1], "head_dz": d[2], "head_disp": float(np.linalg.norm(d))})
    print(f"{motion}: 머리 마커 없음 {miss}개 시행")
    return pd.DataFrame(rows).set_index(key)


def swing_features(raw: Path, meta: pd.DataFrame, ev: pd.DataFrame, lm: pd.DataFrame) -> pd.DataFrame:
    key = MOTION["hitting"]["key"]
    rows = []
    for tid, g in lm.groupby(key, sort=False):
        if tid not in ev.index or tid not in meta.index:
            continue
        e, m = ev.loc[tid], meta.loc[tid]
        t = uniform_time(g["time"].to_numpy())
        S = g[[f"sweet_spot_{a}" for a in "xyz"]].to_numpy()
        H = g[[f"blast_hand_{a}" for a in "xyz"]].to_numpy()
        lead = "l" if m["side"] == "R" else "r"
        ic, ifc = nearest(t, e["contact_time"]), nearest(t, e["fp_100_time"])
        sp = np.linalg.norm(np.gradient(S, t, axis=0), axis=1)
        vc = sp[max(ic - 2, 0):ic + 1].max()
        below = np.where(sp[:ic] < SWING_START_FRAC * vc)[0]
        h = m["height_m"]
        v = S - H
        vangle = np.degrees(np.arctan2(v[:, 2], np.hypot(v[:, 0], v[:, 1])))
        row = {key: tid, "bat_vangle_contact": vangle[ic], "bat_vangle_fp": vangle[ifc],
               "hand_path_fp": path_len(H[ifc:ic + 1]) / h,
               "contact_depth": (S[ic, 0] - g[f"{lead}ajc_x"].to_numpy()[ic]) / h}
        if len(below):
            i0 = int(below[-1])
            row.update(swing_time_ms=(t[ic] - t[i0]) * 1000, hand_path_swing=path_len(H[i0:ic + 1]) / h,
                       bat_path_swing=path_len(S[i0:ic + 1]) / h)
        rows.append(row)
    return pd.DataFrame(rows).set_index(key)


def energy_sequence(raw: Path, ev: pd.DataFrame) -> pd.DataFrame:
    """분절 근위 끝 파워(+ = 분절로 들어옴)의 최고점 시각. 구간 다리 최고점~릴리스.
    부호 근거: 전체 시행 중앙값에서 thorax_prox·upper_arm_prox·forearm_prox 최대가 릴리스 전 -75·-53·-42 ms."""
    key = MOTION["pitching"]["key"]
    ef = read_table(raw, "energy_flow")
    chans = {
        "pelvis": ["pelvis_leadhip_seg_pwr", "pelvis_rearhip_seg_pwr"],
        "trunk": ["thorax_prox_seg_pwr"], "upperarm": ["upper_arm_prox_seg_pwr"], "forearm": ["forearm_prox_seg_pwr"],
    }
    rows = []
    for tid, g in ef.groupby(key, sort=False):
        if tid not in ev.index:
            continue
        e = ev.loc[tid]
        g = g.sort_values("time")
        t = uniform_time(g["time"].to_numpy())
        w = (t >= e["pkh_time"]) & (t <= e["BR_time"])
        row = {key: tid}
        for name, cols in chans.items():
            p = g[cols].to_numpy().sum(axis=1)[w]
            if np.isfinite(p).mean() < 0.95:
                break
            row[f"ef_t_{name}"] = (t[w][int(np.nanargmax(p))] - e["BR_time"]) * 1000
        else:
            gaps = [row["ef_t_trunk"] - row["ef_t_pelvis"], row["ef_t_upperarm"] - row["ef_t_trunk"],
                    row["ef_t_forearm"] - row["ef_t_upperarm"]]
            row.update(ef_gap_pelvis_trunk=gaps[0], ef_gap_trunk_upperarm=gaps[1], ef_gap_upperarm_forearm=gaps[2],
                       ef_in_order=float(all(x >= 0 for x in gaps)))
        rows.append(row)
    return pd.DataFrame(rows).set_index(key)


def main(motion: str, raw: Path, use_c3d: bool = True) -> pd.DataFrame:
    cfg = MOTION[motion]
    key = cfg["key"]
    meta = load_meta(motion, raw)
    cols = [key, "time", *cfg["events"]] + (
        [f"{p}_{a}" for p in ("sweet_spot", "blast_hand", "lajc", "rajc") for a in "xyz"] if motion == "hitting" else [])
    lm = read_table(raw, "landmarks", usecols=cols).sort_values([key, "time"])
    ev_all = first_events(lm, motion)
    ok = valid_events(ev_all, motion)
    ev = ev_all[ok]
    parts = [force_features(motion, raw, meta, ev)]
    if use_c3d:
        parts.append(head_features(motion, raw, meta, ev, lm))
    parts.append(swing_features(raw, meta, ev, lm) if motion == "hitting" else energy_sequence(raw, ev))
    out = meta[["user"]].copy()
    out["events_ok"] = ok.reindex(out.index, fill_value=False).astype(int)
    for p in parts:
        out = out.join(p, how="left")
    names = [c for c, f in FEATURES.items() if f["motion"] in ("both", motion)]
    out = out.reindex(columns=["user", "events_ok", *names])
    RESULTS.mkdir(parents=True, exist_ok=True)
    path = RESULTS / f"features_{motion}.csv"
    out.round(5).to_csv(path)
    print(f"{motion}: {len(out)} trials, events_ok {int(out['events_ok'].sum())} -> {path}")
    print(out[names].describe().T[["count", "50%", "min", "max"]].round(3).to_string())
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--motion", choices=MOTION.keys(), required=True)
    ap.add_argument("--raw", type=Path)
    ap.add_argument("--no-c3d", action="store_true")
    a = ap.parse_args()
    main(a.motion, raw_dir(a.motion, a.raw), not a.no_c3d)
