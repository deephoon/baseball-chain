"""스윙 궤적과 공 궤적의 겹침(타이밍 여유)으로 구종·높이 적합도를 계산. 결과(타율·헛스윙)가 아니라 기하학.

원리: 공은 구종마다 다른 각도로 내려옴(하강각). 배트 배럴이 그 공의 길 위에 오래 머물수록
타이밍이 조금 빠르거나 늦어도 맞음. 그 허용 폭을 ms로 계산함.

사용: python swing_fit.py <raw_dir> <out_dir>
"""
import json
import sys
from pathlib import Path

import numpy as np
import polars as pl


def poi_path(raw: Path) -> Path:
    """POI 지표 파일 경로. download.sh 저장 이름(poi_metrics.csv) 우선, 예전 이름(poi.csv)도 허용."""
    for name in ("poi_metrics.csv", "poi.csv"):
        if (raw / name).exists():
            return raw / name
    raise FileNotFoundError(f"{raw}에 poi_metrics.csv가 없음. pipeline/download.sh hitting 먼저 실행")

RNG = np.random.default_rng(20261218)
MPH = 0.44704
# 구종 기준값: MLB 2024 평균(홈플레이트 도착 속도 mph, 하강각 °). Statcast에서 내부 계산한 참고 상수.
PITCHES = {
    "높은 직구 (포심, 존 상단)": (86, 4.1),
    "직구 (포심 평균)": (86, 4.7),
    "싱커·낮은 직구": (85, 5.9),
    "슬라이더·체인지업": (79, 7.5),
    "커브": (73, 9.7),
}
MACHINE = (62, 6.5)        # 이 데이터의 실제 공: 65 mph 머신, 40 ft. 하강각은 포물선 계산 추정(±1°)
R_SOLID, R_TOUCH = 0.0125, 0.070   # 정타 허용 반경(약 0.5인치), 스치는 접촉 반경(배트+공 반지름)
BARREL = np.linspace(-0.10, 0.10, 9)  # 스윗스폿 앞뒤 10 cm를 배럴로 봄
TAU = np.arange(-0.060, 0.0251, 0.0005)  # 접촉 기준 시간 격자(s)
THETAS = np.arange(0.0, 16.01, 0.5)


def interp(t, x, tq):
    return np.column_stack([np.interp(tq, t, x[:, k]) for k in range(3)])


def traj(t, S, H, tc):
    """접촉 전은 측정값, 접촉 후는 충돌로 궤적이 바뀌므로 직전 30 ms의 2차식으로 외삽."""
    tq = tc + TAU
    pre = TAU <= 0
    Sq, Hq = np.empty((len(tq), 3)), np.empty((len(tq), 3))
    Sq[pre], Hq[pre] = interp(t, S, tq[pre]), interp(t, H, tq[pre])
    m = (t >= tc - 0.030) & (t <= tc + 1e-9)
    for X, Xq in ((S, Sq), (H, Hq)):
        for k in range(3):
            c = np.polyfit(t[m] - tc, X[m, k], 2)
            Xq[~pre, k] = np.polyval(c, TAU[~pre])
    return Sq, Hq


def window(Sq, Hq, v, theta_deg, r):
    """공의 길(접촉점을 지나고 하강각 theta인 직선) 위에 배럴이 머무는 구간 → 타이밍 허용 폭(ms), 길이(cm)."""
    th = np.radians(theta_deg)
    d = np.array([-np.cos(th), 0.0, -np.sin(th)])      # 포수 쪽으로, 아래로
    i0 = int(np.argmin(np.abs(TAU)))
    P = Sq[i0]
    u = Sq - Hq
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    pts = Sq[:, None, :] + BARREL[None, :, None] * u[:, None, :] - P     # (T, B, 3)
    along = pts @ d
    perp = np.linalg.norm(pts - along[..., None] * d, axis=2)
    j = np.argmin(perp, axis=1)
    dist = perp[np.arange(len(TAU)), j]
    p = along[np.arange(len(TAU)), j]
    ok = dist <= r
    if not ok[i0]:
        return 0.0, 0.0
    a = i0
    while a > 0 and ok[a - 1]:
        a -= 1
    b = i0
    while b < len(TAU) - 1 and ok[b + 1]:
        b += 1
    delta = TAU - p / v
    return float((delta[b] - delta[a]) * 1000), float(abs(p[a] - p[b]) * 100)


