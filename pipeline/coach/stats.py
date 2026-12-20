"""PREREG.md 방법에 쓰는 통계 함수. 모두 선수 단위(재표본·순열의 단위 = 선수).

partial_r      체중·키 등 통제 변수 잔차끼리 Pearson r
perm_p         선수끼리 결과 잔차를 섞는 순열 p (양측)
boot_athletes  선수를 복원 추출한 부트스트랩 표본(시행은 선수째로 따라감)
bh_q           Benjamini-Hochberg 보정 p(q 값)
pct_excl       같은 선수 시행을 모두 뺀 기준 분포에서의 백분위
run_masses     연속 군집(부호 같은 문턱 초과 점)의 질량, 순열 행렬도 한 번에
"""
from __future__ import annotations

import numpy as np


def design(*cols: np.ndarray) -> np.ndarray:
    """절편 포함 설계 행렬."""
    return np.column_stack([np.ones(len(cols[0]))] + [np.asarray(c, float) for c in cols])


def residual(y: np.ndarray, Z: np.ndarray) -> np.ndarray:
    """최소제곱 잔차. y는 (n,) 또는 (n, k)."""
    beta = np.linalg.lstsq(Z, y, rcond=None)[0]
    return y - Z @ beta


def corr(a: np.ndarray, b: np.ndarray) -> float:
    a, b = a - a.mean(), b - b.mean()
    den = np.sqrt((a @ a) * (b @ b))
    return float(a @ b / den) if den > 0 else float("nan")


def partial_r(x: np.ndarray, y: np.ndarray, Z: np.ndarray) -> float:
    return corr(residual(x, Z), residual(y, Z))


def perm_p(xr: np.ndarray, yr: np.ndarray, n_perm: int, rng: np.random.Generator) -> float:
    """잔차 xr, yr에서 yr를 선수끼리 섞음. p = (1 + |r_순열| >= |r| 횟수) / (1 + n_perm)."""
    xr = (xr - xr.mean()) / np.linalg.norm(xr - xr.mean())
    yc = yr - yr.mean()
    yc = yc / np.linalg.norm(yc)
    r0 = abs(float(xr @ yc))
    idx = np.argsort(rng.random((n_perm, len(yc))), axis=1)
    rp = np.abs(yc[idx] @ xr)
    return float((1 + np.sum(rp >= r0 - 1e-12)) / (1 + n_perm))


def boot_athletes(n_athletes: int, n_boot: int, rng: np.random.Generator) -> np.ndarray:
    """(n_boot, n_athletes) 선수 위치 복원 추출."""
    return rng.integers(0, n_athletes, size=(n_boot, n_athletes))


def expand(groups: list[np.ndarray], pick: np.ndarray) -> np.ndarray:
    """선수 위치 표본 → 그 선수들의 시행 위치를 모두 이어 붙임(같은 선수가 두 번 뽑히면 두 번)."""
    return np.concatenate([groups[i] for i in pick]) if len(pick) else np.array([], int)


def ci95(v) -> list[float]:
    v = np.asarray(v, float)
    v = v[np.isfinite(v)]
    return [float(np.percentile(v, 2.5)), float(np.percentile(v, 97.5))] if len(v) else [float("nan")] * 2


def bh_q(p) -> np.ndarray:
    """BH 보정 p. q_i = min_{j>=i}(p_(j) m / j), 1 이하."""
    p = np.asarray(p, float)
    m = len(p)
    order = np.argsort(p)
    adj = p[order] * m / np.arange(1, m + 1)
    adj = np.minimum.accumulate(adj[::-1])[::-1]
    q = np.empty(m)
    q[order] = np.minimum(adj, 1.0)
    return q


def pct_excl(x: np.ndarray, athletes: np.ndarray) -> np.ndarray:
    """시행마다 백분위 = 100 × (작은 값 + 같은 값 × 0.5) / 기준 수. 기준 = 다른 선수의 유효 시행."""
    x = np.asarray(x, float)
    athletes = np.asarray(athletes)
    out = np.full(len(x), np.nan)
    ok = np.isfinite(x)
    xs, us = x[ok], athletes[ok]
    other = us[None, :] != us[:, None]
    less = ((xs[None, :] < xs[:, None]) & other).sum(1)
    tie = ((xs[None, :] == xs[:, None]) & other).sum(1)
    n = other.sum(1)
    with np.errstate(invalid="ignore", divide="ignore"):
        out[ok] = np.where(n > 0, 100.0 * (less + 0.5 * tie) / n, np.nan)
    return out


def run_masses(T: np.ndarray, thr: float, valid: np.ndarray | None = None):
    """T (행, 점) t 값. 문턱 |t| > thr이고 부호가 같은 연속 점 = 군집, 질량 = t의 합.
    반환: (행마다 최대 |질량|, 첫 행의 군집 목록 [(시작, 끝, 질량)]). valid=False 점은 군집에서 뺌."""
    T = np.atleast_2d(T)
    S = np.sign(T) * (np.abs(T) > thr)
    if valid is not None:
        S = S * valid[None, :]
    rows, P = S.shape
    # 행 경계를 끊기 위해 각 행 끝에 0을 붙여 평탄화
    Sp = np.concatenate([S, np.zeros((rows, 1))], axis=1).ravel()
    Tp = np.concatenate([T, np.zeros((rows, 1))], axis=1).ravel()
    start = np.r_[True, Sp[1:] != Sp[:-1]]
    rid = np.cumsum(start) - 1
    mass = np.bincount(rid, weights=Tp * (Sp != 0))
    run_sign = Sp[start]
    run_row = (np.flatnonzero(start)) // (P + 1)
    absm = np.where(run_sign != 0, np.abs(mass), 0.0)
    mx = np.zeros(rows)
    np.maximum.at(mx, run_row, absm)
    first = []
    pos = np.flatnonzero(start)
    for k in np.flatnonzero((run_row == 0) & (run_sign != 0)):
        s = int(pos[k])
        e = int(pos[k + 1] - 1) if k + 1 < len(pos) else P - 1
        first.append((s, min(e, P - 1), float(mass[k])))
    return mx, first
