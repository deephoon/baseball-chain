# 사전 등록: 동작 지표 → 구속·배트 속도 코칭 근거 (2026-12-20, 연관 분석 전에 작성)

## 이 문서를 쓰기 전까지 한 일과 하지 않은 일
- 한 일: 결측률, 시행 반복성(ICC), 값 범위, 좌우 중앙값 비교, 후보 지표끼리 상관(중복·묶음), 이벤트 정의 확인, 단위 확인.
- 하지 않은 일: 후보 지표와 결과(구속, 배트 속도, 타구 속도, 발사각, 비거리) 사이의 어떤 연관도 계산하거나 보지 않음.
- 알림: 축 대응을 찾는 탐색 스크립트가 POI 열 전체를 관절 표 값과 대조하면서 결과 열도 같이 계산했음. 결과 열 줄은 출력에서 걸러 보지 않았음.
  결과 열 자체의 ICC(투구 구속 0.98, 배트 속도 0.83)는 봤음. 연관이 아니라 반복성 값임.

## 질문
1. 투구: 어떤 동작 지표가 구속과 함께 움직이는가? 같은 선수 안에서도 같은 방향인가?
2. 타격: 어떤 동작 지표가 임팩트 배트 속도와 함께 움직이는가?
3. 그 결과로 앱에 무엇을 보여도 되는가: 성적표(백분위), 코칭 후보, 곡선 구간, 비슷한 더 좋은 선수, 타구 생성 설명.

## 데이터
- OpenBiomechanics dataset-v1 (Driveline, CC BY-NC-SA 4.0). 내려받기: `pipeline/download.sh pitching|hitting`.
- 투구: 411 시행, 100명, 모두 직구(FF), 선수당 세션 1개. 수준: 대학 75, 독립 12, 고교 7, 마이너 6.
- 타격: 677 스윙, 98명, 약 59 mph 피칭머신 공. 수준: 대학 74, 고교 12, 마이너 8, 독립 4. HitTrax 604 스윙(87명).
- 쓰는 표: POI(투구 81열, 타격 127열), metadata, 전체 신호(landmarks, joint_angles, joint_velos, force_plate, 투구 energy_flow), C3D 머리 마커, HitTrax.
- 파일 sha256(앞 12자리): 투구 poi_metrics `5ba2ac8536fb`, metadata `ec5686fef140`; 타격 poi_metrics `95ab62e2c36e`, metadata `b87567a7dbed`,
  hittrax `dc5144bb2817`; `public/data/chain-ref.json` `ada1e90cb322`; `results/catalog.json` `c16fbae97db4`;
  `results/features_pitching.csv` `e3189c1a5a01`; `results/features_hitting.csv` `50d63e277e45`.
- 지표 분류와 후보 목록은 `results/catalog.json`(`catalog.py`)에 고정. 파생 지표 정의는 `features.py`의 `FEATURES`, 곡선 배열 구성은 `curves.py` 머리말.

## 이벤트와 시행 고르기
- 착지: 투구 `fp_10_time`(앞발 수직 힘이 체중 10%를 넘은 순간), 타격 `fp_100_time`(100%를 넘은 순간).
  타격은 토탭 등으로 fp_10이 fp_100보다 150 ms 넘게 이른 시행이 79개(최대 0.69 s)라 fp_100을 씀.
- 이벤트 순서 검사(`common.valid_events`)를 통과한 시행만 씀. 투구 402 시행(100명), 타격 643 시행(97명).
  - 투구: 다리 최고점 < 착지 < 레이백 < 릴리스. 타격: 0 < 임팩트 − 착지 ≤ 400 ms.
- 모든 분석에서 후보와 결과는 같은 시행 집합으로 계산함.

## 분석 단위
- 선수 = metadata `user`. 기본 단위는 선수 평균(통과 시행의 평균). 시행 단위 분석은 A, D, F와 B의 2차 분석뿐.
- 신뢰구간은 모두 선수 단위 부트스트랩 2,000회, 95% 백분위 구간. 난수 seed 20261220(numpy `default_rng`).

## 결과 변수
- 투구: `pitch_speed_mph`.
- 타격 1차: `bat_speed_mph_contact_x`(마커 기반 임팩트 배트 속도). 시행 ICC(1) = 0.83(677 스윙 전체).
  요청서의 0.88은 재현되지 않았음. 같은 정의로 `obp_contact/swing_fit.py`도 0.83.
