"""스윙 특징(A 반) → 코스·구종 상대 약점(B 반) 실험. PREREG.md의 게이트로 판정.

사용: python model.py <swings.parquet> <out_dir> [--swap]
  --swap: A/B 역할을 바꿔 재현성 확인
"""
import json
import sys
from pathlib import Path

import numpy as np
import polars as pl
from sklearn.linear_model import RidgeCV
from sklearn.model_selection import GroupKFold

RNG = np.random.default_rng(20261218)
BAT7 = {"bs": "bat_speed", "sl": "swing_length", "aa": "attack_angle", "ad": "attack_direction",
        "tilt": "swing_path_tilt", "ix": "intercept_ball_minus_batter_pos_x_inches",
        "iy": "intercept_ball_minus_batter_pos_y_inches"}
XB = [-1.1, -0.277, 0.277, 1.1]          # 몸쪽 | 가운데 | 바깥 (ft, 바깥 +)
ZB = [-0.3, 1 / 3, 2 / 3, 1.3]           # 낮 | 중 | 높 (존 정규화)
CELLS = [f"{h}{v}" for v in ["H", "M", "L"] for h in ["in", "mid", "away"]]
GRPS = ["FB", "BR", "OS"]
MIN_B, MIN_A, MIN_CELL = 200, 150, 20


def add_region(df):
    xi = pl.col("x_away").cut(XB[1:-1], labels=["in", "mid", "away"])
    zi = pl.col("z_norm").cut(ZB[1:-1], labels=["L", "M", "H"])
    inside = pl.col("x_away").is_between(XB[0], XB[-1]) & pl.col("z_norm").is_between(ZB[0], ZB[-1])
    return df.with_columns(cell=pl.when(inside).then(pl.concat_str([xi.cast(pl.Utf8), zi.cast(pl.Utf8)])))


def features(a: pl.DataFrame) -> pl.DataFrame:
    """A 반: 위치·구종·카운트·타석 보정 잔차의 타자별 평균. 경쟁 스윙(타자별 배트 속도 상위 90%)만."""
    a = a.filter(pl.col("bat_speed").is_not_null())
    a = a.with_columns(p10=pl.col("bat_speed").quantile(0.10).over(["batter", "game_year"]))
    a = a.filter(pl.col("bat_speed") >= pl.col("p10"))
    a = a.with_columns(
        xb=pl.col("x_away").clip(-1.5, 1.5).cut([-0.6, -0.2, 0.2, 0.6]),
        zb=pl.col("z_norm").clip(-0.6, 1.6).cut([0.0, 0.33, 0.66, 1.0]),
        g=pl.col("grp").fill_null("XX"),
    )
    keys = ["xb", "zb", "g", "two_k", "stand", "game_year"]
    res = []
    for k, c in BAT7.items():
        res.append((pl.col(c) - pl.col(c).mean().over(keys)).alias(k))
    a = a.with_columns(res)
    agg = [pl.len().alias("nA")] + [pl.col(k).mean() for k in BAT7] + [pl.col("bs").std().alias("bs_sd")] + \
          [pl.col("aa").std().alias("aa_sd")]
    return a.group_by(["batter", "game_year", "stand"]).agg(agg)


def outcomes(b: pl.DataFrame, tag: str) -> pl.DataFrame:
    """상대 헛스윙률(셀/구종 - 타자 전체), 셀별 표본 수, 상대 xwOBAcon."""
    b = b.filter(pl.col("cell").is_not_null())
    base = b.group_by(["batter", "game_year", "stand"]).agg(
        n=pl.len(), w_all=pl.col("whiff").mean(),
        x_all=pl.col("estimated_woba_using_speedangle").mean())
    out = base
    for dim, vals in [("cell", CELLS), ("grp", GRPS)]:
        t = b.filter(pl.col(dim).is_not_null()).group_by(["batter", "game_year", dim]).agg(
            n=pl.len(), w=pl.col("whiff").mean(),
            nx=pl.col("estimated_woba_using_speedangle").is_not_null().sum(),
            x=pl.col("estimated_woba_using_speedangle").mean())
        for v in vals:
            tv = t.filter(pl.col(dim) == v).select(
                "batter", "game_year", pl.col("n").alias(f"n_{v}"), pl.col("w").alias(f"w_{v}"),
                pl.col("nx").alias(f"nx_{v}"), pl.col("x").alias(f"x_{v}"))
            out = out.join(tv, on=["batter", "game_year"], how="left")
    for v in CELLS + GRPS:
        out = out.with_columns(
            (pl.col(f"w_{v}") - pl.col("w_all")).alias(f"rw_{v}"),
            (pl.col(f"x_{v}") - pl.col("x_all")).alias(f"rx_{v}"),
            pl.col(f"n_{v}").fill_null(0), pl.col(f"nx_{v}").fill_null(0))
    return out.rename({c: f"{tag}{c}" for c in out.columns if c not in ("batter", "game_year", "stand")})


