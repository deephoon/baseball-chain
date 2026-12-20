"""POI 지표 전체(투구 81, 타격 127)와 파생 지표(features.py)를 use / duplicate / exclude로 분류.

결과 변수(구속, 타구 속도, 배트 속도와 그 대체 측정)는 어떤 계산에도 넣지 않음. 상관은 후보끼리만 계산.
판정 순서:
  1. 규칙 제외: 식별자·결과·결과 인접·부하·정의 미상·알려진 불안정(RULES_*, 근거는 reason)
  2. 결측률 > 20% 제외
  3. 선수 평균 신뢰도(ICC를 선수당 시행 수 중앙값으로 Spearman-Brown 보정) < 0.7 제외
  4. 중복: 시행 단위 |r| > 0.98 → 하나만 남김(정해 둔 짝 > K-Vest 아닌 쪽 > swing_max > ICC 높은 쪽)
  5. 공선성 묶음: 선수 평균 |r| > 0.7, 완전 연결(묶음 안 모든 짝이 0.7 초과). 대표 = ICC 최고

사용: python -I pipeline/coach/catalog.py [--raw-root data/raw]   (features.py 먼저 실행)
출력: pipeline/coach/results/catalog.json
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import MOTION, RESULTS, icc1, load_meta, raw_dir  # noqa: E402
from features import FEATURES  # noqa: E402

MISS_MAX = 0.20
MEAN_REL_MIN = 0.70
DUP_R = 0.98
CLUSTER_R = 0.70

# 단위 정규화: 원 단위 → (변환 이름, 정규화 단위)
NORM = {
    "N": ("bw", "N/BW"), "J": ("kg", "J/kg"), "N·m": ("bwh", "N·m/(BW·H)"), "s": ("ms", "ms"),
}

# 근거 규칙(REVIEW R-01, docs/DESIGN_V3_SPEC.md 근거 라벨): 장비가 직접 잰 값만 실측
# - 실측: 구속 · 타구 속도 · 배트 센서(Blast) 속도 · 힘판 힘 최대값(원값, 체중 나눔 포함)
# - 계산: 그 밖에 마커 좌표 · 힘판 값으로 구한 각도 · 각속도 · 시간 · 적분 · 에너지
# 아래 표의 근거 칸은 초안이고 최종 근거는 evidence_of()가 정함
MEASURED = {"pitch_speed_mph", "exit_velo_mph_x", "blast_bat_speed_mph_x", "lead_vert_peak"}
MEASURED_RE = re.compile(r"^(lead|rear)_grf_(x|y|z|mag)_max$")


def evidence_of(code: str, draft: str) -> str:
    """지표 근거 라벨. 식별자(빈 값) · 추정은 그대로, 실측은 MEASURED 규칙만, 나머지는 계산."""
    if draft in ("", "추정"):
        return draft
    return "실측" if code in MEASURED or MEASURED_RE.match(code) else "계산"


# ── 투구: 열마다 (이름, 원 단위, 국면, 부위, 근거). 상태 규칙은 RULES_P
P = {
    "session_pitch": ("시행 ID", "", "", "", ""), "session": ("세션 ID", "", "", "", ""),
    "p_throws": ("던지는 손", "", "", "", ""), "pitch_type": ("구종", "", "", "", ""),
    "pitch_speed_mph": ("구속", "mph", "릴리스", "공", "실측"),
    "max_shoulder_internal_rotational_velo": ("어깨 최고 내회전 속도", "deg/s", "릴리스 직후", "던지는 팔", "실측"),
    "max_elbow_extension_velo": ("팔꿈치 최고 펴는 속도", "deg/s", "릴리스 직전", "던지는 팔", "실측"),
    "max_torso_rotational_velo": ("몸통 최고 회전 속도", "deg/s", "착지→릴리스", "몸통", "실측"),
    "max_rotation_hip_shoulder_separation": ("최대 골반-어깨 분리(POI)", "deg", "착지 전후", "골반·몸통", "실측"),
    "max_elbow_flexion": ("최대 팔꿈치 굽힘", "deg", "착지→릴리스", "던지는 팔", "실측"),
    "max_shoulder_external_rotation": ("최대 어깨 외회전(레이백)", "deg", "레이백", "던지는 팔", "실측"),
    "elbow_flexion_fp": ("착지 때 팔꿈치 굽힘", "deg", "착지", "던지는 팔", "실측"),
    "elbow_pronation_fp": ("착지 때 아래팔 회내", "deg", "착지", "던지는 팔", "실측"),
    "rotation_hip_shoulder_separation_fp": ("착지 때 골반-어깨 분리(POI)", "deg", "착지", "골반·몸통", "실측"),
    "shoulder_horizontal_abduction_fp": ("착지 때 어깨 수평 벌림", "deg", "착지", "던지는 팔", "실측"),
    "shoulder_abduction_fp": ("착지 때 어깨 벌림", "deg", "착지", "던지는 팔", "실측"),
    "shoulder_external_rotation_fp": ("착지 때 어깨 외회전", "deg", "착지", "던지는 팔", "실측"),
    "lead_knee_extension_angular_velo_fp": ("착지 때 앞무릎 펴는 속도", "deg/s", "착지", "앞다리", "실측"),
    "lead_knee_extension_angular_velo_br": ("릴리스 때 앞무릎 펴는 속도", "deg/s", "릴리스", "앞다리", "실측"),
    "lead_knee_extension_angular_velo_max": ("앞무릎 최고 펴는 속도", "deg/s", "착지→릴리스", "앞다리", "실측"),
    "torso_anterior_tilt_fp": ("착지 때 몸통 앞 숙임", "deg", "착지", "몸통", "실측"),
    "torso_lateral_tilt_fp": ("착지 때 몸통 옆 기울기", "deg", "착지", "몸통", "실측"),
    "torso_rotation_fp": ("착지 때 몸통 회전", "deg", "착지", "몸통", "실측"),
    "pelvis_anterior_tilt_fp": ("착지 때 골반 앞 기울기", "deg", "착지", "골반", "실측"),
    "pelvis_lateral_tilt_fp": ("착지 때 골반 옆 기울기", "deg", "착지", "골반", "실측"),
    "pelvis_rotation_fp": ("착지 때 골반 회전", "deg", "착지", "골반", "실측"),
    "max_cog_velo_x": ("무게중심 최고 전진 속도", "m/s", "스트라이드", "전신", "실측"),
    "torso_rotation_min": ("몸통 최대 반대 회전(꼬임)", "deg", "다리 들기→착지", "몸통", "실측"),
    "max_pelvis_rotational_velo": ("골반 최고 회전 속도", "deg/s", "착지 전후", "골반", "실측"),
    "glove_shoulder_horizontal_abduction_fp": ("착지 때 글러브 팔 어깨 수평 벌림", "deg", "착지", "글러브 팔", "실측"),
    "glove_shoulder_abduction_fp": ("착지 때 글러브 팔 어깨 벌림", "deg", "착지", "글러브 팔", "실측"),
    "glove_shoulder_external_rotation_fp": ("착지 때 글러브 팔 어깨 외회전", "deg", "착지", "글러브 팔", "실측"),
    "glove_shoulder_abduction_mer": ("레이백 때 글러브 팔 어깨 벌림", "deg", "레이백", "글러브 팔", "실측"),
    "elbow_flexion_mer": ("레이백 때 팔꿈치 굽힘", "deg", "레이백", "던지는 팔", "실측"),
    "torso_anterior_tilt_mer": ("레이백 때 몸통 앞 숙임", "deg", "레이백", "몸통", "실측"),
    "torso_lateral_tilt_mer": ("레이백 때 몸통 옆 기울기", "deg", "레이백", "몸통", "실측"),
    "torso_rotation_mer": ("레이백 때 몸통 회전", "deg", "레이백", "몸통", "실측"),
    "elbow_varus_moment": ("팔꿈치 내반 모멘트 최고", "N·m", "레이백 전후", "던지는 팔", "계산"),
    "shoulder_internal_rotation_moment": ("어깨 내회전 모멘트 최고", "N·m", "레이백 전후", "던지는 팔", "계산"),
    "torso_anterior_tilt_br": ("릴리스 때 몸통 앞 숙임", "deg", "릴리스", "몸통", "실측"),
    "torso_lateral_tilt_br": ("릴리스 때 몸통 옆 기울기", "deg", "릴리스", "몸통", "실측"),
    "torso_rotation_br": ("릴리스 때 몸통 회전", "deg", "릴리스", "몸통", "실측"),
    "lead_knee_extension_from_fp_to_br": ("착지→릴리스 앞무릎 펴진 각도", "deg", "착지→릴리스", "앞다리", "실측"),
    "cog_velo_pkh": ("다리 최고점 때 무게중심 전진 속도", "m/s", "다리 최고점", "전신", "실측"),
    "stride_length": ("보폭(키 대비)", "fraction", "착지", "다리", "실측"),
    "stride_angle": ("보폭 방향(+ = 몸 건너 디딤)", "deg", "착지", "다리", "실측"),
    "arm_slot": ("팔 각도(암 슬롯)", "deg", "릴리스", "던지는 팔", "실측"),
    "timing_peak_torso_to_peak_pelvis_rot_velo": ("골반→몸통 최고 회전 속도 시간차", "s", "착지→릴리스", "골반·몸통", "실측"),
    "max_shoulder_horizontal_abduction": ("최대 어깨 수평 벌림(팔 뒤로 당김)", "deg", "착지 전후", "던지는 팔", "실측"),
    "pelvis_lumbar_transfer_fp_br": ("골반→몸통 에너지 전달", "J", "착지→릴리스", "골반·몸통", "계산"),
    "thorax_distal_transfer_fp_br": ("몸통→던지는 어깨 에너지 전달", "J", "착지→릴리스", "몸통·던지는 팔", "계산"),
    "rear_grf_x_max": ("뒷발 최고 전진 미는 힘", "N", "스트라이드", "뒷다리", "실측"),
    "rear_grf_y_max": ("뒷발 최고 옆 미는 힘", "N", "스트라이드", "뒷다리", "실측"),
    "rear_grf_z_max": ("뒷발 최고 수직력", "N", "스트라이드", "뒷다리", "실측"),
    "rear_grf_mag_max": ("뒷발 최고 합력", "N", "스트라이드", "뒷다리", "실측"),
    "rear_grf_angle_at_max": ("뒷발 최고 합력 때 힘 방향 각도", "deg", "스트라이드", "뒷다리", "실측"),
    "lead_grf_x_max": ("앞발 최고 제동력", "N", "착지→릴리스", "앞다리", "실측"),
    "lead_grf_y_max": ("앞발 최고 옆 제동력", "N", "착지→릴리스", "앞다리", "실측"),
    "lead_grf_z_max": ("앞발 최고 수직력", "N", "착지→릴리스", "앞다리", "실측"),
    "lead_grf_mag_max": ("앞발 최고 합력", "N", "착지→릴리스", "앞다리", "실측"),
    "lead_grf_angle_at_max": ("앞발 최고 합력 때 힘 방향 각도", "deg", "착지→릴리스", "앞다리", "실측"),
    "peak_rfd_rear": ("뒷발 최고 힘 증가율", "N/s", "스트라이드", "뒷다리", "실측"),
    "peak_rfd_lead": ("앞발 최고 힘 증가율", "N/s", "착지", "앞다리", "실측"),
}
_JOINT_KO = {"shoulder": ("던지는 어깨", "던지는 팔"), "elbow": ("던지는 팔꿈치", "던지는 팔"), "lead_hip": ("앞 고관절", "앞다리"),
             "lead_knee": ("앞무릎", "앞다리"), "rear_hip": ("뒤 고관절", "뒷다리"), "rear_knee": ("뒷무릎", "뒷다리")}
_FLOW_KO = {"transfer": "에너지 전달", "generation": "에너지 생성", "absorption": "에너지 흡수"}
for _j, (_ko, _body) in _JOINT_KO.items():
    _win, _ph = ("pkh_fp", "다리 최고점→착지") if _j.startswith("rear") else ("fp_br", "착지→릴리스")
    for _f, _fko in _FLOW_KO.items():
        P[f"{_j}_{_f}_{_win}"] = (f"{_ko} {_fko}({_ph})", "J", _ph, _body, "계산")

RULES_P = {
    "session_pitch": "식별자", "session": "식별자", "p_throws": "범주(던지는 손): 공변량으로만 사용",
    "pitch_type": "단일 값(모두 FF)", "pitch_speed_mph": "결과 변수",
    "max_shoulder_internal_rotational_velo": "결과 인접(코칭 후보 아님): 팔 최종 출력",
    "max_elbow_extension_velo": "결과 인접(코칭 후보 아님): 팔 최종 출력",
    "elbow_varus_moment": "부하 지표(코칭 후보 아님): E에서 N·m/(BW·H), 구속 보정 후 정보로만",
    "shoulder_internal_rotation_moment": "부하 지표(코칭 후보 아님): E에서 N·m/(BW·H), 구속 보정 후 정보로만",
    "lead_knee_extension_angular_velo_fp": "불안정: 착지 순간 값, 시행 SD 178~207 deg/s, 음수·양수 모두 나옴(하위 1% -402, 상위 1% 524)",
    "peak_rfd_rear": "단위 혼재: 6개 세션 29개 시행만 약 1,000배 큰 값(중앙값 9.7, 이 시행들 7,855~16,303)",
    "peak_rfd_lead": "단위 혼재: 같은 29개 시행만 약 1,000배 큰 값(중앙값 74, 이 시행들 77,358~144,367)",
    "rear_grf_y_max": "좌우 부호 처리 의심: 중앙값 우투 94 N, 좌투 168 N(앞발 y는 202 vs 207로 같음)",
    "elbow_transfer_fp_br": "결과 인접(코칭 후보 아님): 팔꿈치를 지나 아래팔·손으로 간 에너지(팔 최종 출력)",
    "shoulder_transfer_fp_br": "결과 인접(코칭 후보 아님): 어깨를 지나 던지는 팔로 간 에너지(팔 최종 출력)",
}
# 파생 지표 규칙
RULES_D = {
    "bat_path_swing": "결과 인접(코칭 후보 아님): 배트 헤드 경로 / 배트 가속 시간 = 평균 배트 속도라 결과와 정의상 엮임",
    **{f"ef_t_{s}": "간격(ef_gap_*)의 재료. 릴리스 기준 시각 자체는 해석 기준이 아님" for s in ("pelvis", "trunk", "upperarm", "forearm")},
}

# ── 타격: 이름 규칙으로 생성 + 개별 지정
H_SPECIAL = {
    "session_swing": ("시행 ID", "", "", "", ""), "session": ("세션 ID", "", "", "", ""),
    "exit_velo_mph_x": ("타구 속도", "mph", "임팩트", "공", "실측"),
    "blast_bat_speed_mph_x": ("배트 속도(Blast 센서)", "mph", "임팩트", "배트", "실측"),
    "bat_speed_mph_contact_x": ("임팩트 배트 속도(마커)", "mph", "임팩트", "배트", "실측"),
    "sweet_spot_velo_mph_contact_x": ("임팩트 스윗스폿 속도 x(투수 쪽)", "mph", "임팩트", "배트", "실측"),
    "sweet_spot_velo_mph_contact_y": ("임팩트 스윗스폿 속도 y(당기는 쪽)", "mph", "임팩트", "배트", "실측"),
    "sweet_spot_velo_mph_contact_z": ("임팩트 스윗스폿 속도 z(위)", "mph", "임팩트", "배트", "실측"),
    "bat_speed_mph_max_x": ("최고 배트 속도", "mph", "스윙", "배트", "실측"),
    "bat_speed_xy_max_x": ("배트 최고 각속도(xy)", "deg/s", "스윙", "배트", "실측"),
    "bat_max_x": ("배트 각속도 최대(좌우 판별용)", "deg/s", "스윙", "배트", "실측"),
    "bat_min_x": ("배트 각속도 최소(좌우 판별용)", "deg/s", "스윙", "배트", "실측"),
    "attack_angle_contact_x": ("임팩트 어택 앵글", "deg", "임팩트", "배트", "실측"),
    "bat_torso_angle_connection_x": ("다운스윙 시작 때 배트-몸통 각도(얼리 커넥션)", "deg", "다운스윙 시작", "배트·몸통", "실측"),
    "bat_torso_angle_ds_x": ("다운스윙 시작 때 배트-몸통 각도 x", "deg", "다운스윙 시작", "배트·몸통", "실측"),
    "bat_torso_angle_ds_y": ("다운스윙 시작 때 배트-몸통 각도 y", "deg", "다운스윙 시작", "배트·몸통", "실측"),
    "bat_torso_angle_ds_z": ("다운스윙 시작 때 배트-몸통 각도 z", "deg", "다운스윙 시작", "배트·몸통", "실측"),
    "hand_speed_blast_bat_mph_max_x": ("최고 손 속도(Blast 방식)", "mph", "스윙", "손", "실측"),
    "max_cog_velo_x": ("무게중심 최고 전진 속도", "m/s", "스트라이드", "전신", "실측"),
}
RULES_H = {
    "session_swing": "식별자", "session": "식별자",
    "exit_velo_mph_x": "결과 변수(D에서 기술만)", "bat_speed_mph_contact_x": "결과 변수(1차)",
    "blast_bat_speed_mph_x": "결과 변수(배트 속도 다른 측정)", "bat_speed_mph_max_x": "결과 변수(배트 속도 다른 측정)",
    "sweet_spot_velo_mph_contact_x": "결과 변수 성분(배트 속도 분해)", "sweet_spot_velo_mph_contact_y": "결과 변수 성분(배트 속도 분해)",
    "sweet_spot_velo_mph_contact_z": "결과 변수 성분(배트 속도 분해)",
    "bat_speed_xy_max_x": "결과 인접(코칭 후보 아님): 배트 회전 속도",
    "hand_speed_blast_bat_mph_max_x": "결과 인접(코칭 후보 아님): 손 속도(mph, 사전 표기 deg/s는 오기)",
    "bat_max_x": "좌우 판별용 값(사전 설명)", "bat_min_x": "좌우 판별용 값(사전 설명)",
    "bat_torso_angle_ds_x": "축 정의 미기재(convention not reported), 좌우 부호 미보정(중앙값 우 -109 / 좌 +65)",
    "bat_torso_angle_ds_z": "축 정의 미기재(convention not reported), 좌우 부호 미보정(중앙값 우 +43 / 좌 -36)",
}
H_DUP_RULE = {"bat_torso_angle_ds_y": "bat_torso_angle_connection_x"}  # 사전 설명: 같은 값

SEG_KO = {"torso_pelvis": "몸통-골반 분리", "pelvis": "골반", "torso": "몸통", "x_factor": "몸통-골반 분리(K-Vest)",
          "pelvis_angle": "골반(K-Vest)", "torso_angle": "몸통(K-Vest)", "rear_elbow": "뒷팔 팔꿈치", "rear_hip": "뒤 고관절",
          "rear_shoulder": "뒷팔 어깨", "lead_knee": "앞무릎", "lead_wrist": "앞손목"}
BODY_KO = {"torso_pelvis": "골반·몸통", "pelvis": "골반", "torso": "몸통", "x_factor": "골반·몸통", "pelvis_angle": "골반",
           "torso_angle": "몸통", "rear_elbow": "뒷팔", "rear_hip": "뒷다리", "rear_shoulder": "뒷팔", "lead_knee": "앞다리",
           "lead_wrist": "앞팔"}
EV_KO = {"fm": ("첫 움직임", "첫 움직임 때"), "fp": ("착지", "착지 때"), "launchpos": ("착지", "착지(런치 자세) 때"),
         "loadedpos": ("로드", "로드 자세 때"), "load_max": ("로드", "로드 구간 최대"),
         "stride_max": ("스트라이드", "스트라이드 구간(로드→착지) 최대"), "stride_max_velo": ("스트라이드", "스트라이드 구간 최대"),
         "swing_max": ("스윙", "스윙 구간(로드→임팩트) 최대"), "swing_max_velo": ("스윙", "스윙 구간 최대"),
         "seq_max": ("스윙", "첫 움직임→임팩트 최대"), "max": ("스윙", "첫 움직임→임팩트 최대"),
         "maxhss": ("최대 분리", "골반-어깨 분리 최대 순간"), "hs": ("뒤꿈치 닿음", "뒤꿈치 닿을 때")}
SEG_AXIS = {"x": "앞뒤 기울기", "y": "옆 기울기", "z": "회전"}
JOINT_AXIS = {"x": "굽힘(x)", "y": "벌림(y)", "z": "회전(z)"}


def hitting_spec(col: str, desc: str) -> tuple:
    """타격 POI 열 이름 → (이름, 원 단위, 국면, 부위, 근거). 축은 사전 설명 괄호 우선(단일 값 열의 _x는 병합 흔적)."""
    if col in H_SPECIAL:
        return H_SPECIAL[col]
    m = re.match(r"^(pelvis|torso)_angular_velocity_(\w+?)_x$", col)
    if m:
        ph, ev = EV_KO[m.group(2)]
        return (f"{SEG_KO[m.group(1)]} 회전 속도: {ev}", "deg/s", ph, BODY_KO[m.group(1)], "실측")
    m = re.match(r"^(hand|upper_arm)_speed_mag_(\w+?)_x$", col)
    if m:
        seg = "손 분절" if m.group(1) == "hand" else "리드 팔 위팔 분절(추정)"
        ph, ev = EV_KO[m.group(2)]
        return (f"{seg} 각속도 크기: {ev}", "deg/s", ph, "손" if m.group(1) == "hand" else "앞팔", "실측")
    m = re.match(r"^(torso_pelvis|pelvis_angle|torso_angle|x_factor|pelvis|torso|rear_elbow|rear_hip|rear_shoulder|lead_knee|lead_wrist)"
                 r"_(fm|fp|hs|launchpos|loadedpos|load_max|stride_max|swing_max)_([xyz])$", col)
    if not m:
        raise KeyError(f"타격 열 이름 규칙 없음: {col}")
    seg, ev, ax = m.groups()
    found = re.findall(r"\(([xyz])\)", desc)
    ax = found[0] if found else ax
    segment = seg in ("torso_pelvis", "pelvis_angle", "torso_angle", "x_factor", "pelvis", "torso")
    axis = SEG_AXIS[ax] if segment else JOINT_AXIS[ax]
    if seg == "rear_elbow" and ax == "z":
        axis = "아래팔 회내·회외(z)"
    ph, evk = EV_KO[ev]
    return (f"{evk} {SEG_KO[seg]} {axis}", "deg", ph, BODY_KO[seg], "실측")


def hitting_rule(col: str) -> str | None:
    if col in RULES_H:
        return RULES_H[col]
    if "_hs_" in col:
        return "hs(뒤꿈치 닿음) 이벤트 정의 없음, 전체 신호에도 해당 이벤트 없음"
    if col == "hand_speed_mag_fm_x":
        return "첫 움직임 정의 문턱값(중앙값 103, 하위 1% 100 deg/s)이라 정보 없음"
    if re.match(r"^hand_speed_mag_(max|seq_max|swing_max_velo)_x$", col):
        return "결과 인접(코칭 후보 아님): 손 분절 최고 각속도(배트를 쥔 분절)"
    if re.match(r"^(pelvis_angular_velocity|torso_angular_velocity|hand_speed_mag|upper_arm_speed_mag)_(fm|fp|stride_max|stride_max_velo)_x$", col):
        return "불안정: 첫 움직임·착지 순간(또는 그때까지 최대) 각속도. 이벤트 시점 흔들림에 민감, 음수 값 포함"
    return None


def normalize(values: pd.Series, unit: str, meta: pd.DataFrame) -> tuple[pd.Series, str]:
    """원 단위 → 정규화 값. N → 체중 배수, J → J/kg, N·m → N·m/(BW·H), s → ms."""
    if unit not in NORM:
        return values, unit
    how, out_unit = NORM[unit]
    m = meta.reindex(values.index)
    if how == "bw":
        return values / m["bw_n"], out_unit
    if how == "kg":
        return values / m["mass_kg"], out_unit
    if how == "bwh":
        return values / (m["bw_n"] * m["height_m"]), out_unit
    return values * 1000.0, out_unit


def complete_linkage(R: np.ndarray, thr: float) -> list[list[int]]:
    """|r| 행렬로 완전 연결 묶기: 두 묶음의 가장 약한 짝도 thr 초과일 때만 합침."""
    groups = [[i] for i in range(len(R))]
    A = np.abs(np.nan_to_num(R, nan=0.0))
    while True:
        best, pair = thr, None
        for a in range(len(groups)):
            for b in range(a + 1, len(groups)):
                link = A[np.ix_(groups[a], groups[b])].min()
                if link > best:
                    best, pair = link, (a, b)
        if pair is None:
            return groups
        a, b = pair
        groups[a] += groups.pop(b)


def prefer(a: str, b: str, st: dict) -> str:
    """중복 짝에서 남길 열."""
    for x, y in ((a, b), (b, a)):
        if H_DUP_RULE.get(y) == x:
            return x
    kv = lambda c: c.startswith(("pelvis_angle_", "torso_angle_", "x_factor_"))
    if kv(a) != kv(b):
        return b if kv(a) else a
    sm = lambda c: "swing_max" in c
    if sm(a) != sm(b):
        return a if sm(a) else b
    ka = (-(st[a]["icc"] or -1), st[a]["missing_rate"], len(a), a)
    kb = (-(st[b]["icc"] or -1), st[b]["missing_rate"], len(b), b)
    return a if ka <= kb else b


def r4(x):
    return None if x is None or not np.isfinite(x) else round(float(x), 4)


def classify(motion: str, raw: Path) -> dict:
    cfg = MOTION[motion]
    key = cfg["key"]
    meta = load_meta(motion, raw)
    poi = pd.read_csv(raw / "poi_metrics.csv").set_index(key)
    dd = pd.read_csv(raw / "data_dictionary.csv")
    desc = dict(zip(dd["column"], dd["description"]))
    feat = pd.read_csv(RESULTS / f"features_{motion}.csv", dtype={"user": str}).set_index(key)
    users = meta["user"].reindex(poi.index)
    k_med = float(users.value_counts().median())

    entries, values = {}, {}
    for col in [poi.index.name, *poi.columns]:
        if motion == "pitching":
            name, unit, phase, body, evid = P[col]
            rule = RULES_P.get(col)
        else:
            name, unit, phase, body, evid = hitting_spec(col, desc.get(col, ""))
            rule = hitting_rule(col)
        e = {"code": col, "source": "poi", "name": name, "unit_raw": unit, "phase": phase, "body": body,
             "evidence": evidence_of(col, evid), "definition": desc.get(col, "")}
        if rule:
            e.update(status="exclude", reason=rule)
        entries[col] = e
        if col != poi.index.name and poi[col].dtype.kind in "fi" and col != "session":
            values[col], e["unit"] = normalize(poi[col].astype(float), unit, meta)
    for col, f in FEATURES.items():
        if f["motion"] not in ("both", motion):
            continue
        entries[col] = {"code": col, "source": "derived", "name": f["name"], "unit_raw": f["unit"], "unit": f["unit"],
                        "phase": f["phase"], "body": f["body"], "evidence": evidence_of(col, f["evidence"]),
                        "definition": f["definition"]}
        if col in RULES_D:
            entries[col].update(status="exclude", reason=RULES_D[col])
        values[col] = feat[col].reindex(poi.index)

    # 품질 통계(결측, 범위, ICC, 선수 평균 신뢰도): 제외 열 포함 모든 수치 열. 상관은 아래에서 후보끼리만
    st = {}
    for col, v in values.items():
        x = v.to_numpy(dtype=float)
        ok = np.isfinite(x)
        icc = icc1(x, users.to_numpy())
        rel = k_med * icc / (1 + (k_med - 1) * icc) if np.isfinite(icc) else float("nan")
        med = np.nanmedian(x)
        mad = np.nanmedian(np.abs(x - med)) * 1.4826
        st[col] = {"n": int(ok.sum()), "missing_rate": r4(1 - ok.mean()), "icc": r4(icc), "mean_reliability": r4(rel),
                   "range_p1_p50_p99": [r4(q) for q in np.nanpercentile(x, [1, 50, 99])] if ok.any() else None,
                   "sd": r4(np.nanstd(x)), "outliers_6mad": int((np.abs(x - med) > 6 * mad).sum()) if mad > 0 else 0}
        entries[col].update(st[col])
    live = []
    for col in values:
        e = entries[col]
        if e.get("status"):
            continue
        if e["missing_rate"] > MISS_MAX:
            e.update(status="exclude", reason=f"결측률 {e['missing_rate']:.0%} > {MISS_MAX:.0%}")
        elif e["mean_reliability"] is None or e["mean_reliability"] < MEAN_REL_MIN:
            e.update(status="exclude", reason=f"선수 평균 신뢰도 {e['mean_reliability']} < {MEAN_REL_MIN} (ICC {e['icc']}, 선수당 {k_med:g}회)")
        else:
            live.append(col)

    # 중복(시행 단위)
    X = pd.DataFrame({c: values[c] for c in live})
    R = X.corr(min_periods=30).to_numpy()
    dup_pairs = []
    for i in range(len(live)):
        for j in range(i + 1, len(live)):
            if np.isfinite(R[i, j]) and abs(R[i, j]) > DUP_R:
                dup_pairs.append((live[i], live[j], float(R[i, j])))
    for a, b in H_DUP_RULE.items():
        if a in entries and b in live and a in live and not any({a, b} == {p, q} for p, q, _ in dup_pairs):
            dup_pairs.append((a, b, float(X[a].corr(X[b]))))
    dup_pairs.sort(key=lambda p: -abs(p[2]))
    for a, b, r in dup_pairs:
        if entries[a].get("status") or entries[b].get("status"):
            continue
        keep = prefer(a, b, st)
        drop = b if keep == a else a
        entries[drop].update(status="duplicate", duplicate_of=keep, reason=f"시행 단위 r = {r:+.3f}")
    use = [c for c in live if not entries[c].get("status")]
    for c in use:
        entries[c]["status"] = "use"
    # 중복으로 빠진 열이 가리키는 대상이 다시 중복이면 최종 대상으로 따라감
    for e in entries.values():
        while e.get("status") == "duplicate" and entries[e["duplicate_of"]].get("status") == "duplicate":
            e["duplicate_of"] = entries[e["duplicate_of"]]["duplicate_of"]

    # 공선성 묶음(선수 평균)
    A = pd.DataFrame({c: values[c] for c in use}).groupby(users).mean()
    RA = A.corr(min_periods=20).to_numpy()
    groups = complete_linkage(RA, CLUSTER_R)
    clusters = []
    for gi, g in enumerate(sorted(groups, key=lambda g: -len(g))):
        cols = [use[i] for i in g]
        rep = max(cols, key=lambda c: (st[c]["icc"], -st[c]["missing_rate"], c))
        sub = np.abs(RA[np.ix_(g, g)])
        min_r = float(sub[np.triu_indices(len(g), 1)].min()) if len(g) > 1 else None
        clusters.append({"id": gi, "representative": rep, "members": cols, "min_abs_r": r4(min_r)})
        for c in cols:
            entries[c].update(cluster=gi, cluster_rep=(c == rep))
    order = {"use": 0, "duplicate": 1, "exclude": 2}
    cols_out = sorted(entries.values(), key=lambda e: (order[e["status"]], e.get("cluster", 999), e["code"]))
    reasons = pd.Series([e["reason"].split(":")[0].split("(")[0].strip() for e in entries.values() if e["status"] == "exclude"])
    poi_cols = [poi.index.name, *poi.columns]
    count = lambda src: {s: sum(1 for c, e in entries.items() if e["status"] == s and (c in poi_cols) == (src == "poi"))
                         for s in ("use", "duplicate", "exclude")}
    return {
        "athletes": int(users.nunique()), "trials": int(len(poi)), "trials_per_athlete_median": k_med,
        "counts": {"poi": count("poi"), "derived": count("derived")},
        "top_exclusion_reasons": reasons.value_counts().head(8).to_dict(),
        "candidates": [c["representative"] for c in clusters],
        "clusters": clusters, "columns": cols_out,
    }


NOTES = [
    "착지 이벤트: fp_10 = 앞발 수직 힘이 체중 10%를 넘은 순간, fp_100 = 100%를 넘은 순간(힘판 교차 시각과 차이 중앙값 1~3 ms).",
    "투구 착지는 fp_10, 타격 착지는 fp_100. 타격은 토탭 등으로 fp_100 - fp_10 > 150 ms 시행이 79개(최대 0.69 s).",
    "이벤트 순서 검사 탈락: 투구 9개(힘판 없음 8 + 2918_3 착지가 릴리스 뒤), 타격 34개(fp_100 없음 25 + 임팩트가 fp_100과 같거나 이전 9).",
    "투구 POI의 _fp 값은 전체 신호의 fp_10·fp_100 어느 시각 값과도 정확히 같지 않음(r 0.65~0.92). 레이백·릴리스 값은 정확히 같음. 타격 착지 값도 같은 문제(r 0.27~0.82).",
    "투구 energy_flow 단위는 W로 확인(fp_100~릴리스 적분 / POI J 값의 중앙값 비율 0.98~1.10, 어깨·팔꿈치·앞뒤 고관절).",
    "투구 사전의 rear_hip·rear_knee *_pkh_fp 설명은 '착지~릴리스'로 잘못 적혀 있음. rear_hip 적분 확인 결과 다리 최고점~착지(열 이름과 같음).",
    "투구 좌우: POI 각도는 이미 오른손 기준으로 맞춰져 있음(우·좌 중앙값 비슷). rear_grf_y_max만 다름.",
    "타격 hand_speed_mag_*, upper_arm_speed_mag_*는 손·위팔 분절 각속도(deg/s)이지 손 속도가 아님.",
    "타격 *_seq_max와 *_swing_max는 같은 값(r = 1). bat_torso_angle_connection_x = bat_torso_angle_ds_y.",
    "타격 단일 값 열의 _x는 병합 흔적. 축은 사전 설명 괄호를 따름(예: torso_pelvis_launchpos_x는 z).",
    "타격 힘판 5개 시행(17_1~17_5)은 360 Hz로 들어 있음.",
    "HitTrax: 51행은 공 속도·하강각 0(미측정), 89행은 poi_y 0(접촉점 미측정). 접촉 깊이는 poi_z(+ = 투수 쪽).",
    "HitTrax poi_z는 마커 스윗스폿 x와 r = 0.54, poi_x는 스윗스폿 y와 r = -0.77. 즉 poi_x는 좌우, poi_z가 깊이.",
    "메타데이터 단위: 타격 질량 lbs·키 in, 투구 kg·m. 여기서는 kg·m로 통일.",
]


def main(raw_root: Path | None) -> dict:
    out = {"generated_by": "pipeline/coach/catalog.py",
           "params": {"missing_max": MISS_MAX, "mean_reliability_min": MEAN_REL_MIN, "duplicate_abs_r": DUP_R,
                      "cluster_abs_r": CLUSTER_R, "cluster_level": "athlete means", "duplicate_level": "trials"},
           "metadata_units": {"pitching": {"mass": "kg", "height": "m"}, "hitting": {"mass": "lbs → kg", "height": "in → m"}},
           "notes": NOTES}
    for motion in ("pitching", "hitting"):
        out[motion] = classify(motion, raw_dir(motion, raw_root / motion if raw_root else None))
        c = out[motion]["counts"]
        print(motion, c, "candidates", len(out[motion]["candidates"]))
        print("  top exclusions", out[motion]["top_exclusion_reasons"])
    RESULTS.mkdir(parents=True, exist_ok=True)
    (RESULTS / "catalog.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw-root", type=Path)
    main(ap.parse_args().raw_root)