- 타격 타구 속도 `exit_velo_mph_x`: D에서 기술 통계만. 연관 선별(B·C)의 결과로 쓰지 않음.
- 발사각 `la`, 비거리 `dist`(HitTrax): D에서만.

## 후보 지표
- 후보 = `catalog.json`에서 `use`인 POI 지표 + 파생 지표, 공선성 묶음(선수 평균 |r| > 0.7, 완전 연결)의 대표(ICC 최고).
- 분류 규칙(요약, 상세는 `catalog.py` 머리말과 각 열의 `reason`):
  - 제외: 식별자, 결과 변수와 그 대체 측정, 결과 인접(팔·손·배트의 최종 출력), 부하 지표, 축 정의 미상, hs 이벤트,
    알려진 불안정 값, 단위 혼재, 결측 > 20%, 선수 평균 신뢰도 < 0.7.
  - 중복: 시행 단위 |r| > 0.98이면 하나만 남김.
- 단위 정규화: 힘 N → 체중 배수(N/BW), 에너지 J → J/kg, 모멘트 N·m → N·m/(BW·H), 시간 s → ms, 길이·이동 → 키 대비 비율.
- 각 후보의 선수 평균은 그 지표가 있는 통과 시행만으로 구함. 값이 하나도 없는 선수는 그 지표에서만 빠짐.

### 투구 후보 64개

