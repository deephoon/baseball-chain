"""시간 정규화 곡선: 국면마다 101점으로 다시 뽑아 시행별 배열로 저장.

국면 (경계 이벤트는 common.MOTION과 같음)
  투구: 다리 최고점(pkh) → 착지(fp_10) → 레이백(MER) → 릴리스(BR)   3국면 × 101 = 303점
  타격: 착지 400 ms 전 → 착지(fp_100) → 임팩트(contact)             2국면 × 101 = 202점
  타격 표에는 첫 움직임 이벤트가 없어 첫 국면 시작을 착지 기준 고정 시간으로 둠.
  국면 경계 점은 앞 국면의 100번과 뒤 국면의 0번에 두 번 들어감(같은 시각).

채널 (이름 = "표:열")
  joint_angles 모든 열 (deg), joint_velos 모든 열 (deg/s): 원본이 이미 오른손 기준
  force_plate 6열 (BW): build.force_signs로 실험실 좌표, 좌투·좌타는 y 거울 반전
  energy_flow 모든 열 (투구만, W/kg): 원본 W(착지~릴리스 적분이 POI J와 일치) / 체중 kg

저장: pipeline/coach/results/curves_{motion}.npz
  X          float32 (시행, 채널, 점)   국면 순서대로 이어 붙임. 결측 = NaN
  ids        (시행,)  session_pitch·session_swing
  users      (시행,)  선수 ID
  channels   (채널,)  "표:열"
  units      (채널,)
  phases     (국면,)  예: "pkh→fp"
  phase_ms   float32 (시행, 국면)  국면 길이(ms)
  n_points   101
  layout     이 설명 문자열
  국면 창 안에서 유효 값이 90% 미만인 채널·국면은 NaN. 이벤트 순서 검사(common.valid_events) 탈락 시행은 뺌.

사용: python -I pipeline/coach/curves.py --motion pitching|hitting [--raw DIR]
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MOTION, RESULTS, build, first_events, lateral_sign, load_meta, raw_dir, read_table, uniform_time, valid_events  # noqa: E402

N_POINTS = 101
MIN_VALID = 0.9
PHASES = {
    "pitching": [("pkh→fp", "pkh_time", "fp_10_time"), ("fp→MER", "fp_10_time", "MER_time"), ("MER→BR", "MER_time", "BR_time")],
    "hitting": [("fp-400ms→fp", None, "fp_100_time"), ("fp→contact", "fp_100_time", "contact_time")],
}
TABLES = {
    "pitching": [("joint_angles", "deg"), ("joint_velos", "deg/s"), ("force_plate", "BW"), ("energy_flow", "W/kg")],
    "hitting": [("joint_angles", "deg"), ("joint_velos", "deg/s"), ("force_plate", "BW")],
}


def bounds(motion: str, e: pd.Series) -> list[tuple[float, float]]:
    out = []
    for _, a, b in PHASES[motion]:
        start = e[a] if a else e[b] - MOTION[motion]["pre_ms"] / 1000.0
        out.append((float(start), float(e[b])))
    return out


def resample(t: np.ndarray, y: np.ndarray, spans: list[tuple[float, float]]) -> np.ndarray:
    """채널 y(프레임,)를 국면별 101점으로. 신호 밖으로 늘리지 않음."""
    out = np.full(len(spans) * N_POINTS, np.nan, dtype=np.float32)
    for k, (a, b) in enumerate(spans):
        if a < t[0] or b > t[-1] or b <= a:
            continue
        w = (t >= a) & (t <= b)
        ok = np.isfinite(y)
        if w.sum() < 2 or ok[w].mean() < MIN_VALID:
            continue
        out[k * N_POINTS:(k + 1) * N_POINTS] = np.interp(np.linspace(a, b, N_POINTS), t[ok], y[ok])
    return out


def table_channels(motion: str, raw: Path, name: str, unit: str, ids: list, ev: pd.DataFrame,
                   meta: pd.DataFrame) -> tuple[list[str], list[str], np.ndarray]:
    key = MOTION[motion]["key"]
    df = read_table(raw, name)
    cols = [c for c in df.columns if c not in (key, "time", *MOTION[motion]["events"])]
    X = np.full((len(ids), len(cols), len(PHASES[motion]) * N_POINTS), np.nan, dtype=np.float32)
    groups = df.groupby(key, sort=False)
    for i, tid in enumerate(ids):
        if tid not in groups.groups:
            continue
        g = groups.get_group(tid).sort_values("time")
        t = uniform_time(g["time"].to_numpy())
        m = meta.loc[tid]
        spans = bounds(motion, ev.loc[tid])
        V = g[cols].to_numpy(dtype=float, copy=True)
        if name == "force_plate":
            # 앞발이 힘판 밖에 닿은 시행은 힘 곡선 없음(build.py와 같은 0.5 BW 기준)
            if not np.nanmax(g["lead_force_z"].to_numpy()) / m["bw_n"] >= 0.5:
                continue
            signs = build.force_signs(motion, m["side"])
            for j, c in enumerate(cols):
                plate, axis = c.split("_force_")
                k = signs[plate]["xyz".index(axis)] * (lateral_sign(m["side"]) if axis == "y" else 1.0)
                V[:, j] *= k / m["bw_n"]
        elif name == "energy_flow":
            V /= m["mass_kg"]
        for j in range(len(cols)):
            X[i, j] = resample(t, V[:, j], spans)
    return [f"{name}:{c}" for c in cols], [unit] * len(cols), X


def main(motion: str, raw: Path) -> Path:
    key = MOTION[motion]["key"]
    meta = load_meta(motion, raw)
    lm = read_table(raw, "landmarks", usecols=[key, "time", *MOTION[motion]["events"]])
    ev = first_events(lm, motion)
    ev = ev[valid_events(ev, motion)]
    ids = [i for i in ev.index if i in meta.index]
    chans, units, blocks = [], [], []
    for name, unit in TABLES[motion]:
        c, u, X = table_channels(motion, raw, name, unit, ids, ev, meta)
        chans += c
        units += u
        blocks.append(X)
        print(f"{motion} {name}: {len(c)} channels")
    X = np.concatenate(blocks, axis=1)
    phase_ms = np.array([[(b - a) * 1000 for a, b in bounds(motion, ev.loc[i])] for i in ids], dtype=np.float32)
    RESULTS.mkdir(parents=True, exist_ok=True)
    path = RESULTS / f"curves_{motion}.npz"
    np.savez_compressed(path, X=X, ids=np.array(ids), users=meta.loc[ids, "user"].to_numpy().astype(str),
                        channels=np.array(chans), units=np.array(units), phases=np.array([p[0] for p in PHASES[motion]]),
                        phase_ms=phase_ms, n_points=N_POINTS, layout=__doc__)
    nan = np.isnan(X).all(axis=2).mean()
    print(f"{motion}: X {X.shape}, 빈 채널·시행 비율 {nan:.3f} -> {path}")
    return path


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--motion", choices=MOTION.keys(), required=True)
    ap.add_argument("--raw", type=Path)
    a = ap.parse_args()
    main(a.motion, raw_dir(a.motion, a.raw))
