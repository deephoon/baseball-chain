"""추가 분석: (1) 통념 가설 검증(특징 ↔ 셀 상대 헛스윙률 상관), (2) 기록 방식에 필요한 스윙 수.

사용: python extras.py <swings.parquet> <out_dir>
"""
import json
import sys
from pathlib import Path

import numpy as np
import polars as pl

import model as M


def wcorr(x, y, w):
    m = np.isfinite(x) & np.isfinite(y) & (w > 0)
    x, y, w = x[m], y[m], w[m]
    mx, my = np.average(x, weights=w), np.average(y, weights=w)
    c = np.average((x - mx) * (y - my), weights=w)
    return c / np.sqrt(np.average((x - mx) ** 2, weights=w) * np.average((y - my) ** 2, weights=w)), int(m.sum())


def main(src, out):
    sw = M.add_region(pl.read_parquet(src))
    A, B = sw.filter(pl.col("half") == 0), sw.filter(pl.col("half") == 1)
    df = M.features(A).join(M.outcomes(B, "B"), on=["batter", "game_year", "stand"])
    df = df.filter((pl.col("nA") >= M.MIN_A) & (pl.col("Bn") >= M.MIN_B) & (pl.col("game_year") == 2025))
    rng = np.random.default_rng(1)
    # 통념 가설: (특징, 셀/구종, 기대 부호)
    hyps = [("aa", "inH", +1, "어택 앵글이 가파를수록 몸쪽 높은 공 헛스윙↑"),
            ("aa", "midH", +1, "어택 앵글이 가파를수록 가운데 높은 공 헛스윙↑"),
            ("aa", "awayH", +1, "어택 앵글이 가파를수록 바깥 높은 공 헛스윙↑"),
            ("sl", "inH", +1, "스윙이 길수록 몸쪽 높은 공 헛스윙↑"),
            ("sl", "FB", +1, "스윙이 길수록 직구 헛스윙↑"),
            ("tilt", "midH", +1, "스윙 경로가 가파를수록 높은 공 헛스윙↑"),
            ("iy", "BR", +1, "접촉점이 앞일수록(일찍 열림) 브레이킹 헛스윙↑"),
            ("iy", "OS", +1, "접촉점이 앞일수록 체인지업류 헛스윙↑"),
            ("bs", "FB", -1, "배트 속도가 빠를수록 직구 헛스윙↓")]
    res = []
    for f, v, sign, txt in hyps:
        x = df[f].to_numpy().astype(float)
        y = df[f"Brw_{v}"].to_numpy().astype(float)
        w = df[f"Bn_{v}"].to_numpy().astype(float)
        r, n = wcorr(x, y, w)
        bs = []
        for _ in range(1000):
            i = rng.integers(0, len(x), len(x))
            bs.append(wcorr(x[i], y[i], w[i])[0])
        lo, hi = np.percentile(bs, [2.5, 97.5])
        verdict = "지지" if (lo > 0 if sign > 0 else hi < 0) else ("반대" if (hi < 0 if sign > 0 else lo > 0) else "근거 부족")
        res.append({"hypothesis": txt, "feature": f, "label": v, "r": round(r, 3), "CI95": [round(lo, 3), round(hi, 3)], "n": n, "verdict": verdict})

    # 기록 방식: A 반 스윙을 타자마다 N개만 쓰면 정확도가 어떻게 되나
    curve = []
    for n_sw in [50, 100, 200, 400]:
        a_sub = A.with_columns(r=pl.int_range(pl.len()).shuffle(seed=n_sw).over(["batter", "game_year"])).filter(pl.col("r") < n_sw)
        rec = M.outcomes(a_sub, "A")
        base = M.outcomes(B, "B").join(rec.drop("stand"), on=["batter", "game_year"])
        base = base.filter((pl.col("Bn") >= M.MIN_B) & (pl.col("An") >= n_sw * 0.8))
        rcols = [f"Arw_{v}" for v in M.CELLS]
        base = base.with_columns([pl.col(c).fill_null(0.0) for c in rcols])
        mt = M.metrics(*M.evaluate(base, rcols, M.CELLS, "rw", "n", M.MIN_CELL), boot=300)
        curve.append({"swings_logged": n_sw, **mt})
    rep = {"hypotheses_2025": res, "record_curve_whiff_by_cell": curve}
    (Path(out) / "extras.json").write_text(json.dumps(rep, indent=2, ensure_ascii=False))
    print(json.dumps(rep, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