| # | 코드 | 이름 | 단위 | 근거 | 같은 묶음(대표가 대신함) |
|---|---|---|---|---|---|
| 1 | `max_rotation_hip_shoulder_separation` | 최대 골반-어깨 분리 | deg | 실측 | `rotation_hip_shoulder_separation_fp` |
| 2 | `elbow_flexion_fp` | 착지 때 팔꿈치 굽힘 | deg | 실측 | `max_elbow_flexion` |
| 3 | `max_shoulder_horizontal_abduction` | 최대 어깨 수평 벌림(팔 뒤로 당김) | deg | 실측 | `shoulder_horizontal_abduction_fp` |
| 4 | `lead_knee_extension_angular_velo_br` | 릴리스 때 앞무릎 펴는 속도 | deg/s | 실측 | `lead_knee_extension_angular_velo_max` |
| 5 | `pelvis_rotation_fp` | 착지 때 골반 회전 | deg | 실측 | `torso_rotation_fp` |
| 6 | `max_cog_velo_x` | 무게중심 최고 전진 속도 | m/s | 실측 | `stride_length` |
| 7 | `torso_anterior_tilt_br` | 릴리스 때 몸통 앞 숙임 | deg | 실측 | `torso_anterior_tilt_mer` |
| 8 | `torso_lateral_tilt_mer` | 레이백 때 몸통 옆 기울기 | deg | 실측 | `torso_lateral_tilt_br` |
| 9 | `torso_rotation_mer` | 레이백 때 몸통 회전 | deg | 실측 | `torso_rotation_br` |
| 10 | `lead_hip_transfer_fp_br` | 앞 고관절 에너지 전달(착지→릴리스) | J/kg | 계산 | `lead_knee_extension_from_fp_to_br` |
| 11 | `rear_knee_generation_pkh_fp` | 뒷무릎 에너지 생성(다리 최고점→착지) | J/kg | 계산 | `rear_hip_transfer_pkh_fp` |
| 12 | `rear_grf_mag_max` | 뒷발 최고 합력 | N/BW | 실측 | `rear_grf_z_max` |
| 13 | `lead_grf_z_max` | 앞발 최고 수직력 | N/BW | 실측 | `lead_grf_mag_max` |
| 14 | `head_dx` | 머리 앞뒤 이동(착지→릴리스·임팩트) | fraction | 실측 | `head_disp` |
| 15 | `max_torso_rotational_velo` | 몸통 최고 회전 속도 | deg/s | 실측 | - |
| 16 | `max_shoulder_external_rotation` | 최대 어깨 외회전(레이백) | deg | 실측 | - |
| 17 | `elbow_pronation_fp` | 착지 때 아래팔 회내 | deg | 실측 | - |
| 18 | `shoulder_abduction_fp` | 착지 때 어깨 벌림 | deg | 실측 | - |
| 19 | `shoulder_external_rotation_fp` | 착지 때 어깨 외회전 | deg | 실측 | - |
| 20 | `torso_anterior_tilt_fp` | 착지 때 몸통 앞 숙임 | deg | 실측 | - |
| 21 | `torso_lateral_tilt_fp` | 착지 때 몸통 옆 기울기 | deg | 실측 | - |
| 22 | `pelvis_anterior_tilt_fp` | 착지 때 골반 앞 기울기 | deg | 실측 | - |
| 23 | `pelvis_lateral_tilt_fp` | 착지 때 골반 옆 기울기 | deg | 실측 | - |
| 24 | `torso_rotation_min` | 몸통 최대 반대 회전(꼬임) | deg | 실측 | - |
| 25 | `max_pelvis_rotational_velo` | 골반 최고 회전 속도 | deg/s | 실측 | - |
| 26 | `glove_shoulder_horizontal_abduction_fp` | 착지 때 글러브 팔 어깨 수평 벌림 | deg | 실측 | - |
| 27 | `glove_shoulder_abduction_fp` | 착지 때 글러브 팔 어깨 벌림 | deg | 실측 | - |
| 28 | `glove_shoulder_external_rotation_fp` | 착지 때 글러브 팔 어깨 외회전 | deg | 실측 | - |
| 29 | `glove_shoulder_abduction_mer` | 레이백 때 글러브 팔 어깨 벌림 | deg | 실측 | - |
| 30 | `elbow_flexion_mer` | 레이백 때 팔꿈치 굽힘 | deg | 실측 | - |
| 31 | `cog_velo_pkh` | 다리 최고점 때 무게중심 전진 속도 | m/s | 실측 | - |
| 32 | `stride_angle` | 보폭 방향(+ = 몸 건너 디딤) | deg | 실측 | - |
| 33 | `arm_slot` | 팔 각도(암 슬롯) | deg | 실측 | - |
| 34 | `timing_peak_torso_to_peak_pelvis_rot_velo` | 골반→몸통 최고 회전 속도 시간차 | ms | 실측 | - |
| 35 | `shoulder_generation_fp_br` | 던지는 어깨 에너지 생성(착지→릴리스) | J/kg | 계산 | - |
| 36 | `shoulder_absorption_fp_br` | 던지는 어깨 에너지 흡수(착지→릴리스) | J/kg | 계산 | - |
| 37 | `elbow_generation_fp_br` | 던지는 팔꿈치 에너지 생성(착지→릴리스) | J/kg | 계산 | - |
| 38 | `elbow_absorption_fp_br` | 던지는 팔꿈치 에너지 흡수(착지→릴리스) | J/kg | 계산 | - |
| 39 | `lead_hip_generation_fp_br` | 앞 고관절 에너지 생성(착지→릴리스) | J/kg | 계산 | - |
| 40 | `lead_hip_absorption_fp_br` | 앞 고관절 에너지 흡수(착지→릴리스) | J/kg | 계산 | - |
| 41 | `lead_knee_transfer_fp_br` | 앞무릎 에너지 전달(착지→릴리스) | J/kg | 계산 | - |
| 42 | `lead_knee_generation_fp_br` | 앞무릎 에너지 생성(착지→릴리스) | J/kg | 계산 | - |
| 43 | `lead_knee_absorption_fp_br` | 앞무릎 에너지 흡수(착지→릴리스) | J/kg | 계산 | - |
| 44 | `rear_hip_generation_pkh_fp` | 뒤 고관절 에너지 생성(다리 최고점→착지) | J/kg | 계산 | - |
| 45 | `rear_hip_absorption_pkh_fp` | 뒤 고관절 에너지 흡수(다리 최고점→착지) | J/kg | 계산 | - |
| 46 | `rear_knee_transfer_pkh_fp` | 뒷무릎 에너지 전달(다리 최고점→착지) | J/kg | 계산 | - |
| 47 | `rear_knee_absorption_pkh_fp` | 뒷무릎 에너지 흡수(다리 최고점→착지) | J/kg | 계산 | - |
| 48 | `pelvis_lumbar_transfer_fp_br` | 골반→몸통 에너지 전달 | J/kg | 계산 | - |
| 49 | `thorax_distal_transfer_fp_br` | 몸통→던지는 어깨 에너지 전달 | J/kg | 계산 | - |
| 50 | `rear_grf_x_max` | 뒷발 최고 전진 미는 힘 | N/BW | 실측 | - |
| 51 | `rear_grf_angle_at_max` | 뒷발 최고 합력 때 힘 방향 각도 | deg | 실측 | - |
| 52 | `lead_grf_x_max` | 앞발 최고 제동력 | N/BW | 실측 | - |
| 53 | `lead_grf_y_max` | 앞발 최고 옆 제동력 | N/BW | 실측 | - |
| 54 | `lead_grf_angle_at_max` | 앞발 최고 합력 때 힘 방향 각도 | deg | 실측 | - |
| 55 | `lead_brake_impulse` | 앞발 제동 충격량 | BW·s | 실측 | - |
| 56 | `lead_vert_impulse` | 앞발 수직 충격량 | BW·s | 실측 | - |
| 57 | `lead_vert_peak_ms` | 앞발 최고 수직력 시각(착지 후) | ms | 실측 | - |
| 58 | `rear_prop_impulse` | 뒷발 추진 충격량 | BW·s | 실측 | - |
| 59 | `head_dy` | 머리 좌우 이동(착지→릴리스·임팩트) | fraction | 실측 | - |
| 60 | `head_dz` | 머리 높이 변화(착지→릴리스·임팩트) | fraction | 실측 | - |
| 61 | `ef_gap_pelvis_trunk` | 에너지 흐름 간격: 골반→몸통 | ms | 계산 | - |
| 62 | `ef_gap_trunk_upperarm` | 에너지 흐름 간격: 몸통→위팔 | ms | 계산 | - |
| 63 | `ef_gap_upperarm_forearm` | 에너지 흐름 간격: 위팔→아래팔 | ms | 계산 | - |
| 64 | `ef_in_order` | 에너지 흐름 순서 지킴(골반→몸통→위팔→아래팔) | 0/1 | 계산 | - |

