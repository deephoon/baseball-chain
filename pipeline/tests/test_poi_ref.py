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
