"""OBP 타격 시행: 스윙별 접촉 위치(코스)와 타구 속도 분석.

OBP 타격 데이터에는 투구 코스·구종·헛스윙 정보가 없음. 대신 배트 스윗스폿의 접촉 순간 위치로
"어디서 맞혔는지"를 구함. 모든 시행은 맞힌 스윙이며 구종은 알 수 없음.

사용: python contact.py <raw_dir> <out_dir>   (raw_dir: landmarks.csv, metadata.csv, poi_metrics.csv)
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


def at(lm: pl.DataFrame, tcol: str, cols: list[str]) -> pl.DataFrame:
    """각 시행에서 tcol 시각에 가장 가까운 프레임."""
    return (lm.with_columns(d=(pl.col("time") - pl.col(tcol)).abs())
            .sort(["session_swing", "d"]).group_by("session_swing", maintain_order=True).first()
            .select(["session_swing", "d"] + cols))


def build(raw: Path) -> pl.DataFrame:
    lm = pl.read_csv(raw / "landmarks.csv")
    meta = pl.read_csv(raw / "metadata.csv", schema_overrides={"user": pl.Utf8, "session": pl.Utf8})
    poi = pl.read_csv(poi_path(raw)).select("session_swing", "bat_speed_mph_contact_x", "attack_angle_contact_x")
    c = at(lm, "contact_time", ["sweet_spot_x", "sweet_spot_y", "sweet_spot_z"]).rename({"d": "d_contact"})
    body = ["lajc", "rajc", "lkjc", "rkjc", "left_hip", "right_hip", "lsjc", "rsjc"]  # 주의: lhjc/rhjc는 손(hand)임
    f = at(lm, "fp_100_time", [f"{b}_{a}" for b in body for a in "xyz"]).rename({"d": "d_fp"})
    df = c.join(f, on="session_swing").join(meta, on="session_swing").join(poi, on="session_swing")
    h = pl.col("session_height_in") * 0.0254
    knee = (pl.col("lkjc_z") + pl.col("rkjc_z")) / 2
    hip = (pl.col("left_hip_z") + pl.col("right_hip_z")) / 2
    sho = (pl.col("lsjc_z") + pl.col("rsjc_z")) / 2
    top = (hip + sho) / 2
    lead_x = pl.when(pl.col("hitter_side") == "R").then(pl.col("lajc_x")).otherwise(pl.col("rajc_x"))
    df = df.with_columns(
        z_norm=(pl.col("sweet_spot_z") - knee) / (top - knee),          # 0 = 무릎, 1 = 존 상단
        lat=((pl.col("sweet_spot_y") - (pl.col("lajc_y") + pl.col("rajc_y")) / 2).abs() / h),  # 발 선에서 떨어진 거리/키
        depth=((pl.col("sweet_spot_x") - lead_x) / h),                  # 앞발보다 투수 쪽이면 +
        ev=pl.col("exit_velo_mph_x"), aa=pl.col("attack_angle_contact_x"), bs=pl.col("bat_speed_mph_contact_x"),
    )
    return df


def qc(df: pl.DataFrame) -> dict:
    return {
        "swings": df.height, "athletes": df["user"].n_unique(),
        "max_frame_gap_contact_s": float(df["d_contact"].max()), "max_frame_gap_fp_s": float(df["d_fp"].max()),
        "ev_missing": int(df["ev"].is_null().sum()),
        "z_norm": [round(float(df["z_norm"].quantile(q)), 2) for q in (0.01, 0.5, 0.99)],
        "lat": [round(float(df["lat"].quantile(q)), 3) for q in (0.01, 0.5, 0.99)],
        "sweet_spot_height_m": [round(float(df["sweet_spot_z"].quantile(q)), 2) for q in (0.01, 0.5, 0.99)],
        # 주의: Statcast에서는 높은 공일수록 어택 앵글이 작음(낮은 공 16°, 높은 공 7°). 여기서는 반대(+)로 나옴.
        # 선수 안에서 어택 앵글은 접촉 깊이(앞에서 맞힐수록 배트가 올라가는 구간)와 r≈0.84로 묶임.
        # 즉 접촉점 높이는 "공의 높이"와 "타이밍"이 섞인 값이라 투구 코스의 깨끗한 대용품이 아님.
        "corr_height_attack_angle": round(float(np.corrcoef(df["z_norm"], df["aa"])[0, 1]), 3),
        "corr_depth_attack_angle": round(float(np.corrcoef(df["depth"], df["aa"])[0, 1]), 3),
        # 접촉점이 몸에서 멀수록(바깥) 접촉이 뒤에서 일어나야 함
        "corr_lat_depth": round(float(np.corrcoef(df["lat"], df["depth"])[0, 1]), 3),
    }


def boot_ci(fn, users, n=2000):
    ug = np.unique(users)
    idx = {u: np.where(users == u)[0] for u in ug}
    vals = []
    for _ in range(n):
        pick = np.concatenate([idx[u] for u in RNG.choice(ug, len(ug))])
        vals.append(fn(pick))
    v = np.array(vals, dtype=float)
    return [round(float(np.nanpercentile(v, 2.5)), 2), round(float(np.nanpercentile(v, 97.5)), 2)]


def main(raw, out):
    out_p = Path(out)
    out_p.mkdir(parents=True, exist_ok=True)
    df = build(Path(raw))
    rep = {"qc": qc(df)}
    df = df.filter(pl.col("ev").is_not_null())
    # 코스 칸: 높이는 존 3등분(0~1), 좌우는 발 선 거리의 3분위(홈플레이트 위치를 모르므로 상대 기준)
    q1, q2 = df["lat"].quantile(1 / 3), df["lat"].quantile(2 / 3)
    df = df.with_columns(
        v=pl.when(pl.col("z_norm") < 1 / 3).then(pl.lit("낮음")).when(pl.col("z_norm") < 2 / 3).then(pl.lit("중간")).otherwise(pl.lit("높음")),
        hz=pl.when(pl.col("lat") < q1).then(pl.lit("몸쪽")).when(pl.col("lat") < q2).then(pl.lit("가운데")).otherwise(pl.lit("바깥")),
    ).with_columns(
        # 선수 안에서의 상대 타구 속도(선수 평균과의 차이): 선수 간 힘 차이를 제거
        rel_ev=pl.col("ev") - pl.col("ev").mean().over("user"),
        n_user=pl.len().over("user"),
    )
    rep["lat_cut"] = [round(float(q1), 3), round(float(q2), 3)]
    users = df["user"].to_numpy()
    rel = df["rel_ev"].to_numpy(); ev = df["ev"].to_numpy()
    z = df["z_norm"].to_numpy(); lat = df["lat"].to_numpy(); aa = df["aa"].to_numpy(); bs = df["bs"].to_numpy()
    V, H = df["v"].to_numpy(), df["hz"].to_numpy()

    # 1) 전체: 코스 칸별 상대 타구 속도
    cells = []
    for v in ["높음", "중간", "낮음"]:
        for h in ["몸쪽", "가운데", "바깥"]:
            m = (V == v) & (H == h)
            if m.sum() < 15:
                cells.append({"v": v, "h": h, "n": int(m.sum()), "rel_ev": None})
                continue
            ci = boot_ci(lambda p: rel[p][m[p]].mean() if m[p].sum() else np.nan, users)
            cells.append({"v": v, "h": h, "n": int(m.sum()), "rel_ev": round(float(rel[m].mean()), 2), "CI": ci,
                          "ev": round(float(ev[m].mean()), 1)})
    rep["cells_all"] = cells

    # 2) 스윙 유형 × 코스: 유형은 선수의 "다른 스윙" 평균으로 정함(자기 스윙 제외 = 누수 방지)
    #    어택 앵글은 접촉 높이의 영향을 먼저 뺌(높은 공일수록 평평해지는 구성 효과)
    A = np.column_stack([np.ones_like(z), z, lat])
    aa_res = aa - A @ np.linalg.lstsq(A, aa, rcond=None)[0]
    bs_res = bs - A @ np.linalg.lstsq(A, bs, rcond=None)[0]

    def loo(x):
        s = {u: (x[users == u].sum(), (users == u).sum()) for u in np.unique(users)}
        return np.array([(s[u][0] - xi) / (s[u][1] - 1) for u, xi in zip(users, x)])
    aa_t, bs_t = loo(aa_res), loo(bs_res)
    zc, lc = z - z.mean(), lat - lat.mean()

    def slope_diff(trait, loc):
        """유형 상위 1/3과 하위 1/3에서 '위치 1표준편차당 상대 타구 속도 변화'의 차이."""
        hi, lo = trait >= np.quantile(trait, 2 / 3), trait <= np.quantile(trait, 1 / 3)
        sd = loc.std()

        def f(p):
            out = []
            for g in (hi, lo):
                q = p[g[p]]
                out.append(np.polyfit(loc[q] / sd, rel[q], 1)[0] if len(q) > 10 else np.nan)
            return out
        a, b = f(np.arange(len(rel)))
        ci = boot_ci(lambda p: (lambda r: r[0] - r[1])(f(p)), users)
        cia = boot_ci(lambda p: f(p)[0], users); cib = boot_ci(lambda p: f(p)[1], users)
        return {"slope_top_third": round(float(a), 2), "CI_top": cia, "slope_bottom_third": round(float(b), 2), "CI_bottom": cib,
                "difference": round(float(a - b), 2), "CI_diff": ci}
    rep["interactions"] = {
        "가파른 스윙(어택 앵글 큼) vs 평평한 스윙 × 접촉 높이": slope_diff(aa_t, zc),
        "가파른 스윙 vs 평평한 스윙 × 몸쪽-바깥": slope_diff(aa_t, lc),
        "빠른 배트 vs 느린 배트 × 접촉 높이": slope_diff(bs_t, zc),
        "빠른 배트 vs 느린 배트 × 몸쪽-바깥": slope_diff(bs_t, lc),
    }
    # 3) 유형별 높이 3칸 표 (읽기 쉬운 형태)
    tab = {}
    for name, g in [("가파른 스윙", aa_t >= np.quantile(aa_t, 2 / 3)), ("평평한 스윙", aa_t <= np.quantile(aa_t, 1 / 3))]:
        tab[name] = {}
        for v in ["높음", "중간", "낮음"]:
            m = g & (V == v)
            tab[name][v] = {"n": int(m.sum()), "rel_ev": round(float(rel[m].mean()), 2) if m.sum() >= 15 else None,
                            "CI": boot_ci(lambda p: rel[p][m[p]].mean() if m[p].sum() else np.nan, users) if m.sum() >= 15 else None}
    rep["type_by_height"] = tab
    rep["swings_per_athlete"] = {"min": int(df["n_user"].min()), "median": float(df["n_user"].median()), "max": int(df["n_user"].max())}

    out_cols = ["session_swing", "user", "hitter_side", "highest_playing_level", "v", "hz", "z_norm", "lat", "depth", "ev", "rel_ev", "aa", "bs"]
    df.select(out_cols).with_columns(pl.col(pl.Float64).round(3)).write_csv(out_p / "contact_by_swing.csv")
    (out_p / "contact.json").write_text(json.dumps(rep, indent=2, ensure_ascii=False))
    print(json.dumps(rep, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