### 타격 후보 59개

| # | 코드 | 이름 | 단위 | 근거 | 같은 묶음(대표가 대신함) |
|---|---|---|---|---|---|
| 1 | `torso_pelvis_stride_max_x` | 스트라이드 구간(로드→착지) 최대 몸통-골반 분리 앞뒤 기울기 | deg | 실측 | `x_factor_fm_x`, `x_factor_fp_x` |
| 2 | `rear_elbow_stride_max_x` | 스트라이드 구간(로드→착지) 최대 뒷팔 팔꿈치 굽힘(x) | deg | 실측 | `rear_elbow_fm_x`, `rear_elbow_swing_max_x` |
| 3 | `rear_elbow_fm_z` | 첫 움직임 때 뒷팔 팔꿈치 아래팔 회내·회외(z) | deg | 실측 | `rear_elbow_stride_max_z`, `rear_elbow_swing_max_z` |
| 4 | `torso_pelvis_swing_max_x` | 스윙 구간(로드→임팩트) 최대 몸통-골반 분리 회전 | deg | 실측 | `torso_pelvis_launchpos_x`, `torso_pelvis_stride_max_z` |
| 5 | `torso_pelvis_stride_max_y` | 스트라이드 구간(로드→착지) 최대 몸통-골반 분리 옆 기울기 | deg | 실측 | `x_factor_fm_y` |
| 6 | `torso_launchpos_y` | 착지(런치 자세) 때 몸통 옆 기울기 | deg | 실측 | `x_factor_fp_y` |
| 7 | `pelvis_angular_velocity_maxhss_x` | 골반 회전 속도: 골반-어깨 분리 최대 순간 | deg/s | 실측 | `upper_arm_speed_mag_maxhss_x` |
| 8 | `pelvis_fm_x` | 첫 움직임 때 골반 앞뒤 기울기 | deg | 실측 | `pelvis_stride_max_x` |
| 9 | `pelvis_stride_max_y` | 스트라이드 구간(로드→착지) 최대 골반 옆 기울기 | deg | 실측 | `pelvis_fm_y` |
| 10 | `pelvis_stride_max_z` | 스트라이드 구간(로드→착지) 최대 골반 회전 | deg | 실측 | `pelvis_fm_z` |
| 11 | `pelvis_launchpos_x` | 착지(런치 자세) 때 골반 앞뒤 기울기 | deg | 실측 | `rear_hip_launchpos_x` |
| 12 | `torso_launchpos_z` | 착지(런치 자세) 때 몸통 회전 | deg | 실측 | `pelvis_launchpos_z` |
| 13 | `torso_loadedpos_x` | 로드 자세 때 몸통 회전 | deg | 실측 | `pelvis_loadedpos_x` |
| 14 | `torso_load_max_x` | 로드 구간 최대 몸통 회전 | deg | 실측 | `pelvis_load_max_x` |
| 15 | `pelvis_swing_max_z` | 스윙 구간(로드→임팩트) 최대 골반 회전 | deg | 실측 | `torso_swing_max_z` |
| 16 | `torso_stride_max_x` | 스트라이드 구간(로드→착지) 최대 몸통 앞뒤 기울기 | deg | 실측 | `torso_fm_x` |
| 17 | `torso_stride_max_y` | 스트라이드 구간(로드→착지) 최대 몸통 옆 기울기 | deg | 실측 | `torso_fm_y` |
| 18 | `torso_stride_max_z` | 스트라이드 구간(로드→착지) 최대 몸통 회전 | deg | 실측 | `torso_fm_z` |
| 19 | `torso_pelvis_load_max_x` | 로드 구간 최대 몸통-골반 분리 회전 | deg | 실측 | `torso_pelvis_loadedpos_x` |
| 20 | `lead_brake_impulse` | 앞발 제동 충격량 | BW·s | 실측 | `lead_vert_impulse` |
| 21 | `bat_torso_angle_connection_x` | 다운스윙 시작 때 배트-몸통 각도(얼리 커넥션) | deg | 실측 | - |
| 22 | `attack_angle_contact_x` | 임팩트 어택 앵글 | deg | 실측 | - |
| 23 | `hand_speed_mag_maxhss_x` | 손 분절 각속도 크기: 골반-어깨 분리 최대 순간 | deg/s | 실측 | - |
| 24 | `lead_knee_launchpos_x` | 착지(런치 자세) 때 앞무릎 굽힘(x) | deg | 실측 | - |
| 25 | `lead_knee_stride_max_x` | 스트라이드 구간(로드→착지) 최대 앞무릎 굽힘(x) | deg | 실측 | - |
| 26 | `lead_wrist_fm_x` | 첫 움직임 때 앞손목 굽힘(x) | deg | 실측 | - |
| 27 | `lead_wrist_swing_max_x` | 스윙 구간(로드→임팩트) 최대 앞손목 굽힘(x) | deg | 실측 | - |
| 28 | `pelvis_angular_velocity_swing_max_x` | 골반 회전 속도: 스윙 구간(로드→임팩트) 최대 | deg/s | 실측 | - |
| 29 | `pelvis_launchpos_y` | 착지(런치 자세) 때 골반 옆 기울기 | deg | 실측 | - |
| 30 | `pelvis_swing_max_x` | 스윙 구간(로드→임팩트) 최대 골반 앞뒤 기울기 | deg | 실측 | - |
| 31 | `pelvis_swing_max_y` | 스윙 구간(로드→임팩트) 최대 골반 옆 기울기 | deg | 실측 | - |
| 32 | `rear_elbow_launchpos_x` | 착지(런치 자세) 때 뒷팔 팔꿈치 굽힘(x) | deg | 실측 | - |
| 33 | `rear_hip_stride_max_x` | 스트라이드 구간(로드→착지) 최대 뒤 고관절 굽힘(x) | deg | 실측 | - |
| 34 | `rear_hip_stride_max_y` | 스트라이드 구간(로드→착지) 최대 뒤 고관절 벌림(y) | deg | 실측 | - |
| 35 | `rear_hip_stride_max_z` | 스트라이드 구간(로드→착지) 최대 뒤 고관절 회전(z) | deg | 실측 | - |
| 36 | `rear_shoulder_launchpos_x` | 착지(런치 자세) 때 뒷팔 어깨 벌림(y) | deg | 실측 | - |
| 37 | `rear_shoulder_stride_max_x` | 스트라이드 구간(로드→착지) 최대 뒷팔 어깨 굽힘(x) | deg | 실측 | - |
| 38 | `rear_shoulder_stride_max_y` | 스트라이드 구간(로드→착지) 최대 뒷팔 어깨 벌림(y) | deg | 실측 | - |
| 39 | `rear_shoulder_stride_max_z` | 스트라이드 구간(로드→착지) 최대 뒷팔 어깨 회전(z) | deg | 실측 | - |
| 40 | `torso_angular_velocity_swing_max_x` | 몸통 회전 속도: 스윙 구간(로드→임팩트) 최대 | deg/s | 실측 | - |
| 41 | `torso_launchpos_x` | 착지(런치 자세) 때 몸통 앞뒤 기울기 | deg | 실측 | - |
| 42 | `torso_pelvis_fm_x` | 첫 움직임 때 몸통-골반 분리 회전 | deg | 실측 | - |
| 43 | `torso_swing_max_x` | 스윙 구간(로드→임팩트) 최대 몸통 앞뒤 기울기 | deg | 실측 | - |
| 44 | `torso_swing_max_y` | 스윙 구간(로드→임팩트) 최대 몸통 옆 기울기 | deg | 실측 | - |
| 45 | `upper_arm_speed_mag_swing_max_velo_x` | 리드 팔 위팔 분절(추정) 각속도 크기: 스윙 구간 최대 | deg/s | 실측 | - |
| 46 | `max_cog_velo_x` | 무게중심 최고 전진 속도 | m/s | 실측 | - |
| 47 | `lead_vert_peak` | 앞발 최고 수직력 | BW | 실측 | - |
| 48 | `lead_vert_peak_ms` | 앞발 최고 수직력 시각(착지 후) | ms | 실측 | - |
| 49 | `rear_prop_impulse` | 뒷발 추진 충격량 | BW·s | 실측 | - |
| 50 | `head_dx` | 머리 앞뒤 이동(착지→릴리스·임팩트) | fraction | 실측 | - |
| 51 | `head_dy` | 머리 좌우 이동(착지→릴리스·임팩트) | fraction | 실측 | - |
| 52 | `head_dz` | 머리 높이 변화(착지→릴리스·임팩트) | fraction | 실측 | - |
| 53 | `head_disp` | 머리 이동 거리(착지→릴리스·임팩트) | fraction | 실측 | - |
| 54 | `hand_path_fp` | 손 경로 길이(착지→임팩트) | fraction | 실측 | - |
| 55 | `hand_path_swing` | 손 경로 길이(배트 가속→임팩트) | fraction | 실측 | - |
| 56 | `swing_time_ms` | 배트 가속 시간 | ms | 실측 | - |
| 57 | `bat_vangle_contact` | 임팩트 때 배트 수직 각도 | deg | 계산 | - |
| 58 | `bat_vangle_fp` | 착지 때 배트 수직 각도 | deg | 계산 | - |
| 59 | `contact_depth` | 접촉 깊이(앞발 기준) | fraction | 실측 | - |