def wr2_skill(y, p, base, w):
    m = np.isfinite(y) & (w > 0)
    return 1 - np.sum(w[m] * (y[m] - p[m]) ** 2) / np.sum(w[m] * (y[m] - base[m]) ** 2)


def evaluate(df: pl.DataFrame, feat_cols: list[str], labels: list[str], tgt: str, ncol: str, min_n: int):
    """타자 단위 GroupKFold. 반환: 행렬(관측, 모델, 기준선, 가중치)."""
    y = np.column_stack([df[f"B{tgt}_{v}"].to_numpy().astype(float) for v in labels])
    w = np.column_stack([df[f"B{ncol}_{v}"].to_numpy().astype(float) for v in labels])
    y = np.where(w >= min_n, y, np.nan)
    w = np.where(np.isfinite(y), w, 0.0)
    X = df.select(feat_cols).to_numpy().astype(float) if feat_cols else np.zeros((df.height, 1))
    stand = (df["stand"] == "R").to_numpy()
    groups = df["batter"].to_numpy()
    P, Bz = np.full_like(y, np.nan), np.full_like(y, np.nan)
    for tr, te in GroupKFold(5).split(X, groups=groups):
        mu, sd = np.nanmean(X[tr], 0), np.nanstd(X[tr], 0) + 1e-9
        Xs = np.nan_to_num((X - mu) / sd)
        for j in range(len(labels)):
            for s in (True, False):
                trs, tes = tr[stand[tr] == s], te[stand[te] == s]
                mtr = w[trs, j] > 0
                b = np.average(y[trs, j][mtr], weights=w[trs, j][mtr])
                Bz[tes, j] = b
                if not feat_cols:
                    P[tes, j] = b
                    continue
                r = RidgeCV(alphas=np.logspace(-1, 4, 20)).fit(Xs[trs][mtr], y[trs, j][mtr] - b, sample_weight=w[trs, j][mtr])
                P[tes, j] = b + r.predict(Xs[tes])
    return y, P, Bz, w, groups


def metrics(y, P, Bz, w, groups, boot=1000):
    def core(idx):
        skill = wr2_skill(y[idx].ravel(), P[idx].ravel(), Bz[idx].ravel(), w[idx].ravel())
        hits_m, hits_b = [], []
        for i in idx:
            ok = w[i] > 0
            if ok.sum() < 3:
                continue
            cand = np.where(ok)[0]
            t = cand[np.argmax(y[i, cand])]
            hits_m.append(cand[np.argmax(P[i, cand])] == t)
            hits_b.append(cand[np.argmax(Bz[i, cand])] == t)
        return skill, float(np.mean(hits_m)), float(np.mean(hits_b))
    all_idx = np.arange(len(y))
    s, hm, hb = core(all_idx)
    ug = np.unique(groups)
    by_g = {g: np.where(groups == g)[0] for g in ug}
    bs = []
    for _ in range(boot):
        pick = RNG.choice(ug, len(ug))
        idx = np.concatenate([by_g[g] for g in pick])
        a, b_, c = core(idx)
        bs.append((a, b_ - c))
    bs = np.array(bs)
    ci = lambda v: [round(float(np.percentile(v, 2.5)), 4), round(float(np.percentile(v, 97.5)), 4)]
    return {"skill_R2": round(s, 4), "skill_CI": ci(bs[:, 0]), "top1_model": round(hm, 3),
            "top1_base": round(hb, 3), "top1_gain_CI": ci(bs[:, 1]), "n_rows": int(len(y))}


