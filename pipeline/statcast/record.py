"""기록 기반 약점 지도 검증 (PREREG_RECORD.md).

사용: python record.py <swings.parquet> <out_dir>
"""
import json
import sys
from pathlib import Path

import numpy as np
import polars as pl
from scipy.stats import beta as Beta
from sklearn.model_selection import GroupKFold

import model as M

NS = [25, 50, 100, 200, 400]
KAPPAS = [1, 2, 5, 10, 20, 40, 80, 160]
FLAG_P = 0.8
REPEATS = 5
NOISES = [0.0, 0.2, 0.35] if "--pitch" not in sys.argv else [0.0, 0.2]
DIM = "grp" if "--pitch" in sys.argv else "cell"
LABELS = M.GRPS if DIM == "grp" else M.CELLS
K = len(LABELS)


def load(src):
    # 구종 분석도 같은 영역(존 근처) 스윙만 씀: 타자 전체 평균의 정의를 칸 분석과 맞춤
    sw = M.add_region(pl.read_parquet(src)).filter(pl.col("cell").is_not_null() & pl.col(DIM).is_not_null())
    idx = {c: i for i, c in enumerate(LABELS)}
    sw = sw.with_columns(ci=pl.col(DIM).replace_strict(idx, return_dtype=pl.Int8))
    A, B = sw.filter(pl.col("half") == 0), sw.filter(pl.col("half") == 1)
    A = A.sort(["game_pk", "at_bat_number", "pitch_number"])
    keyA = A.group_by(["batter", "game_year"]).agg(pl.col("ci"), pl.col("whiff"), pl.col("stand").n_unique().alias("ns"), pl.col("stand").first())
    tb = B.group_by(["batter", "game_year", "ci"]).agg(n=pl.len(), w=pl.col("whiff").sum())
    allb = B.group_by(["batter", "game_year"]).agg(nB=pl.len(), wB=pl.col("whiff").mean(), nsB=pl.col("stand").n_unique())
    df = keyA.join(allb, on=["batter", "game_year"]).filter(
        (pl.col("ci").list.len() >= max(NS)) & (pl.col("nB") >= M.MIN_B) & (pl.col("ns") == 1) & (pl.col("nsB") == 1)).sort(["batter", "game_year"])
    # 정답 행렬 (B 반 상대 헛스윙률)
    keys = df.select("batter", "game_year").with_row_index("r")
    t = tb.join(keys, on=["batter", "game_year"])
    nB = np.zeros((df.height, K)); wB = np.zeros((df.height, K))
    nB[t["r"].to_numpy(), t["ci"].to_numpy()] = t["n"].to_numpy()
    wB[t["r"].to_numpy(), t["ci"].to_numpy()] = t["w"].to_numpy()
    with np.errstate(invalid="ignore", divide="ignore"):
        truth = wB / nB - df["wB"].to_numpy()[:, None]
    wt = np.where(nB >= M.MIN_CELL, nB, 0.0)
    truth = np.where(wt > 0, truth, 0.0)
    ciA = [np.asarray(x, dtype=np.int64) for x in df["ci"].to_list()]
    whA = [np.asarray(x, dtype=np.int64) for x in df["whiff"].to_list()]
    return df, ciA, whA, truth, wt