## 방법

### A 전체 성적표 (기술)
- 대상: `use` 지표 전부(대표가 아닌 묶음 구성원 포함)와 결과 변수.
- 시행마다 백분위 = 다른 선수들의 모든 통과 시행 분포에서의 위치. 같은 선수의 시행은 모두 기준 분포에서 뺌.
  백분위 = 100 × (작은 값 수 + 같은 값 수 × 0.5) / 기준 시행 수.
- 방향(좋다·나쁘다) 표시는 B를 통과한 지표만. 나머지는 "이 데이터 선수들 중 위치"까지만 말함.

### B 연관 선별 (주 분석, 게이트)
- 선수 평균으로, 체중(kg)과 키(m)를 통제한 부분 상관: 후보와 결과를 각각 [1, 체중, 키]에 최소제곱 회귀한 잔차끼리 Pearson r.
- 신뢰구간: 선수 부트스트랩 2,000회(표본마다 잔차 회귀부터 다시 계산).
- p 값: 결과 잔차를 선수끼리 섞는 순열 10,000회, 양측. p = (1 + |r_순열| ≥ |r| 횟수) / (1 + 10,000).
- 다중 비교: 동작마다 후보 전체(투구 64, 타격 59)에 BH-FDR q = 0.10.
- 2차, 한 선수 안: 시행 값에서 선수 평균을 뺀 뒤 모든 선수를 합쳐 후보와 결과의 상관(선수 안 기울기). 선수 부트스트랩 CI.
  - 부호가 주 분석과 같으면 "한 선수 안에서도 같은 방향" 표시.
  - CI 전체가 주 분석과 반대 부호면 그 지표는 통과에서 뺌.
