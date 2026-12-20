"""pipeline/coach 공통: 원자료 읽기, 단위 정규화, 이벤트 검사, ICC.

결과 변수(구속·타구 속도·배트 속도·발사각·비거리)는 이 파일에서 읽지 않음.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RESULTS = HERE / "results"
sys.path.insert(0, str(HERE.parent))
import build  # noqa: E402  (힘판 축 부호, C3D 마커 읽기 재사용)

try:
    import pyarrow  # noqa: F401
    CSV_ENGINE = "pyarrow"
except ImportError:
    CSV_ENGINE = "c"

G = 9.81
LBS_TO_KG = 0.45359237
IN_TO_M = 0.0254

# 착지 이벤트: fp_10 = 앞발 수직 힘이 체중 10%를 넘은 순간, fp_100 = 100%를 넘은 순간(힘판 교차 시각과 차이 중앙값 1~3 ms).
# 타격은 토탭(앞발을 가볍게 얹고 기다림) 등으로 fp_100 - fp_10 > 150 ms인 시행이 79개(최대 0.69 s)라 fp_100을 씀.
MOTION = {
    "pitching": {
        "key": "session_pitch", "foot": "fp_10_time", "end": "BR_time", "start": "pkh_time",
        "events": ["pkh_time", "fp_10_time", "fp_100_time", "MER_time", "BR_time", "MIR_time"],
    },
    "hitting": {
        "key": "session_swing", "foot": "fp_100_time", "end": "contact_time", "start": None, "pre_ms": 400.0,
        "events": ["fp_10_time", "fp_100_time", "contact_time"],
    },
}


def raw_dir(motion: str, raw: Path | None = None) -> Path:
    return Path(raw) if raw else ROOT / "data" / "raw" / motion


def c3d_root(motion: str, raw: Path) -> Path | None:
    """C3D가 있는 폴더(그 아래 c3d/{user}/*.c3d). download.sh --c3d 위치, 없으면 data/c3d/{motion}."""
    for p in (raw, ROOT / "data" / "c3d" / motion):
        if (p / "c3d").exists():
            return p
    return None


def read_table(raw: Path, name: str, **kw) -> pd.DataFrame:
    """큰 CSV는 pyarrow로 읽음(수백 MB). CI처럼 pyarrow가 없으면 기본 엔진."""
    return pd.read_csv(raw / f"{name}.csv", engine=CSV_ENGINE, **kw)


def load_meta(motion: str, raw: Path) -> pd.DataFrame:
    """시행별 메타데이터. 단위 정규화: 질량 kg, 키 m, 체중 BW(N). 선수 ID는 문자열."""
    cfg = MOTION[motion]
    key = cfg["key"]
    m = pd.read_csv(raw / "metadata.csv", dtype={"user": str, "session": str})
    poi = pd.read_csv(raw / "poi_metrics.csv")
    if motion == "pitching":
        m = m.merge(poi[[key, "p_throws"]], on=key, how="left")
        out = pd.DataFrame({
            key: m[key], "user": m["user"], "mass_kg": m["session_mass_kg"], "height_m": m["session_height_m"],
            "age": m["age_yrs"], "level": m["playing_level"], "side": m["p_throws"],
        })
    else:
        out = pd.DataFrame({
            key: m[key], "user": m["user"], "mass_kg": m["session_mass_lbs"] * LBS_TO_KG,
            "height_m": m["session_height_in"] * IN_TO_M, "age": m["athlete_age"],
            "level": m["highest_playing_level"], "side": m["hitter_side"],
            "bat_weight_oz": m["bat_weight_oz"], "bat_length_in": m["bat_length_in"],
        })
    out["bw_n"] = out["mass_kg"] * G
    return out.set_index(key)


def first_events(df: pd.DataFrame, motion: str) -> pd.DataFrame:
    """시행별 이벤트 시각(s). 표마다 같은 값이 프레임마다 반복되어 있음."""
    cfg = MOTION[motion]
    return df.groupby(cfg["key"])[cfg["events"]].first()


def valid_events(ev: pd.DataFrame, motion: str) -> pd.Series:
    """이벤트 순서 검사. 투구: 다리 최고점 < 착지 < 레이백 < 릴리스. 타격: 0 < 임팩트 - 착지(fp_100) ≤ 400 ms."""
    if motion == "pitching":
        return (ev["pkh_time"] < ev["fp_10_time"]) & (ev["fp_10_time"] < ev["MER_time"]) & (ev["MER_time"] < ev["BR_time"])
    gap = ev["contact_time"] - ev["fp_100_time"]
    return (gap > 0) & (gap <= 0.4)


def uniform_time(t: np.ndarray) -> np.ndarray:
    """원본 시각은 소수 4자리로 반올림됨(1,080 Hz에서 간격 오차 최대 약 8%). 첫·끝 시각과 프레임 수로 등간격 복원."""
    return np.linspace(t[0], t[-1], len(t))


def lateral_sign(side: str) -> float:
    """좌우 거울 배수. 좌투·좌타는 실험실 y를 뒤집어 오른손 기준으로 맞춤."""
    return -1.0 if side == "L" else 1.0


def icc1(x: np.ndarray, g: np.ndarray) -> float:
    """ICC(1,1): 같은 선수 시행끼리 얼마나 비슷한가. 결측 제외, 시행 2개 이상인 선수만."""
    x = np.asarray(x, dtype=float)
    g = np.asarray(g)
    ok = np.isfinite(x)
    x, g = x[ok], g[ok]
    ug, inv, k = np.unique(g, return_inverse=True, return_counts=True)
    keep = k[inv] >= 2
    x, g = x[keep], g[keep]
    ug, inv, k = np.unique(g, return_inverse=True, return_counts=True)
    if len(ug) < 3:
        return float("nan")
    means = np.bincount(inv, x) / k
    gm = x.mean()
    msb = np.sum(k * (means - gm) ** 2) / (len(ug) - 1)
    msw = np.sum((x - means[inv]) ** 2) / (len(x) - len(ug))
    k0 = (len(x) - (k ** 2).sum() / len(x)) / (len(ug) - 1)
    den = msb + (k0 - 1) * msw
    return float((msb - msw) / den) if den > 0 else float("nan")