# 3×3에서 각 칸의 이웃 칸 (사람이 칸을 잘못 누르는 경우 흉내)
NEIGH = ([[j for j in range(K) if j != i] for i in range(K)] if DIM == "grp" else
         [[j for j in range(K) if j != i and abs(j // 3 - i // 3) <= 1 and abs(j % 3 - i % 3) <= 1] for i in range(K)])


def log_sample(ciA, whA, N, seed, noise=0.0):
    """N 스윙을 기록으로 뽑음. noise = 칸을 이웃 칸으로 잘못 기록할 확률."""
    rng = np.random.default_rng(seed)
    n = np.zeros((len(ciA), K)); w = np.zeros((len(ciA), K))
    for i, (c, h) in enumerate(zip(ciA, whA)):
        pick = rng.choice(len(c), N, replace=False)
        cc = c[pick].copy()
        if noise > 0:
            flip = rng.random(N) < noise
            cc[flip] = [NEIGH[x][rng.integers(len(NEIGH[x]))] for x in cc[flip]]
        np.add.at(n[i], cc, 1); np.add.at(w[i], cc, h[pick])
    return n, w


def estimate(n, w, kappa, offset):
    m = w.sum(1, keepdims=True) / n.sum(1, keepdims=True)
    prior = np.clip(m + offset, 0.01, 0.99)
    p = (w + kappa * prior) / (n + kappa)
    rel = p - m
    a, b = w + kappa * prior, n - w + kappa * (1 - prior)
    prob = Beta.sf(np.broadcast_to(m, a.shape), a, b)  # P(칸 헛스윙률 > 내 평균)
    return rel, prob


def sse(rel, truth, wt):
    return float(np.sum(wt * (truth - rel) ** 2))


def score(idx, rel, prob, truth, wt, pers=None):
    skill = 1 - sse(rel[idx], truth[idx], wt[idx]) / sse(np.zeros_like(rel[idx]), truth[idx], wt[idx])
    f = (prob[idx] >= FLAG_P) & (wt[idx] > 0)
    prec = float((truth[idx][f] > 0).mean()) if f.any() else np.nan
    cover = float(f.any(1).mean())
    per = float(f.sum(1).mean())
    # 개인 약점 정밀도: 표시 칸이 "보통 타자보다도" 그 칸에서 더 약한가 (모집단 차이를 뺀 정답 기준)
    pp = float((pers[idx][f] > 0).mean()) if f.any() else np.nan
    # 강점(헛스윙이 적은 칸): P(칸 < 내 평균) ≥ 0.8 → 정답도 평균보다 적은가
    g = (prob[idx] <= 1 - FLAG_P) & (wt[idx] > 0)
    sp = float((truth[idx][g] < 0).mean()) if g.any() else np.nan
    return skill, prec, cover, per, pp, sp, float(g.any(1).mean())


def main(src, out):
    df, ciA, whA, truth, wt = load(src)
    groups = df["batter"].to_numpy()
    stand = (df["stand"] == "R").to_numpy()
    rep = {"rows": df.height, "batters": int(np.unique(groups).size), "flag_p": FLAG_P, "by_N": []}
    rng = np.random.default_rng(3)
    for N in NS:
     for noise in NOISES:
      for rep_i in range(REPEATS):
        n, w = log_sample(ciA, whA, N, seed=N * 100 + rep_i, noise=noise)
        for mode in (["own_only (shippable)", "own+population_offset (reference)"] if noise == 0 else ["own_only (shippable)"]):
            REL, PROB = np.zeros_like(truth), np.zeros_like(truth)
            ks = []
            for tr, te in GroupKFold(5).split(truth, groups=groups):
                off = np.zeros((len(truth), K))
                if mode.startswith("own+"):
                    for s in (True, False):
                        trs = tr[stand[tr] == s]
                        d = np.sum(wt[trs] * truth[trs], 0) / np.maximum(np.sum(wt[trs], 0), 1)
                        off[stand == s] = d
                best = min(KAPPAS, key=lambda k: sse(estimate(n[tr], w[tr], k, off[tr])[0], truth[tr], wt[tr]))
                ks.append(best)
                r, p = estimate(n[te], w[te], best, off[te])
                REL[te], PROB[te] = r, p
            # 평가 전용: 학습 fold 모집단 차이를 뺀 "개인" 정답
            PERS = np.zeros_like(truth)
            for tr, te in GroupKFold(5).split(truth, groups=groups):
                for s_ in (True, False):
                    trs, tes = tr[stand[tr] == s_], te[stand[te] == s_]
                    d = np.sum(wt[trs] * truth[trs], 0) / np.maximum(np.sum(wt[trs], 0), 1)
                    PERS[tes] = truth[tes] - d
            s0 = score(np.arange(len(truth)), REL, PROB, truth, wt, PERS)
            ug = np.unique(groups); byg = {g: np.where(groups == g)[0] for g in ug}
            bs = []
            for _ in range(500):
                idx = np.concatenate([byg[g] for g in rng.choice(ug, len(ug))])
                bs.append(score(idx, REL, PROB, truth, wt, PERS))
            bs = np.array(bs, dtype=float)
            ci = lambda j: [round(float(np.nanpercentile(bs[:, j], 2.5)), 3), round(float(np.nanpercentile(bs[:, j], 97.5)), 3)]
            rep["by_N"].append({"N": N, "noise": noise, "draw": rep_i, "mode": mode, "kappa_chosen": ks,
                                "skill_R2": round(s0[0], 3), "skill_CI": ci(0),
                                "flag_precision": round(s0[1], 3), "precision_CI": ci(1),
                                "batters_with_flag": round(s0[2], 3), "flags_per_batter": round(s0[3], 2),
                                "personal_precision": round(s0[4], 3), "personal_precision_CI": ci(4),
                                "strength_precision": round(s0[5], 3), "strength_precision_CI": ci(5), "batters_with_strength": round(s0[6], 3)})
    # 정답 잡음 때문에 정밀도의 상한이 어디인지: B 반 안에서 다시 반으로 나눈 상대 헛스윙 부호 일치율(참고)
    # 추출 반복 평균 (점추정), CI는 각 반복 CI의 평균
    summ = []
    for N in NS:
      for noise in NOISES:
        for mode in ["own_only (shippable)", "own+population_offset (reference)"]:
            rs = [r for r in rep["by_N"] if r["N"] == N and r["mode"] == mode and r["noise"] == noise]
            if not rs:
                continue
            avg = lambda k: round(float(np.mean([r[k] for r in rs])), 3)
            avgci = lambda k: [round(float(np.mean([r[k][j] for r in rs])), 3) for j in (0, 1)]
            summ.append({"N": N, "noise": noise, "mode": mode, "skill_R2": avg("skill_R2"), "skill_CI": avgci("skill_CI"),
                         "flag_precision": avg("flag_precision"), "precision_CI": avgci("precision_CI"),
                         "personal_precision": avg("personal_precision"), "personal_precision_CI": avgci("personal_precision_CI"),
                         "batters_with_flag": avg("batters_with_flag"), "flags_per_batter": avg("flags_per_batter"),
                         "strength_precision": avg("strength_precision"), "strength_precision_CI": avgci("strength_precision_CI"),
                         "batters_with_strength": avg("batters_with_strength")})
    rep["summary"] = summ
    rep["dimension"] = DIM
    (Path(out) / ("record_pitch.json" if DIM == "grp" else "record.json")).write_text(json.dumps(rep, indent=2, ensure_ascii=False))
    for r in rep["summary"]:
        print(r["N"], r["noise"], r["mode"][:12], "R2", r["skill_R2"], r["skill_CI"],
              "prec", r["flag_precision"], r["precision_CI"], "cover", r["batters_with_flag"], "flags", r["flags_per_batter"], "pers", r["personal_precision"], r["personal_precision_CI"], "STR", r["strength_precision"], r["strength_precision_CI"], r["batters_with_strength"])
    print(rep["rows"], rep["batters"])


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