- 3차, 대학 선수만(투구 75명, 타격 74명)으로 주 분석을 다시 계산. 같은 부호면 "대학 선수만으로도 같은 방향" 표시. 게이트 아님.
- 세기 구분: |부분 r| < 0.2 약, 0.2~0.4 중, > 0.4 강.
- 통과 = BH q ≤ 0.10, 부트스트랩 CI가 0을 포함하지 않음, 선수 안 반대 방향 거부에 걸리지 않음. 셋 다 만족.

### C 곡선 구간 (게이트)
- 입력: `results/curves_{motion}.npz`의 모든 채널. 선수마다 점별 평균 곡선.
- 점마다 B와 같은 부분 상관(체중·키 통제)과 t 값(자유도 = 선수 수 − 4).
- 군집: 양측 p < 0.05에 해당하는 |t|를 넘고 부호가 같은 연속 점. 국면 경계를 넘어 이어져도 하나로 봄. 군집 질량 = 군집 안 t의 합.
- 순열 5,000회(결과 잔차를 선수끼리 섞음): 채널마다 순열별 최대 |군집 질량|로 null 분포를 만들어 군집 p.
- 다중 비교: 동작 안 모든 채널의 모든 군집 p에 BH-FDR q = 0.10.
- 한 점에서 선수 20% 넘게 값이 없으면 그 점은 군집에서 뺌.
- 보고: 채널, 국면, 국면 안 % 구간, 방향, 군집 p, q. 통과한 구간만 화면 강조 후보.