def icc1(x, g):
    """ICC(1,1): 같은 선수의 스윙끼리 얼마나 비슷한가(1에 가까울수록 선수 고유 특성)."""
    ug = np.unique(g)
    k = np.array([(g == u).sum() for u in ug])
    means = np.array([x[g == u].mean() for u in ug])
    gm = x.mean()
    msb = np.sum(k * (means - gm) ** 2) / (len(ug) - 1)
    msw = sum(((x[g == u] - x[g == u].mean()) ** 2).sum() for u in ug) / (len(x) - len(ug))
    k0 = (len(x) - (k ** 2).sum() / len(x)) / (len(ug) - 1)
    return float((msb - msw) / (msb + (k0 - 1) * msw))


def boot_corr(x, y, g, n=2000):
    ug = np.unique(g)
    idx = {u: np.where(g == u)[0] for u in ug}
    r = np.corrcoef(x, y)[0, 1]
    bs = []
    for _ in range(n):
        p = np.concatenate([idx[u] for u in RNG.choice(ug, len(ug))])
        bs.append(np.corrcoef(x[p], y[p])[0, 1])
    return {"r": round(float(r), 3), "CI95": [round(float(np.percentile(bs, 2.5)), 3), round(float(np.percentile(bs, 97.5)), 3)]}


