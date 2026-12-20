"""PREREG.md 방법 A~I 실행. 사전 등록 방법을 그대로 따름(작은 실행 차이는 REPORT.md「사전 등록과 다른 점」).

입력: results/catalog.json, results/features_{motion}.csv, results/curves_{motion}.npz, 원자료 POI·metadata·hittrax,
      public/data/chain-ref.json
출력: results/A_percentiles_{motion}.csv, B_assoc_{motion}.json, C_curves_{motion}.json, D_batted_ball.json,
      E_energy.json, F_reliability_{motion}.json, G_similar_{motion}.json, H_video.json, I_meta.json

사용: python -I pipeline/coach/analyze.py [--raw-root data/raw] [--fast]   (--fast: 순열·부트스트랩 1/10, 점검용)
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats as sps
from sklearn.model_selection import GroupKFold

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stats as st  # noqa: E402
from catalog import P, normalize  # noqa: E402
from common import MOTION, RESULTS, ROOT, icc1, load_meta, raw_dir  # noqa: E402

SEED = 20261220
N_BOOT, N_PERM_B, N_PERM_C = 2000, 10000, 5000
Q = 0.10
OUTCOME = {"pitching": ("pitch_speed_mph", "구속"), "hitting": ("bat_speed_mph_contact_x", "배트 속도")}
# CV는 항상 양수인 비율 척도에만(PREREG F)
RATIO_UNITS = {"deg/s", "N/BW", "BW", "BW·s", "J/kg", "m/s", "fraction", "ms"}
ENERGY = [c for c in P if c.endswith(("_fp_br", "_pkh_fp")) and ("transfer" in c or "generation" in c or "absorption" in c)]
MOMENTS = ["elbow_varus_moment", "shoulder_internal_rotation_moment"]


def tier(r: float) -> str:
    a = abs(r)
    return "약" if a < 0.2 else ("중" if a <= 0.4 else "강")


def rnd(x, k: int = 4):
    """JSON용 반올림. NaN은 None."""
    if x is None:
        return None
    if isinstance(x, (list, tuple, np.ndarray)):
        return [rnd(v, k) for v in x]
    x = float(x)
    return None if not np.isfinite(x) else round(x, k)


# ── 자료 준비 ─────────────────────────────────────────────────────────────
def trial_table(motion: str, raw: Path) -> tuple[pd.DataFrame, dict]:
    """이벤트 검사 통과 시행 × (선수, 결과, 체중·키, 수준, 모든 수치 지표 정규화 값)."""
    key = MOTION[motion]["key"]
    cat = json.loads((RESULTS / "catalog.json").read_text())[motion]
    entries = {e["code"]: e for e in cat["columns"]}
    meta = load_meta(motion, raw)
    poi = pd.read_csv(raw / "poi_metrics.csv").set_index(key)
    feat = pd.read_csv(RESULTS / f"features_{motion}.csv", dtype={"user": str}).set_index(key)
    ids = feat.index[feat["events_ok"] == 1]
    T = meta.loc[ids].copy()
    cols = {"outcome": poi.loc[ids, OUTCOME[motion][0]].astype(float)}
    for code, e in entries.items():
        if e["source"] == "derived":
            cols[code] = feat.loc[ids, code]
        elif "n" in e and code != OUTCOME[motion][0]:
            cols[code] = normalize(poi.loc[ids, code].astype(float), e["unit_raw"], meta)[0]
    if motion == "hitting":
        cols["exit_velo"] = poi.loc[ids, "exit_velo_mph_x"].astype(float)
    return pd.concat([T, pd.DataFrame(cols, index=ids)], axis=1), cat


def athlete_means(T: pd.DataFrame, cols: list[str]) -> pd.DataFrame:
    g = T.groupby("user")
    A = g[cols + ["outcome", "mass_kg", "height_m"]].mean()
    A["level"] = g["level"].first()
    return A


# ── B: 연관 선별 ──────────────────────────────────────────────────────────
def assoc_one(T: pd.DataFrame, A: pd.DataFrame, code: str, rng, n_boot: int, n_perm: int) -> dict:
    a = A[[code, "outcome", "mass_kg", "height_m", "level"]].dropna()
    x, y = a[code].to_numpy(float), a["outcome"].to_numpy(float)
    Z = st.design(a["mass_kg"], a["height_m"])
    xr, yr = st.residual(x, Z), st.residual(y, Z)
    r = st.corr(xr, yr)
    p = st.perm_p(xr, yr, n_perm, rng)
    boot = []
    for pick in st.boot_athletes(len(a), n_boot, rng):
        Zb = Z[pick]
        boot.append(st.partial_r(x[pick], y[pick], Zb))
    ci = st.ci95(boot)
    # 한 선수 안: 시행에서 선수 평균을 뺀 값끼리 모아 상관(이미 선수마다 평균 0)
    t = T[["user", code, "outcome"]].dropna()
    t = t[t["user"].isin(a.index)]
    dx = (t[code] - t.groupby("user")[code].transform("mean")).to_numpy()
    dy = (t["outcome"] - t.groupby("user")["outcome"].transform("mean")).to_numpy()
    groups = [np.flatnonzero(t["user"].to_numpy() == u) for u in t["user"].unique()]
    wr = lambda idx: float(dx[idx] @ dy[idx] / np.sqrt((dx[idx] @ dx[idx]) * (dy[idx] @ dy[idx])))
    w = wr(np.arange(len(dx)))
    wb = st.ci95([wr(st.expand(groups, pick)) for pick in st.boot_athletes(len(groups), n_boot, rng)])
    same = bool(np.sign(w) == np.sign(r)) if np.isfinite(w) else None
    veto = bool((wb[0] > 0 and r < 0) or (wb[1] < 0 and r > 0))
    col = a[a["level"] == "college"]
    rc = st.partial_r(col[code].to_numpy(float), col["outcome"].to_numpy(float), st.design(col["mass_kg"], col["height_m"]))
    return {"n_athletes": int(len(a)), "r": r, "ci": ci, "p": p, "within_r": w, "within_ci": wb,
            "within_same_sign": same, "within_veto": veto, "college_n": int(len(col)), "college_r": rc,
            "college_same_sign": bool(np.sign(rc) == np.sign(r)) if np.isfinite(rc) else None}


def assoc(T: pd.DataFrame, codes: list[str], seed_offset: int, n_boot: int, n_perm: int) -> dict:
    rng = np.random.default_rng(SEED + seed_offset)
    A = athlete_means(T, codes)
    res = {c: assoc_one(T, A, c, rng, n_boot, n_perm) for c in codes}
    q = st.bh_q([res[c]["p"] for c in codes])
    for c, qq in zip(codes, q):
        e = res[c]
        e["q"] = float(qq)
        excl0 = e["ci"][0] > 0 or e["ci"][1] < 0
        e["pass"] = bool(qq <= Q and excl0 and not e["within_veto"])
        e["tier"] = tier(e["r"])
        e["dir"] = int(np.sign(e["r"]))
    return res


# ── C: 곡선 구간 ──────────────────────────────────────────────────────────
def curves_c(motion: str, T: pd.DataFrame, n_perm: int) -> dict:
    d = np.load(RESULTS / f"curves_{motion}.npz")
    X, ids, users, chans = d["X"], d["ids"].astype(str), d["users"].astype(str), d["channels"].astype(str)
    keep = np.isin(ids, T.index)
    X, ids, users = X[keep], ids[keep], users[keep]
    au = np.unique(users)
    # 선수 평균 곡선 (선수, 채널, 점)
    M = np.stack([np.nanmean(X[users == u], axis=0) for u in au])
    A = T.groupby("user")[["outcome", "mass_kg", "height_m"]].mean().loc[au]
    fast_cut = A["outcome"].quantile(2 / 3)
    fast = (A["outcome"] >= fast_cut).to_numpy()
    rng = np.random.default_rng(SEED + 7)
    perms: dict[int, np.ndarray] = {}
    out_ch, all_clusters = [], []
    for c, name in enumerate(chans):
        Y = M[:, c, :]
        pts = np.isfinite(Y).mean(0) >= 0.8
        rows = np.isfinite(Y[:, pts]).all(axis=1) & A.notna().all(axis=1).to_numpy()
        n = int(rows.sum())
        Yc = Y[rows][:, pts]
        Z = st.design(A["mass_kg"].to_numpy()[rows], A["height_m"].to_numpy()[rows])
        yr = st.residual(A["outcome"].to_numpy()[rows], Z)
        Yr = st.residual(Yc, Z)
        yr = (yr - yr.mean()) / np.linalg.norm(yr - yr.mean())
        Yn = Yr - Yr.mean(0)
        norms = np.linalg.norm(Yn, axis=0)
        Yn = np.divide(Yn, norms, out=np.zeros_like(Yn), where=norms > 0)
        df = n - 4
        thr = float(sps.t.ppf(0.975, df))
        to_t = lambda r: r * np.sqrt(df / np.clip(1 - r ** 2, 1e-12, None))
        r_obs = np.zeros(Y.shape[1])
        r_obs[pts] = yr @ Yn
        t_obs = to_t(r_obs)
        if n not in perms:
            perms[n] = np.argsort(rng.random((n_perm, n)), axis=1)
        Rp = np.zeros((n_perm, Y.shape[1]))
        Rp[:, pts] = yr[perms[n]] @ Yn
        null_max, _ = st.run_masses(to_t(Rp), thr, pts)
        _, clusters = st.run_masses(t_obs, thr, pts)
        cl = []
        for s, e, mass in clusters:
            p = float((1 + np.sum(null_max >= abs(mass) - 1e-9)) / (1 + n_perm))
            cl.append({"start": s, "end": e, "mass": mass, "sign": int(np.sign(mass)), "p": p})
            all_clusters.append((name, len(cl) - 1, p))
        Ma = M[:, c, :]
        out_ch.append({"channel": name, "n_athletes": n, "t_crit": thr, "r": r_obs, "clusters": cl,
                       "all_mean": np.nanmean(Ma, 0), "all_sd": np.nanstd(Ma, 0),
                       "fast_mean": np.nanmean(Ma[fast], 0), "fast_sd": np.nanstd(Ma[fast], 0)})
    q = st.bh_q([p for _, _, p in all_clusters]) if all_clusters else []
    by = {ch["channel"]: ch for ch in out_ch}
    for (name, k, _), qq in zip(all_clusters, q):
        by[name]["clusters"][k]["q"] = float(qq)
        by[name]["clusters"][k]["pass"] = bool(qq <= Q)
    return {"phases": d["phases"].astype(str).tolist(), "n_points": int(d["n_points"]), "fast_cut": float(fast_cut),
            "n_fast": int(fast.sum()), "n_athletes": int(len(au)), "n_clusters": len(all_clusters),
            "channels": out_ch, "units": dict(zip(chans.tolist(), d["units"].astype(str).tolist()))}


# ── D: 타구 생성 ──────────────────────────────────────────────────────────
def ols(y: np.ndarray, X: np.ndarray) -> np.ndarray:
    return np.linalg.lstsq(X, y, rcond=None)[0]


def batted(T: pd.DataFrame, raw: Path, feat: pd.DataFrame, n_boot: int) -> dict:
    rng = np.random.default_rng(SEED + 11)
    h = pd.read_csv(raw / "hittrax.csv").set_index("session_swing")
    h = h.loc[h.index.intersection(T.index)]
    D = T.loc[h.index, ["user", "outcome", "exit_velo", "attack_angle_contact_x"]].join(h)
    D["contact_depth_mocap"] = feat.loc[D.index, "contact_depth"]
    out = {"n_swings": int(len(D)), "n_athletes": int(D["user"].nunique())}

    # 타구 속도 ~ 배트 속도 (기술)
    e = D[["user", "exit_velo", "outcome"]].dropna()
    groups = [np.flatnonzero(e["user"].to_numpy() == u) for u in e["user"].unique()]
    x, y = e["outcome"].to_numpy(), e["exit_velo"].to_numpy()
    dx = x - e.groupby("user")["outcome"].transform("mean").to_numpy()
    dy = y - e.groupby("user")["exit_velo"].transform("mean").to_numpy()
    slope = lambda i: float(np.polyfit(x[i], y[i], 1)[0])
    wslope = lambda i: float(dx[i] @ dy[i] / (dx[i] @ dx[i]))
    bs = st.boot_athletes(len(groups), n_boot, rng)
    # r · tier: 스윙 단위 피어슨 r과 그 연관 등급(B와 같은 tier 문턱). 화면 문구의 연관 등급용. 난수 안 씀
    r = float(np.corrcoef(x, y)[0, 1])
    out["ev_slope"] = {"n": int(len(e)), "n_athletes": len(groups), "r": r, "tier": tier(r), "slope": slope(np.arange(len(e))),
                       "ci": st.ci95([slope(st.expand(groups, p)) for p in bs]),
                       "within_slope": wslope(np.arange(len(e))),
                       "within_ci": st.ci95([wslope(st.expand(groups, p)) for p in bs])}

    # 발사각 ~ 어택 앵글 + 접촉 깊이: 선수 GroupKFold(5) 교차검증
    def la_model(depth_col: str) -> dict:
        m = D[["user", "la", "attack_angle_contact_x", depth_col, "poi_y"]].dropna()
        m = m[m["poi_y"] > 0]
        X = st.design(m["attack_angle_contact_x"], m[depth_col])
        yy = m["la"].to_numpy(float)
        g = m["user"].to_numpy()
        pred, base = np.full(len(m), np.nan), np.full(len(m), np.nan)
        for tr, te in GroupKFold(n_splits=5).split(X, yy, groups=g):
            pred[te] = X[te] @ ols(yy[tr], X[tr])
            base[te] = yy[tr].mean()
        r2 = lambda i: float(1 - np.sum((yy[i] - pred[i]) ** 2) / np.sum((yy[i] - base[i]) ** 2))
        grp = [np.flatnonzero(g == u) for u in np.unique(g)]
        ci = st.ci95([r2(st.expand(grp, p)) for p in st.boot_athletes(len(grp), n_boot, rng)])
        coef = ols(yy, X)
        return {"n": int(len(m)), "n_athletes": int(len(grp)), "cv_r2": r2(np.arange(len(m))), "ci": ci,
                "pass": bool(ci[0] > 0), "coef": {"intercept": coef[0], "attack_angle": coef[1], "contact_depth": coef[2]},
                "depth": depth_col}
    out["la_model"] = la_model("poi_z")
    out["la_model_mocap_depth"] = la_model("contact_depth_mocap")

    # 비거리 ~ 타구 속도 + 발사각 + 발사각² (기술)
    q = D[["exit_velo", "la", "dist"]].dropna()
    Xd = st.design(q["exit_velo"], q["la"], q["la"] ** 2)
    cd = ols(q["dist"].to_numpy(float), Xd)
    fit = Xd @ cd
    out["distance"] = {"n": int(len(q)), "coef": {"intercept": cd[0], "exit_velo": cd[1], "la": cd[2], "la2": cd[3]},
                       "r2": float(1 - np.sum((q["dist"] - fit) ** 2) / np.sum((q["dist"] - q["dist"].mean()) ** 2)),
                       "la_at_max": float(-cd[2] / (2 * cd[3])) if cd[3] < 0 else None}

    # 존별 요약(모집단)
    zones = []
    for z, gz in D.dropna(subset=["strike_zone"]).groupby("strike_zone"):
        zones.append({"zone": int(z), "n": int(len(gz)), "ev_median": gz["exit_velo"].median(), "la_median": gz["la"].median(),
                      "dist_median": gz["dist"].median(), "attack_median": gz["attack_angle_contact_x"].median(),
                      "small": bool(len(gz) < 20)})
    out["by_zone"] = zones
    out["swings_per_athlete_median"] = float(D.groupby("user").size().median())
    return out


# ── E: 투수 에너지 경로 ───────────────────────────────────────────────────
def energy(T: pd.DataFrame, b_pass: set[str], n_boot: int) -> dict:
    rng = np.random.default_rng(SEED + 13)
    A = athlete_means(T, ENERGY + MOMENTS)
    cut = A["outcome"].quantile(2 / 3)
    fast = (A["outcome"] >= cut).to_numpy()
    picks = st.boot_athletes(len(A), n_boot, rng)
    rows = []
    for c in ENERGY:
        v = A[c].to_numpy(float)
        diff = lambda idx: float(np.nanmean(v[idx][fast[idx]]) - np.nanmean(v[idx][~fast[idx]]))
        rows.append({"code": c, "name": P[c][0], "kind": next(k for k in ("generation", "transfer", "absorption") if k in c),
                     "fast_median": float(np.nanmedian(v[fast])), "rest_median": float(np.nanmedian(v[~fast])),
                     "diff_mean": diff(np.arange(len(v))), "ci": st.ci95([diff(p) for p in picks]),
                     "cue": c in b_pass})
    loads = {}
    for c in MOMENTS:
        a = A[[c, "outcome"]].dropna()
        X = st.design(a["outcome"])
        b = ols(a[c].to_numpy(float), X)
        res = a[c].to_numpy(float) - X @ b
        bb = [ols(a[c].to_numpy(float)[p], X[p])[1] for p in st.boot_athletes(len(a), n_boot, rng)]
        loads[c] = {"unit": "N·m/(BW·H)", "slope_per_mph": b[1], "slope_ci": st.ci95(bb), "residual_sd": float(res.std()),
                    "residual_by_athlete": {u: rnd(r_, 5) for u, r_ in zip(a.index, res)}}
    return {"fast_cut_mph": float(cut), "n_fast": int(fast.sum()), "n_rest": int((~fast).sum()), "joints": rows, "loads": loads}


# ── F: 재현성 ─────────────────────────────────────────────────────────────
def reliability(T: pd.DataFrame, codes: list[str], units: dict, n_boot: int) -> dict:
    rng = np.random.default_rng(SEED + 17)
    out = {}
    for c in codes + ["outcome"]:
        t = T[["user", c] if c == "outcome" else ["user", c, "outcome"]].dropna()
        x, g = t[c].to_numpy(float), t["user"].to_numpy()
        k = t.groupby("user").size()
        multi = t[t["user"].isin(k[k >= 2].index)]
        dev = multi[c] - multi.groupby("user")[c].transform("mean")
        msw = float((dev ** 2).sum() / (len(multi) - multi["user"].nunique())) if len(multi) else float("nan")
        sem = np.sqrt(msw)
        icc = icc1(x, g)
        kmed = float(k.median())
        e = {"icc": icc, "mean_reliability": kmed * icc / (1 + (kmed - 1) * icc), "sem": sem, "mdc95": 1.96 * np.sqrt(2) * sem,
             "within_cv": None}
        if units.get(c) in RATIO_UNITS and np.nanmin(x) > 0:
            s = multi.groupby("user")[c].agg(["std", "mean"])
            e["within_cv"] = float((s["std"] / s["mean"]).median())
        # 선수 안 빠른 시행 대 느린 시행(통과 시행 3개 이상)
        if c != "outcome":
            diffs, users = [], []
            for u, gu in t.groupby("user"):
                if len(gu) < 3:
                    continue
                med = gu["outcome"].median()
                hi, lo = gu.loc[gu["outcome"] > med, c], gu.loc[gu["outcome"] < med, c]
                if len(hi) and len(lo):
                    diffs.append(hi.mean() - lo.mean())
                    users.append(u)
            diffs = np.array(diffs)
            if len(diffs):
                bs = [diffs[p].mean() for p in st.boot_athletes(len(diffs), n_boot, rng)]
                e["fast_vs_slow"] = {"n_athletes": len(diffs), "diff": float(diffs.mean()), "ci": st.ci95(bs),
                                     "std_diff": float(diffs.mean() / sem) if sem > 0 else None}
        out[c] = e
    return out


# ── G: 비슷한 더 좋은 선수 ────────────────────────────────────────────────
def similar(T: pd.DataFrame, cands: list[str], b_pass: list[str]) -> dict:
    A = athlete_means(T, cands)
    z = lambda s: (s - s.mean()) / s.std()
    Zb = np.column_stack([z(A["mass_kg"]), z(A["height_m"])])
    Zm = np.column_stack([z(A[c]) for c in cands])
    best = T.sort_values("outcome", ascending=False).groupby("user").head(1)
    best_trial = dict(zip(best["user"], best.index))
    users, out = A.index.to_numpy(), {}
    y = A["outcome"].to_numpy()
    for i, u in enumerate(users):
        body = ((Zb - Zb[i]) ** 2).sum(1) / 2
        dm = (Zm - Zm[i]) ** 2
        mech = np.nanmean(np.where(np.isfinite(dm), dm, np.nan), axis=1)
        d = np.sqrt(body + mech)
        cand = np.flatnonzero((y > y[i]) & (np.arange(len(y)) != i))
        top = cand[np.argsort(d[cand])][:3]
        out[u] = [{"athlete": users[j], "trial": best_trial[users[j]], "outcome": y[j], "dist": float(d[j]),
                   "diffs": {c: float(A[c].iloc[j] - A[c].iloc[i]) for c in b_pass if np.isfinite(A[c].iloc[j] - A[c].iloc[i])}}
                  for j in top]
    return out


# ── H: 영상 부분집합 ──────────────────────────────────────────────────────
def video(motion: str, T: pd.DataFrame, n_boot: int, n_perm: int) -> dict:
    ref = json.loads((ROOT / "public" / "data" / "chain-ref.json").read_text())
    rows = ref["pitch" if motion == "pitching" else "swing"]
    pre = "pitch-" if motion == "pitching" else "swing-"
    V = pd.DataFrame(rows)
    V["sid"] = V["id"].str.removeprefix(pre)
    V = V[V["sid"].isin(T.index)].set_index("sid")
    H = T.loc[V.index].copy()
    if motion == "pitching":
        H["outcome"] = V["mph"].astype(float)  # chain-ref 투구 mph = 구속
    H["foot_to_hand_ms"] = -V["footMs"].astype(float)
    H["foot_to_pelvis45_ms"] = V["pelvisTurn"].astype(float) - V["footMs"].astype(float)
    codes = ["foot_to_hand_ms", "foot_to_pelvis45_ms"]
    res = assoc(H, codes, 23 if motion == "pitching" else 29, n_boot, n_perm)
    return {"n_trials": int(H[codes].notna().all(axis=1).sum()), "metrics": res}


# ── I: 메타데이터 ─────────────────────────────────────────────────────────
def meta_desc(motion: str, T: pd.DataFrame, n_boot: int) -> dict:
    rng = np.random.default_rng(SEED + 31)
    cols = ["age"] + (["bat_weight_oz", "bat_length_in"] if motion == "hitting" else [])
    g = T.groupby("user")
    A = g[["outcome"] + cols].mean()
    A["level"] = g["level"].first()
    out = {"n_athletes": int(len(A)), "spearman": {}, "levels": {}}
    for c in cols:
        a = A[[c, "outcome"]].dropna()
        rho = lambda i: float(sps.spearmanr(a[c].to_numpy()[i], a["outcome"].to_numpy()[i]).statistic)
        out["spearman"][c] = {"rho": rho(np.arange(len(a))), "ci": st.ci95([rho(p) for p in st.boot_athletes(len(a), n_boot, rng)]),
                              "sd": float(a[c].std())}
    counts = A["level"].value_counts()
    big = counts[counts >= 20].index.tolist()
    other = A[~A["level"].isin(big)]
    for lv in big:
        out["levels"][lv] = {"n": int(counts[lv]), "outcome_median": float(A.loc[A["level"] == lv, "outcome"].median())}
    if len(other) >= 20:
        out["levels"]["그 외"] = {"n": int(len(other)), "outcome_median": float(other["outcome"].median()),
                                 "includes": sorted(other["level"].unique().tolist())}
    else:
        out["levels_hidden"] = {lv: int(n) for lv, n in counts.items() if lv not in big}
    return out


def dump(name: str, obj) -> None:
    def conv(o):
        if isinstance(o, dict):
            return {str(k): conv(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)):
            return [conv(v) for v in o]
        if isinstance(o, np.ndarray):
            return [conv(v) for v in o.tolist()]
        if isinstance(o, (np.integer,)):
            return int(o)
        if isinstance(o, (float, np.floating)):
            return rnd(o, 6)
        if isinstance(o, np.bool_):
            return bool(o)
        return o
    (RESULTS / name).write_text(json.dumps(conv(obj), ensure_ascii=False, indent=1))


def main(raw_root: Path | None, fast_mode: bool) -> None:
    nb, npb, npc = (N_BOOT // 10, N_PERM_B // 10, N_PERM_C // 10) if fast_mode else (N_BOOT, N_PERM_B, N_PERM_C)
    H_out, I_out = {}, {}
    for off, motion in enumerate(("pitching", "hitting")):
        raw = raw_dir(motion, raw_root / motion if raw_root else None)
        T, cat = trial_table(motion, raw)
        cols = cat["columns"]
        use = [e["code"] for e in cols if e["status"] == "use"]
        units = {e["code"]: e.get("unit") for e in cols}
        cands = cat["candidates"]
        print(f"{motion}: trials {len(T)}, athletes {T['user'].nunique()}, use {len(use)}, candidates {len(cands)}")
        # A
        key = MOTION[motion]["key"]
        Apct = pd.DataFrame({"user": T["user"]}, index=T.index)
        for c in ["outcome"] + use:
            Apct[c] = st.pct_excl(T[c].to_numpy(float), T["user"].to_numpy())
        Apct.index.name = key
        Apct.round(1).to_csv(RESULTS / f"A_percentiles_{motion}.csv")
        # B
        B = assoc(T, cands, 100 * off, nb, npb)
        b_pass = [c for c in cands if B[c]["pass"]]
        dump(f"B_assoc_{motion}.json", {"outcome": OUTCOME[motion][0], "n_candidates": len(cands), "q": Q,
                                        "n_boot": nb, "n_perm": npb, "passed": b_pass, "metrics": B})
        print(f"  B pass {len(b_pass)}: {b_pass}")
        # C
        C = curves_c(motion, T, npc)
        dump(f"C_curves_{motion}.json", C)
        print(f"  C clusters {C['n_clusters']}, pass {sum(cl.get('pass', False) for ch in C['channels'] for cl in ch['clusters'])}")
        # D / E
        if motion == "hitting":
            feat = pd.read_csv(RESULTS / "features_hitting.csv", dtype={"user": str}).set_index(key)
            dump("D_batted_ball.json", batted(T, raw, feat, nb))
        else:
            dump("E_energy.json", energy(T, set(b_pass), nb))
        # F, G
        dump(f"F_reliability_{motion}.json", reliability(T, use, units, nb))
        dump(f"G_similar_{motion}.json", similar(T, cands, b_pass))
        H_out[motion] = video(motion, T, nb, npb)
        I_out[motion] = meta_desc(motion, T, nb)
    dump("H_video.json", H_out)
    dump("I_meta.json", I_out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw-root", type=Path)
    ap.add_argument("--fast", action="store_true")
    a = ap.parse_args()
    main(a.raw_root, a.fast)