### D 타구 생성 (타격, 기술 + 조건부 게이트)
- 투구 머신 공이라 공 속도가 거의 일정(중앙값 59 mph, SD 3). 그래서 충돌 효율 q는 추정하지 않음.
- 타구 속도 ~ 배트 속도: 스윙 단위 기울기(mph/mph)와 선수 평균을 뺀 선수 안 기울기, 선수 부트스트랩 CI. 기술만.
- 발사각 ~ 어택 앵글 + 접촉 깊이: 스윙 단위 선형 회귀. 접촉 깊이 = HitTrax `poi_z`(인치, + = 투수 쪽).
  - 요청서는 `poi_x`였으나 데이터 사전에서 `poi_x`는 좌우, `poi_z`가 투수 방향임. 마커 스윗스폿과의 상관도
    `poi_z`↔x 0.54, `poi_x`↔y −0.77로 사전과 일치. 그래서 `poi_z`로 고정함.
  - 민감도 분석: 마커 기반 `contact_depth`(features.py)로 같은 모델.
  - `poi_y` = 0(접촉점 미측정, 89행)인 스윙은 뺌.
  - 선수 단위 GroupKFold(5)(scikit-learn, 선수 ID 기준) 예측값으로 교차검증 R² = 1 − Σ(y − ŷ)² / Σ(y − 학습 fold 평균)².
  - 선수 부트스트랩 CI 하한 > 0일 때만 이 모델을 화면 설명에 씀.
- 비거리 ~ 타구 속도 + 발사각 + 발사각²: 기술만. 비거리는 발사각에 따라 산 모양이라 제곱항을 넣음.
- HitTrax `strike_zone`(1~13)별 스윙 수, 타구 속도·발사각·비거리 중앙값. 모집단 요약만, 20 스윙 미만 칸은 "표본 적음".
- 선수별 코스 약점은 말하지 않음. 선수당 HitTrax 스윙 중앙값 8개(13칸)로는 불가능함.

### E 투수 에너지 경로 (기술)
- 관절별 에너지 생성·전달·흡수(J/kg): 6관절 × 3 + 골반→몸통, 몸통→어깨 전달 = 20개. 결과 인접으로 후보에서 뺀 어깨·팔꿈치 전달도 여기서는 기술함.
- 구속 상위 1/3 선수 대 나머지: 평균 차이와 선수 부트스트랩 CI(원래 표본의 집단 구분 유지).
- 코칭 문구는 B 또는 C를 통과한 지표에서만 만듦. E만으로는 문구를 만들지 않음.
- 팔꿈치 내반·어깨 내회전 모멘트: N·m/(BW·H)로 정규화한 선수 평균을 구속에 회귀한 잔차("같은 구속 대비 팔 부하"). 정보 표시만, 게이트·코칭 없음.

### F 재현성 (기술)
- `use` 지표 전부: ICC(1), 선수 평균 신뢰도(Spearman-Brown, 그 선수 시행 수), 선수 안 SD(SEM), MDC95 = 1.96 × √2 × SEM.
  CV(선수 안 SD / 선수 평균의 중앙값)는 항상 양수인 지표(속도, 힘, 충격량, 길이, 시간)에만.