def reliability(b: pl.DataFrame, labels, dim):
    """정답 자체의 신뢰도: B 반을 다시 경기로 둘로 나눠 상대 헛스윙률 상관(가중)."""
    b = b.with_columns(h2=(pl.col("game_pk").hash(seed=7) % 2))
    o0 = outcomes(b.filter(pl.col("h2") == 0), "B")
    o1 = outcomes(b.filter(pl.col("h2") == 1), "B")
    j = o0.join(o1, on=["batter", "game_year"], suffix="_2")
    rs = []
    for v in labels:
        x, y = j[f"Brw_{v}"].to_numpy(), j[f"Brw_{v}_2"].to_numpy()
        n = np.minimum(j[f"Bn_{v}"].to_numpy(), j[f"Bn_{v}_2"].to_numpy())
        m = np.isfinite(x.astype(float)) & np.isfinite(y.astype(float)) & (n >= MIN_CELL // 2)
        rs.append(float(np.corrcoef(x[m].astype(float), y[m].astype(float))[0, 1]))
    r = float(np.mean(rs))
    return {"split_half_r": round(r, 3), "spearman_brown_full": round(2 * r / (1 + r), 3), "per_label": dict(zip(labels, [round(v, 3) for v in rs]))}


def main(src, out, swap=False):
    out_p = Path(out)
    out_p.mkdir(parents=True, exist_ok=True)
    sw = add_region(pl.read_parquet(src))
    fa, fb = (1, 0) if swap else (0, 1)
    A, B = sw.filter(pl.col("half") == fa), sw.filter(pl.col("half") == fb)
    F = features(A)
    rec = outcomes(add_region(A), "A")  # 기록 기반 비교용 (A 반 실제 성적)
    O = outcomes(B, "B")
    df = (F.join(O, on=["batter", "game_year", "stand"]).join(rec.drop("stand"), on=["batter", "game_year"], how="left")
          .filter((pl.col("nA") >= MIN_A) & (pl.col("Bn") >= MIN_B)))
    # 스위치 타자는 타석 방향별 행이 따로 생김: 정답(B)은 방향 구분 없이 합쳐지므로 제외
    sw_b = df.group_by(["batter", "game_year"]).len().filter(pl.col("len") > 1).select("batter", "game_year")
    df = df.join(sw_b, on=["batter", "game_year"], how="anti")
    rep = {"swap": swap, "rows": df.height, "batters": df["batter"].n_unique(),
           "by_year": {str(k): v for k, v in df.group_by("game_year").len().iter_rows()}}

    sets = {
        "baseline_only": [],
        "bat2 (bat speed, swing length; 2024+2025)": ["bs", "sl", "bs_sd"],
        "bat7 (+attack angle, direction, tilt, contact point; 2025)": ["bs", "sl", "bs_sd", "aa", "ad", "tilt", "ix", "iy", "aa_sd"],
    }
    rep["results"] = {}
    for tname, labels, tgt, ncol, mn in [("whiff_by_cell", CELLS, "rw", "n", MIN_CELL),
                                         ("whiff_by_pitchgroup", GRPS, "rw", "n", MIN_CELL),
                                         ("xwobacon_by_cell", CELLS, "rx", "nx", 15)]:
        rep["results"][tname] = {}
        for sname, cols in sets.items():
            d = df.filter(pl.col("game_year") == 2025) if "2025" in sname and "2024" not in sname else df
            if cols:
                d = d.filter(pl.all_horizontal([pl.col(c).is_not_null() for c in cols]))
            rep["results"][tname][sname] = metrics(*evaluate(d, cols, labels, tgt, ncol, mn))
        # 기록 기반(같은 셀의 A 반 실제 상대 성적)
        rcols = [f"A{tgt}_{v}" for v in labels]
        d = df.with_columns([pl.col(c).fill_null(0.0) for c in rcols])
        rep["results"][tname]["record (A-half actual outcomes)"] = metrics(*evaluate(d, rcols, labels, tgt, ncol, mn))
        # 기록 + 스윙 특징: 스윙 특징이 기록 위에 더하는 정보가 있는지
        d7 = d.filter(pl.col("game_year") == 2025).filter(pl.all_horizontal([pl.col(c).is_not_null() for c in sets[list(sets)[2]]]))
        rep["results"][tname]["record only (2025 rows)"] = metrics(*evaluate(d7, rcols, labels, tgt, ncol, mn))
        rep["results"][tname]["record + bat7 (2025 rows)"] = metrics(*evaluate(d7, rcols + sets[list(sets)[2]], labels, tgt, ncol, mn))
    rep["target_reliability"] = {"whiff_by_cell": reliability(B, CELLS, "cell"), "whiff_by_pitchgroup": reliability(B, GRPS, "grp")}
    name = "results_swap.json" if swap else "results.json"
    (out_p / name).write_text(json.dumps(rep, indent=2, ensure_ascii=False))
    print(json.dumps(rep, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], "--swap" in sys.argv)
