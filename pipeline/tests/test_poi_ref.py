"""poi_ref.attack_angle: 배트 진행 방향의 수직 각도 계산 검사 (합성 궤적)."""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import poi_ref  # noqa: E402


def test_attack_angle_upward_and_downward():
    # 마운드 쪽(+x)으로 1 m 갈 때 위로 tan(10°) m → +10°
    up = np.array([[0.0, 0.0, 0.0], [1.0, 0.0, math.tan(math.radians(10))]])
    assert abs(poi_ref.attack_angle(up, 0, 1) - 10.0) < 1e-9
    down = np.array([[0.0, 0.0, 0.0], [0.0, 1.0, -math.tan(math.radians(5))]])
    assert abs(poi_ref.attack_angle(down, 0, 1) + 5.0) < 1e-9


def test_attack_angle_uses_horizontal_distance():
    # 수평 이동이 x, y로 나뉘어도 합성 거리 기준
    d = np.array([[0.0, 0.0, 0.0], [0.6, 0.8, 1.0]])
    assert abs(poi_ref.attack_angle(d, 0, 1) - 45.0) < 1e-9


def test_attack_angle_out_of_range_is_nan():
    d = np.zeros((3, 3))
    assert math.isnan(poi_ref.attack_angle(d, -1, 1))
    assert math.isnan(poi_ref.attack_angle(d, 1, 3))
    assert math.isnan(poi_ref.attack_angle(d, 2, 1))


def _track(angles_deg: list[float]) -> np.ndarray:
    """구간 k(k → k+1)마다 수평 1 m, 수직 tan(angles_deg[k]) m 이동하는 궤적."""
    pts = [np.zeros(3)]
    for a in angles_deg:
        pts.append(pts[-1] + np.array([1.0, 0.0, math.tan(math.radians(a))]))
    return np.array(pts)


def test_select_window_picks_matching_window_from_grid():
    # 구간마다 다른 각도. 접촉 idx = 20. POI = (idx-5 → idx-4) 구간 각도
    angles = [float(k) for k in range(30)]
    tracks = {f"{p}_1": (_track(angles), 20) for p in range(6)}
    poi = {sid: angles[15] for sid in tracks}
    best = poi_ref.select_window(tracks, poi, set(tracks))
    assert (best["end"], best["span"]) == (-4, 1)
    assert best["median_abs_err_deg"] < 1e-9
    # 격자: 끝 -12..+4(2칸 간격) × 구간 1·3 = 18개
    assert len(poi_ref.WINDOW_GRID) == 18


def test_split_players_keeps_each_player_in_one_half():
    ids = ["1_1", "1_2", "2_1", "3_1", "3_2", "10_1"]
    a, b = poi_ref.split_players(ids)
    assert a | b == set(ids) and not (a & b)
    pa = {poi_ref.player_of(s) for s in a}
    pb = {poi_ref.player_of(s) for s in b}
    assert pa and pb and not (pa & pb)


def test_rounding_never_writes_negative_zero():
    assert math.copysign(1.0, poi_ref.r1(-0.04)) == 1.0
    assert math.copysign(1.0, poi_ref.kmh(-0.01)) == 1.0