- 선수 안 빠른 시행 대 느린 시행: 통과 시행 3개 이상인 선수에서 결과가 선수 중앙값 위인 시행 평균 − 아래인 시행 평균.
  선수 간 평균과 선수 부트스트랩 CI, 선수 안 SD로 나눈 표준화 값. 기술만.

### G 비슷한 더 좋은 선수 (기술)
- 선수마다: 체중·키 z 점수 2개와 후보 대표 지표 z 점수(선수 평균)로 거리
  d = √( (Δz체중² + Δz키²)/2 + 후보 Δz²의 평균 ). 결측 지표는 그 쌍에서 평균에서 뺌.
- 결과 선수 평균이 자기보다 높은 선수 중 가까운 3명. 자기 자신 제외.
- 차이 설명은 B를 통과한 지표만 보여 줌.

### H 영상 부분집합 (게이트)
- `public/data/chain-ref.json`(영상과 같은 계산, `lib/chain.ts`)에서 영상 신뢰도가 높은 두 값:
  착지 → 손 최고 속도 시간 = −`footMs`(ms), 착지 → 골반 45° 회전 시간 = `pelvisTurn` − `footMs`(ms).
- 결과: 투구는 행의 `mph`(= 구속). 타격은 `swing-{session_swing}` id로 POI `bat_speed_mph_contact_x`를 붙임.
  chain-ref 타격 행의 `mph`는 타구 속도라 쓰지 않음.
- 방법은 B와 같음. 다중 비교는 동작마다 이 두 지표 안에서 BH q = 0.10.

### I 메타데이터 (기술)
- 나이, 수준, (타격) 배트 무게·길이 대 결과. 선수 단위.
- 연속값: Spearman ρ와 선수 부트스트랩 CI. 수준: 선수 20명 이상 칸만 중앙값. 20명 미만 수준은 "그 외"로 합쳐 20명 이상일 때만 보임.
- 배트 무게(SD 0.5 oz)·길이(SD 0.5 in)는 거의 같아 해석하지 않음. 게이트 없음.

## 게이트와 표시 규칙
- 코칭 후보: B 통과 지표만. 표시: 방향, 세기(약·중·강), "한 선수 안에서도 같은 방향" 여부.
- 곡선 강조: C 통과 구간만.
- 발사각 설명: D의 CV R² CI 하한 > 0일 때만.
- 영상 지표 코칭: H 통과 지표만.
- A, E, F, G, I는 기술. 화면에 쓰면 "이 데이터(대학 중심, 직구·머신 공) 선수들 사이의 연관"이라고 적고 원인이라고 말하지 않음.
- **통과 0개도 유효한 결과**다. 그때 앱은 코칭 문구 없이 백분위(방향 없이)만 보여 줌.

## 고정한 숫자
| 항목 | 값 |
|---|---|
| seed | 20261220 |
| 부트스트랩 | 2,000 (선수 단위) |
| 순열 | B·H 10,000, C 5,000 |
| FDR | BH q = 0.10, 동작마다 |
| 후보 수 | 투구 64, 타격 59 |
| 중복·묶음 | 시행 |r| > 0.98, 선수 평균 |r| > 0.7 |
| 결측·신뢰도 | 결측 ≤ 20%, 선수 평균 신뢰도 ≥ 0.7 |

## 결과 파일(2부에서 만듦)
`results/A_percentiles_{motion}.csv`, `B_assoc_{motion}.json`, `C_curves_{motion}.json`, `D_batted_ball.json`, `E_energy.json`,
`F_reliability_{motion}.json`, `G_similar_{motion}.json`, `H_video.json`, `I_meta.json`, 그리고 `REPORT.md`.

## 재현
```
pipeline/download.sh pitching && pipeline/download.sh hitting          # C3D는 --c3d, 머리 이동에 필요
pipeline/.venv/bin/python -m pip install -r pipeline/coach/requirements.txt
pipeline/.venv/bin/python -I pipeline/coach/features.py --motion pitching   # hitting도 같음
pipeline/.venv/bin/python -I pipeline/coach/catalog.py
pipeline/.venv/bin/python -I pipeline/coach/curves.py --motion pitching     # hitting도 같음
```
C3D는 `data/raw/{motion}/c3d` 또는 `data/c3d/{motion}/c3d`에서 찾음. 곡선 배열(약 100 MB)은 커밋하지 않음.
