"""Statcast 투구 단위 데이터 → 스윙 테이블 (정합성 검사 포함).

사용: python prep.py <pitches.parquet> <out_dir>
출력: swings.parquet, integrity.json
"""
import hashlib
import json
import sys
from pathlib import Path

import polars as pl

KEY = ["game_pk", "at_bat_number", "pitch_number"]
BAT = ["bat_speed", "swing_length", "attack_angle", "attack_direction", "swing_path_tilt",
       "intercept_ball_minus_batter_pos_x_inches", "intercept_ball_minus_batter_pos_y_inches"]
COLS = KEY + BAT + [
    "game_year", "game_type", "game_date", "batter", "pitcher", "stand", "p_throws", "pitch_type",
    "description", "plate_x", "plate_z", "sz_top", "sz_bot", "balls", "strikes", "release_speed",
    "estimated_woba_using_speedangle", "launch_speed", "type", "hc_x", "events",
]
SWING = {"swinging_strike", "swinging_strike_blocked", "foul", "foul_tip", "hit_into_play"}
WHIFF = {"swinging_strike", "swinging_strike_blocked"}  # foul_tip은 접촉으로 봄
GROUP = {**{k: "FB" for k in ["FF", "SI", "FC"]},
         **{k: "BR" for k in ["SL", "ST", "CU", "KC", "SV", "CS"]},
         **{k: "OS" for k in ["CH", "FS", "FO", "SC"]}}


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 22), b""):
            h.update(b)
    return h.hexdigest()


def main(src: str, out: str):
    src_p, out_p = Path(src), Path(out)
    out_p.mkdir(parents=True, exist_ok=True)
    rep: dict = {"source": str(src_p.name), "sha256": sha256(src_p)}

    raw = (pl.scan_parquet(src_p).select(COLS)
           .filter((pl.col("game_year") >= 2024) & (pl.col("game_type") == "R")).collect())
    rep["rows_raw"] = raw.height

    # 1) 중복 제거: 같은 키 행끼리 배트 트래킹 값이 다르면 충돌로 기록
    g = raw.group_by(KEY)
    conflict = g.agg([(pl.col(c).drop_nulls().n_unique() > 1).alias(c) for c in BAT + ["description", "batter"]])
    rep["dup_conflicts"] = {c: int(conflict[c].sum()) for c in BAT + ["description", "batter"]}
    df = g.agg([pl.col(c).drop_nulls().first() for c in COLS if c not in KEY])
    # 값이 서로 다른 중복(충돌) 투구는 어느 쪽이 맞는지 알 수 없으므로 뺌
    bad = conflict.filter(pl.any_horizontal([pl.col(c) for c in BAT + ["description", "batter"]])).select(KEY)
    rep["dup_conflict_rows_dropped"] = bad.height
    df = df.join(bad, on=KEY, how="anti")
    rep["rows_dedup"] = df.height
    rep["rows_by_year"] = {str(r["game_year"]): r["len"] for r in df.group_by("game_year").len().iter_rows(named=True)}
    rep["last_date"] = {str(r["game_year"]): str(r["d"]) for r in df.group_by("game_year").agg(pl.col("game_date").max().alias("d")).iter_rows(named=True)}

    # 2) 스윙만, 번트 제외
    sw = df.filter(pl.col("description").is_in(list(SWING)))
    rep["swings"] = sw.height
    sw = sw.with_columns(
        whiff=pl.col("description").is_in(list(WHIFF)).cast(pl.Int8),
        grp=pl.col("pitch_type").replace_strict(GROUP, default=None),
        # 바깥쪽이 +: 포수 시점 plate_x, 우타자는 3루 쪽(포수 왼쪽 = -)에 섬
        x_away=pl.when(pl.col("stand") == "R").then(pl.col("plate_x")).otherwise(-pl.col("plate_x")),
        z_norm=(pl.col("plate_z") - pl.col("sz_bot")) / (pl.col("sz_top") - pl.col("sz_bot")),
        two_k=(pl.col("strikes") == 2).cast(pl.Int8),
        # 경기 해시로 A/B 반 나누기 (특징/정답 분리)
        half=pl.col("game_pk").hash(seed=20261218) % 2,
    )

    # 3) 단위·범위 검사
    def rng(c):
        s = sw[c].drop_nulls()
        return {"n": s.len(), "p01": float(s.quantile(0.01)), "p50": float(s.median()), "p99": float(s.quantile(0.99))}
    rep["ranges"] = {c: rng(c) for c in BAT + ["plate_x", "z_norm", "release_speed"]}
    rep["bad_zone"] = int(((sw["sz_top"] - sw["sz_bot"]) <= 0.5).sum())

    # 4) 방향 검사: 바깥 공은 밀어치기(오른쪽 타자 → 우측) 타구가 많아야 함
    bip = sw.filter((pl.col("description") == "hit_into_play") & pl.col("hc_x").is_not_null())
    spray = bip.with_columns(
        pull=pl.when(pl.col("stand") == "R").then(pl.col("hc_x") < 125.42).otherwise(pl.col("hc_x") > 125.42))
    rep["pull_rate_by_x"] = {
        "inside(x<-0.3)": float(spray.filter(pl.col("x_away") < -0.3)["pull"].mean()),
        "away(x>0.3)": float(spray.filter(pl.col("x_away") > 0.3)["pull"].mean()),
    }
    # 어택 디렉션 부호 확인: 용어집은 "+ = 당겨치기"라고 설명하지만 CSV 값은 몸쪽 공에서 음수로 나옴.
    # 즉 이 데이터에서는 "- = 당겨치기"(타석 방향 정규화됨). 모델은 위치 보정 잔차만 쓰므로 부호와 무관.
    ad = sw.filter(pl.col("attack_direction").is_not_null())
    rep["attack_dir_by_x"] = {
        "inside": float(ad.filter(pl.col("x_away") < -0.3)["attack_direction"].mean()),
        "away": float(ad.filter(pl.col("x_away") > 0.3)["attack_direction"].mean()),
    }
    rep["games_by_half"] = {str(r["half"]): r["n"] for r in sw.group_by("half").agg(pl.col("game_pk").n_unique().alias("n")).iter_rows(named=True)}
    rep["ungrouped_pitch_types"] = sw.filter(pl.col("grp").is_null())["pitch_type"].value_counts().sort("count", descending=True).head(10).to_dicts()

    sw.drop(["hc_x", "events"]).write_parquet(out_p / "swings.parquet")
    (out_p / "integrity.json").write_text(json.dumps(rep, indent=2, ensure_ascii=False, default=str))
    print(json.dumps(rep, indent=2, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