def main(raw, out):
    raw, out = Path(raw), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    lm = pl.read_csv(raw / "landmarks.csv", columns=["session_swing", "time", "contact_time"] +
                     [f"{b}_{a}" for b in ("sweet_spot", "blast_hand") for a in "xyz"]).sort(["session_swing", "time"])
    meta = pl.read_csv(raw / "metadata.csv", schema_overrides={"user": pl.Utf8, "session": pl.Utf8})
    poi = pl.read_csv(poi_path(raw)).select("session_swing", "bat_speed_mph_contact_x", "attack_angle_contact_x")
    rows = []
    for (sid,), g in lm.group_by(["session_swing"], maintain_order=True):
        t = g["time"].to_numpy()
        tc = float(g["contact_time"][0])
        S = g.select([f"sweet_spot_{a}" for a in "xyz"]).to_numpy()
        H = g.select([f"blast_hand_{a}" for a in "xyz"]).to_numpy()
        if tc + TAU[0] < t[0]:
            continue
        Sq, Hq = traj(t, S, H, tc)
        row = {"session_swing": sid}
        for name, (v, th) in {**PITCHES, "머신 공(실제)": MACHINE}.items():
            w, L = window(Sq, Hq, v * MPH, th, R_SOLID)
            row[f"win_ms|{name}"] = w
            row[f"len_cm|{name}"] = L
        # 이 스윙에 가장 잘 맞는 하강각(정타 길이가 가장 긴 각도). 속도 영향 없이 길이로 고름
        lens = [window(Sq, Hq, 80 * MPH, th, R_SOLID)[1] for th in THETAS]
        row["matched_angle"] = float(THETAS[int(np.argmax(lens))])
        row["matched_len_cm"] = float(max(lens))
        row["touch_win_ms_fastball"] = window(Sq, Hq, 86 * MPH, 4.7, R_TOUCH)[0]
        # 스윙 시간: 스윗스폿 속도가 접촉 속도의 20% 아래였던 마지막 순간 → 접촉
        sp = np.linalg.norm(np.gradient(S, t, axis=0), axis=1)
        ic = int(np.argmin(np.abs(t - tc)))
        vc = sp[max(ic - 2, 0):ic + 1].max()
        below = np.where(sp[:ic] < 0.2 * vc)[0]
        row["swing_time_ms"] = float((tc - t[below[-1]]) * 1000) if len(below) else None
        row["contact_y"], row["contact_z"], row["contact_x"] = float(Sq[np.argmin(np.abs(TAU))][1]), float(Sq[np.argmin(np.abs(TAU))][2]), float(Sq[np.argmin(np.abs(TAU))][0])
        rows.append(row)
    df = pl.DataFrame(rows).join(meta, on="session_swing").join(poi, on="session_swing")
    df = df.with_columns(ev=pl.col("exit_velo_mph_x"), bs=pl.col("bat_speed_mph_contact_x"), aa=pl.col("attack_angle_contact_x"))
    df = df.with_columns(smash=pl.col("ev") / pl.col("bs"),
                         # 90 mph(도착 86) 직구 기준: 스윙을 시작해야 하는 순간 공이 남은 거리(m)
                         commit_dist_m=pl.col("swing_time_ms") / 1000 * 88 * MPH)
    rep = {"swings": df.height, "athletes": df["user"].n_unique(), "pitch_presets": PITCHES, "machine": MACHINE}
    u = df["user"].to_numpy()
    wins = [c for c in df.columns if c.startswith("win_ms|")]

    # 1) 분포
    desc = lambda c: [round(float(df[c].quantile(q)), 1) for q in (0.1, 0.5, 0.9)]
    rep["distribution_p10_p50_p90"] = {c: desc(c) for c in wins + ["matched_angle", "matched_len_cm", "swing_time_ms", "aa"]}

    # 2) 반복성: 선수 고유 특성인가
    rel_cols = wins + ["matched_angle", "swing_time_ms", "aa", "bs"]
    ok = df.filter(pl.col("swing_time_ms").is_not_null())
    rep["icc"] = {c: round(icc1(ok[c].to_numpy(), ok["user"].to_numpy()), 2) for c in rel_cols}
    n_med = float(df.group_by("user").len()["len"].median())
    rep["icc_of_athlete_mean"] = {c: round(n_med * v / (1 + (n_med - 1) * v), 2) for c, v in rep["icc"].items()}

    # 3) 타당성(이 데이터 안에서): 실제 공(머신)의 길 위에 오래 머문 스윙이 더 잘 맞았나
    d = df.filter(pl.col("ev").is_not_null()).with_columns(
        rel_ev=pl.col("ev") - pl.col("ev").mean().over("user"),
        rel_smash=pl.col("smash") - pl.col("smash").mean().over("user"),
        rel_win=pl.col("win_ms|머신 공(실제)") - pl.col("win_ms|머신 공(실제)").mean().over("user"),
        rel_mis=(pl.col("matched_angle") - MACHINE[1]).abs() - (pl.col("matched_angle") - MACHINE[1]).abs().mean().over("user"))
    du = d["user"].to_numpy()
    rep["validity"] = {
        "선수 내: 머신 공 타이밍 여유 ↔ 타구 속도": boot_corr(d["rel_win"].to_numpy(), d["rel_ev"].to_numpy(), du),
        "선수 내: 머신 공 타이밍 여유 ↔ 스매시(타구/배트 속도)": boot_corr(d["rel_win"].to_numpy(), d["rel_smash"].to_numpy(), du),
        "선수 내: |맞는 각도 − 머신 하강각| ↔ 스매시": boot_corr(d["rel_mis"].to_numpy(), d["rel_smash"].to_numpy(), du),
        "전체: 머신 공 타이밍 여유 ↔ 스매시": boot_corr(d["win_ms|머신 공(실제)"].to_numpy(), d["smash"].to_numpy(), du),
    }
    # 머신 하강각 가정 민감도
    sens = {}
    for th in (5.0, 6.5, 8.0):
        mis = (d["matched_angle"].to_numpy() - th)
        sens[str(th)] = boot_corr(np.abs(mis), d["smash"].to_numpy(), du, n=500)
    rep["validity_sensitivity_|matched-theta|_vs_smash"] = sens

    # 4) 선수별 프로필
    prof = ok.group_by("user").agg(
        [pl.len().alias("n"), pl.col("hitter_side").first(), pl.col("highest_playing_level").first()] +
        [pl.col(c).mean().round(2) for c in wins + ["matched_angle", "swing_time_ms", "commit_dist_m", "aa", "bs", "ev"]] +
        [pl.col("matched_angle").std().round(2).alias("matched_angle_sd")]).sort("user")
    prof.write_csv(out / "swing_fit_by_athlete.csv")
    df.drop([c for c in df.columns if c.startswith("len_cm|")]).with_columns(pl.col(pl.Float64).round(3)).write_csv(out / "swing_fit_by_swing.csv")
    (out / "swing_fit.json").write_text(json.dumps(rep, indent=2, ensure_ascii=False))
    print(json.dumps(rep, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
