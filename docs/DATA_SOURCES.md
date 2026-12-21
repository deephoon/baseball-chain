# 외부 데이터 연결 가이드

> 트랙맨·호크아이(Statcast)·드라이브라인 같은 측정 데이터를 모았을 때 이 앱(Next.js + Supabase)에 어떻게 붙이는지 정리한 문서입니다.
> 작성 2026-12-20. 법률 자문이 아닙니다. 약관은 계약 전에 원문으로 다시 확인합니다.

**근거 라벨**

| 라벨 | 뜻 |
|---|---|
| 확인 | 이번 조사에서 원문을 직접 읽음. 링크나 `경로:줄`을 붙임 |
| 추론 | 확인한 사실에서 이끈 판단. 이유를 붙임 |
| 미확인 | 원문을 못 읽었거나 기억에 기댄 내용. 확인할 방법을 붙임 |

---

## 1. 결론

- 모든 출처를 **선수 → 세션 → 동작 1회(Rep) → 시계열 · 지표 · 공/배트 추적** 순서로 받습니다. Rep는 지금의 `video_sessions` 1행(사용자)과 `trials` 1행(OBP)이고, 시계열은 Storage `trials` 버킷의 `.bin/.json`입니다. 새 표보다 이 둘을 먼저 씁니다.
- 장비 CSV(TrackMan · Rapsodo · Blast · HitTrax · Pocket Radar)는 0003 마이그레이션 칸(`source = 'device'`, `plate_x/plate_z`, `launch_angle_deg`)에 바로 들어갑니다. 할 일은 단위 변환(ft · mph → m · km/h)과 좌표 부호 맞추기(포수 시점)뿐입니다.
- 모션캡처(OBP · 다른 연구실 · Theia)는 `pipeline/build.py`가 이미 하는 일(관절 이름 매핑, 기준 이벤트 0 ms 정렬, 힘 ÷ 체중)을 출처마다 반복합니다.
- 출처나 선수 집단이 바뀌면 코칭 기준을 그대로 쓰지 않고 같은 사전 등록 절차로 다시 추정합니다. 선수 사이 상관은 한 선수에게 일어나는 효과가 아닙니다.
- 유료 서비스에 실을 수 있는 것은 사용자가 직접 낸 기록뿐입니다. OBP와 Statcast에서 나온 수치는 내부 연구용입니다.

> 이번 조사에서 고친 전제: OBP 좌표계는 투구와 타격이 다릅니다. 투구는 +x가 2루 → 홈, 타격은 +x가 홈 → 마운드입니다(2.4절, 확인).

---

## 2. 공통 데이터 모델

### 2.1 다섯 층과 지금 위치

결론: 층은 새로 만들 필요가 없습니다. 비어 있는 칸은 "사용자 체격 · 수준", "장비 모델명", "지표가 요구하는 입력", "회전수 · 무브먼트"입니다.

| 층 | 담는 것 | 지금 어디에 있나 (확인) | 빈 곳 |
|---|---|---|---|
| Athlete | id, 키 · 몸무게, 던지는 손 · 타석, 수준 | OBP: `athletes` (`supabase/migrations/0001_init.sql:4-12`: id, source, level, height_in, mass_lbs). 사용자: 별도 표 없음. `video_sessions.owner_id` + `label`(40자) | 사용자 체격 · 수준. 손은 Rep마다(`handedness`) |
| Session | 날짜, 장소, 장비 | OBP: metadata의 `session`. 사용자: `capture_id`(0003, 한 번 촬영 · 연습 묶음) + 행마다 `recorded_on`, `setting`, `outcome_source` | 장소, 장비 모델명 |
| Rep | 동작 1회 | OBP: `trials` 1행(`0001_init.sql:14-28`). 사용자: `video_sessions` 1행. 0003이 출처 `source` ∈ video · manual · device, `rep_index`, `intended_zone`, `plate_x/plate_z`(m, 포수 시점), `launch_angle_deg`를 더함(`0003_reps.sql:5-15`) | — |
| TimeSeries | 관절 중심 3D, 마커, 힘판, 관절 각도 · 각속도, 에너지 흐름 | Storage `trials/{motion_type}/{id}.bin/.json`, 360 Hz(`pipeline/build.py:22`, `0001_init.sql:26`) | 사용자 영상의 시계열은 서버에 두지 않음(REVIEW.md R-02) |
| MetricCatalog | 지표 코드, 단위, 근거 라벨, 필요한 입력 | `metric_defs`(code, unit, evidence ∈ measured · computed · estimated), `trial_metrics`, `athlete_metric_stats`(`0001_init.sql:30-56`) | "필요한 입력" 칸. 그리고 세 표를 채우는 코드가 아직 없음(확인: `pipeline/` · `lib/` · `app/` grep 결과 0건) |
| BallBatTracking | 구속, 회전, 무브먼트, 통과 위치, 타구 속도 · 각도, 배트 속도 · 어택 앵글 | 사용자: `pitch_speed_kmh`, `exit_velo_kmh`, `bat_speed_kmh`, `launch_angle_deg`, `plate_x/plate_z`, `zone`, `pitch_type`, `swing_result`, `outcome_source`. OBP: `trials.result_mph`, `public/data/bat-ref.json` | 회전수, 무브먼트, 릴리스 위치 |

단위 주의(확인): 사용자 표는 km/h로 통일(`0002_video_sessions.sql:25-28`), OBP `trials.result_mph`는 mph입니다. 들여올 때 km/h로 바꾸고 원래 단위는 버리지 않고 기록합니다(추론: 0003의 `plate_x`가 m인데 ft 값을 그대로 넣어도 범위 검사 `-1.5~1.5`, `-0.5~2.5`를 통과하는 값이 많아서, 단위 실수를 DB가 잡지 못함. `0003_reps.sql:13-14`).

### 2.2 시계열 파일 규칙 (지금 구현)

결론: 새 출처도 아래 규칙만 지키면 3D 뷰어와 `lib/trial.ts`가 그대로 읽습니다(추론: 뷰어는 헤더의 `columns`, `joints`, `sample_hz`만 보고 값을 꺼냄, `lib/trial.ts:14-31`).

| 항목 | 규칙 | 근거 |
|---|---|---|
| 본문 | `{id}.bin`: Float32 little-endian, 프레임 × 열, 행 우선 | 확인 `pipeline/build.py:3-5`, `lib/trial.ts:2` |
| 헤더 | `{id}.json`: columns, frames, sample_hz, events_ms, joints, markers, segments, units, evidence, body_mass_kg, license | 확인 `pipeline/build.py:335-353` |
| 시간 0 | 투구 = 릴리스, 타격 = 임팩트. 창은 −1,500~+300 ms / −1,200~+300 ms | 확인 `pipeline/build.py:89-112` |
| 힘 | 1,080 Hz → 360 Hz 선형 보간, ÷ 체중(BW), 축 부호 보정 | 확인 `pipeline/build.py:194-209`, `:302` |
| 품질 | 앞발 최대 수직력 < 0.5 BW면 힘 제외, `quality_status = partial` | 확인 `pipeline/build.py:292` |
| DB | `trials.file_path = {motion_type}/{id}`, 업로드는 로컬 service-role 스크립트만 | 확인 `pipeline/upload.py:1-5` |

새 출처가 들어오면 헤더에 **좌표계 이름**(예: `"frame": "obp-pitching"`)과 **출처**를 추가합니다(추론: 지금 헤더에는 좌표계 칸이 없어서, 축이 다른 두 출처를 섞으면 구분할 방법이 없음). 두 번째 출처가 실제로 생길 때 넣습니다.

### 2.3 MetricCatalog: 지표마다 "필요한 입력"을 적는다

결론: 지표 정의에 **필요한 장비와 최소 Hz**를 함께 적어 두면, 어떤 출처에서 어떤 지표를 보여 줄 수 있는지 자동으로 가릴 수 있습니다. `metric_defs`에 `requires text[]`, `min_hz real` 두 칸을 더하는 정도면 됩니다(추론, 지금은 제안).

| 지표 예 | 단위 | 근거 라벨 | 필요한 입력 | 최소 Hz (제안) | 이유 |
|---|---|---|---|---|---|
| 회전 순서 · 분절 간격 | ms | 계산(모캡) · 추정(영상) | 골반 · 몸통 · 팔 · 손 각속도 | 120 | OBP 분절 간격 중앙값이 투구 몸통−골반 41.7 ms, 타격 팔−몸통 13.9 ms (확인: `public/data/chain-ref.json`에서 계산). 한 프레임이 간격보다 충분히 짧아야 함(추론) |
| 골반−어깨 분리각 | ° | 계산 · 추정 | 골반 · 어깨 방향 | 60 | 천천히 바뀌는 각이라 낮은 Hz도 가능(추론) |
| 앞발 지면반력 | BW | 실측 | 힘판 | 힘판 원래 Hz | OBP 힘판 1,080 Hz (확인) |
| 관절 에너지 흐름 | W | 계산 | 힘판 + 관절 모멘트 | 240 이상 | OBP는 투구만 제공 (확인). `pipeline/coach/curves.py`는 착지~릴리스 적분이 POI의 J 값과 맞아(비율 0.98~1.10) W로 봄 (확인: `pipeline/coach/REPORT.md`, 파일 머리 주석) |
| 팔꿈치 내반 토크 | N·m | 계산 | 팔 분절 운동 + 관성 추정 | 240 이상 | OBP `forces_moments`에 `elbow_moment_x/y/z` 있음 (확인: CSV 머리줄). 어느 축이 내반인지는 README 표 순서상 y로 보임(추론) |
| 어택 앵글 | ° | 계산 · 추정 | 배트 sweet spot 궤적 + 임팩트 시각 | 240 이상 | 임팩트 근처에서 360 Hz 기준 프레임당 약 3.5° 바뀜 (확인: `README.md` 「배트 지표」) |
| 배트 속도 | km/h | 실측(센서) · 계산(마커) | 배트 센서 또는 배트 마커 | 240 이상 | — |
| 구속 | km/h | 실측(레이더) · 추정(영상) | 레이더 또는 공 추적 | 영상은 240 | `docs/VISION.md` 4절 |

### 2.4 좌표계

결론: 출처마다 축 방향이 다릅니다. 들여올 때 한 번만 바꾸고, 바꾼 규칙을 헤더에 남깁니다.

| 출처 | +x | +y | +z | 원점 · 단위 | 근거 |
|---|---|---|---|---|---|
| OBP 투구 | 2루 → 홈 | 1루 쪽 | 위 | m | 확인 [baseball_pitching README](https://github.com/drivelineresearch/openbiomechanics/blob/main/baseball_pitching/README.md) 「Global Coordinate System」 |
| OBP 타격 | 홈 → 마운드 | 우타석 쪽 | 위 | m. 원점은 홈플레이트 중심이 아님 | 확인 [baseball_hitting README](https://github.com/drivelineresearch/openbiomechanics/blob/main/baseball_hitting/README.md) 「Global Coordinate System」, `pipeline/obp_contact/README.md` 「정합성 메모」 |
| 앱 3D 화면(three.js) | x | 위(원본 z) | −원본 y | 원본 z-up을 (x, z, −y)로 바꿈 | 확인 `lib/trial.ts:3` |
| Statcast `plate_x/plate_z` | 포수 시점 오른쪽 | — | 위 | ft(추론: `pipeline/statcast/model.py:19` 경계가 ft) | 확인 [csv-docs](https://baseballsavant.mlb.com/csv-docs) "from the catcher's perspective" |
| 앱 `plate_x/plate_z` | 포수 시점 오른쪽 | — | 지면 위 | m | 확인 `supabase/migrations/0003_reps.sql:12` |
| TrackMan `PlateLocSide/Height` | **3루 쪽(포수 왼쪽) +** — 앱과 반대 | — | 위 | 홈플레이트 앞면 통과 지점, ft 또는 m(설정) | 확인: 공식 용어집(단위) + 실제 공개 파일 24개(궤적 역산 · 몸에 맞는 공 29개로 부호 검증). 앱 `plate_x = −PlateLocSide × 0.3048`(ft). `docs/DEVICE_FORMATS.md` 2.3절 |
| HitTrax (OBP `hittrax.csv`) | `poi_x`: 좌타 몸쪽 + | `poi_y`: 위 | `poi_z`: 투수 쪽 + | 원점 = 홈플레이트 뒤 꼭짓점 | 확인 OBP 타격 README `hittrax.csv` 절. `poi_x`+ = 포수 시점 오른쪽(추론: 좌타석은 1루 쪽) |

- OBP 투구와 타격은 x축이 반대입니다(확인, 위 표). 두 종목을 같은 코드로 "앞쪽"을 계산하면 부호가 뒤집힙니다. 앱이 이 차이를 어디서 처리하는지는 이번에 확인하지 않았습니다(미확인: `lib/rig.ts`, 3D 화면 카메라 설정 확인 필요).
- Statcast `plate_x/plate_z`는 2025년까지 홈플레이트 **앞면**, 2026년부터 **가운데** 통과 지점입니다(확인: csv-docs "Through 2025, this was front-of-plate. From 2026 on, this is middle-of-plate"). 두 면 사이 8.5인치(0.216 m) 동안 공이 내려오므로, 하강각 7°면 높이가 약 2.6 cm 다릅니다(추론: 0.216 × tan 7°). 장비마다 기준면을 기록해야 합니다.

---

## 3. 출처별 연결 방법

### 3.1 Driveline OpenBiomechanics (OBP) — 기준 구현

결론: 이미 연결되어 있습니다. 아직 시행 파일에 안 붙은 표(`joint_angles`, `joint_velos`, `forces_moments`, `hittrax.csv`)를 붙이면 팔꿈치 부하와 타구 결과까지 볼 수 있지만, 모두 비상업 조건입니다.

**주는 것**

| 항목 | 값 | 근거 |
|---|---|---|
| 규모 | 투구 411개 · 투수 100명(직구만), 타격 677개 · 타자 98명, HitTrax 짝 604행 | 확인 [OBP README](https://github.com/drivelineresearch/openbiomechanics), 로컬 `data/raw/*/metadata.csv` 행 수 |
| 수준 | 대부분 대학 선수 | 확인 OBP README |
| 표본 | 마커 유래 360 Hz, 힘판 1,080 Hz | 확인 OBP README |
| 표 | 공통: `landmarks`(관절 중심), `joint_angles`, `joint_velos`, `force_plate`, POI, metadata, C3D. 투구만: `energy_flow`, `forces_moments`. 타격만: `hittrax.csv`, 배트 강체 마커 10개 | 확인 종목별 README |
| 필터 | 운동학 20 Hz, 지면반력 40 Hz 4차 Butterworth (투구) | 확인 투구 README |
| `hittrax.csv` 칸 | `pitch`(머신 구속, mph), `strike_zone`, `la`(°), `dist`(ft), `res`, `bearing`(°), `vertical_distance` · `horizontal_distance`(in, 존 중심 기준), `poi_x/y/z`, `pitch_angle`(°) | 확인 타격 README |

**모델에 넣는 법 (지금 구현)**

- `pipeline/download.sh` → `pipeline/build.py` → `pipeline/upload.py` 순서. 결과는 `trials`, `athletes` 표와 Storage `trials` 버킷입니다(확인).
- 이벤트: 투구는 `pkh_time`, `fp_10_time`, `fp_100_time`, `MER_time`, `BR_time`, `MIR_time`, 타격은 `fp_10_time`, `fp_100_time`, `contact_time`을 ms로 바꿔 `events`에 넣습니다(확인 `pipeline/build.py:89-112`).
- 커밋된 `build.py`는 시행 파일에 `energy_flow`만 붙이고 `forces_moments`는 받기만 합니다(확인: `CONFIG.extra_tables = ["energy_flow"]`, `pipeline/build.py:111`). `joint_angles` · `joint_velos` · `hittrax.csv` · `data_dictionary.csv`는 `pipeline/download.sh`가 받고, `build.py`가 주요 관절 각도 · 각속도 열을 시행 파일에 붙입니다(확인: `pipeline/download.sh`, `pipeline/build.py` `JOINT_COLUMNS`).

**계산할 수 있는 코칭 지표**: 회전 순서 · 간격, 분리각, 지면반력(BW), 에너지 흐름(투구), 배트 속도 · 어택 앵글(타격, `public/data/bat-ref.json`), 팔꿈치 모멘트(투구, `forces_moments`를 붙이면).

**한계**
- 투구는 직구만, 타격은 약 65 mph 머신 공 하나라서 구종 · 코스 분석은 못 합니다(확인 `pipeline/obp_contact/README.md`).
- 타자 한 명당 4~9스윙이라 선수별 지도는 못 만듭니다(확인 같은 문서).
- Blast 센서 배트 속도와 마커 계산 배트 속도는 같은 스윙에서도 다릅니다. 마커 값 − Blast 값의 중앙값 −3.2 km/h, 절대 차 평균 5.6 km/h(n = 647)입니다(확인: `public/data/bat-ref.json`에서 계산). 장비가 바뀌면 기준도 다시 잡아야 하는 이유입니다.

**이용 조건**(확인 [OBP README 「License」](https://github.com/drivelineresearch/openbiomechanics)): 코드는 MIT, 데이터는 CC BY-NC-SA 4.0. 영리 목적 사용 금지. 그리고 프로 구단 · 금융 분석 회사의 직원 · 계약자 · 주요 주주는 **어떤 용도로도** 쓸 수 없습니다. 이 앱은 OBP 파생 파일을 유료판 전에 빼거나 바꿀 목록에 올려 두었습니다(확인 `LICENSE-DATA.md` 「상업화 전 교체 목록」).

### 3.2 다른 모션캡처 연구실 (Vicon · Qualisys · Theia 마커리스)

결론: C3D나 관절 중심 CSV를 받아 `build.py`의 매핑 표만 출처별로 바꾸면 됩니다. 이벤트(앞발 착지 · MER · 릴리스/임팩트)와 힘판이 없으면 에너지 · 지면반력 지표는 못 만듭니다.

| 단계 | 할 일 | 지금 코드 |
|---|---|---|
| 1. 관절 이름 매핑 | 연구실의 관절 중심 이름 → 앱 관절 키(`lead_hip`, `throw_elbow` …) | 확인 `PITCHING_JOINTS`(`pipeline/build.py:53`), `hitting_joints()`(`:36`) |
| 2. 마커 | C3D 마커 라벨 목록, mm → m, 0,0,0은 가림으로 처리 | 확인 `MARKERS`(`:118`), `read_markers()` |
| 3. 이벤트 | 앞발 착지(힘판 문턱), MER(어깨 외회전 최대), 릴리스/임팩트 | 확인 `CONFIG.events`(`:89-112`). OBP는 이벤트 시각을 표로 줌 |
| 4. 힘판 | 판 좌표 → 실험실 좌표, 부호 확인, ÷ 체중 | 확인 `force_signs()`(`:194`). 부호는 출처마다 다시 검증(OBP도 예외가 있었음) |
| 5. 좌표계 | 2.4절 표에 한 줄 추가, 헤더에 좌표계 이름 | 제안 |

- 관절 중심을 연구실이 계산해 주면(예: Visual3D 결과) 1~4단계로 끝납니다. 원시 C3D만 오면 관절 중심 계산 모델을 따로 정해야 해서 일이 커집니다(추론).
- 마커리스(Theia 등)의 관절 위치는 마커 기준과 평균 52~57 mm 차이가 납니다(확인: [Aguinaldo 2026](https://pubmed.ncbi.nlm.nih.gov/41294254/) 초록, 투수 18명). 그래서 근거 라벨은 "실측"이 아니라 "추정"으로 붙이기를 권합니다(추론).
- 샘플링은 240 Hz 이상을 권합니다(추론: 회전 간격 13~42 ms를 프레임 여러 개로 나누려면 필요. 비교 연구도 240 Hz를 씀, [Slowik 2019](https://europepmc.org/article/MED/30721094)).

### 3.3 Hawk-Eye / Statcast

결론: 공개 CSV는 공 · 배트 결과만 있고 몸 동작 시계열은 없습니다. 이 앱에는 연구 기준표로만 쓰고 싣지 않습니다. 팀용 자세 데이터(18점, 30 Hz)는 순서 판정에 너무 거칩니다.

**공개 CSV 칸**(확인 [csv-docs](https://baseballsavant.mlb.com/csv-docs))

| 칸 | 뜻 | 단위 |
|---|---|---|
| `release_speed` | 구속 | mph |
| `release_pos_x`, `release_pos_z` | 릴리스 위치(포수 시점) | ft |
| `release_extension` | 익스텐션 | ft |
| `pfx_x`, `pfx_z` | 무브먼트(포수 시점) | ft |
| `vx0`, `vy0`, `vz0` / `ax`, `ay`, `az` | y = 50 ft 지점 속도 · 가속도 | ft/s, ft/s² |
| `plate_x`, `plate_z` | 홈플레이트 통과 위치(포수 시점). 2025년까지 앞면, 2026년부터 가운데 | 문서에 단위 없음, ft(추론) |
| `sz_top`, `sz_bot` | 존 위 · 아래. 2026년부터 ABS 존 | 문서에 단위 없음 |
| `release_spin_rate`, `spin_axis` | 회전수, 2D 회전축 | rpm, 0~360° |
| `arm_angle` | 어깨 → 공 선과 지면 사이 각 | ° (문서는 암시만) |
| `launch_speed`, `launch_angle` | 타구 속도 · 발사각 | mph, ° |
| `bat_speed` | sweet spot 배트 속도 | mph(문서는 암시만) |
| `swing_length` | 배트 헤드 이동 거리 합 | ft |
| `attack_angle`, `attack_direction`, `swing_path_tilt` | 접촉 시 배트 진행 각(상하 · 좌우), 접촉 전 40 ms 스윙 평면 기울기 | 문서에 단위 없음, ° (추론) |
| `intercept_ball_minus_batter_pos_x_inches`, `_y_inches` | 접촉점과 타자 질량중심 거리 | in |

- `attack_direction`은 용어집과 CSV 부호가 반대입니다(확인: `pipeline/statcast/REPORT.md` 「데이터와 정합성」, 몸쪽 공에서 평균 −5°).
- 모델 연결: 투구 1개 = Rep 1행. 하지만 이용 조건 때문에 사용자 표에는 넣지 않고 `pipeline/statcast/`의 내부 연구에만 씁니다(확인 `LICENSE-DATA.md`).

**팀용 자세 데이터**
- 몸 18점을 초당 30번 추적합니다(확인, 2차 출처: [Built In 2020](https://builtin.com/articles/mlb-statcast-tech-update-hawk-eye-integration). MLB 원문 [2020 Statcast update](https://www.mlb.com/news/2020-statcast-update-includes-pose-tracking-capabilities)는 406으로 못 읽음).
- "팀에게만 API로 준다"는 부분은 미확인입니다. Built In은 "구단 · 업체 · 방송사가 REST API로 받는다"고만 씁니다(확인).
- 30 Hz면 한 프레임이 33 ms입니다. OBP 분절 간격 중앙값(투구 몸통−골반 41.7 ms, 팔−몸통 33.3 ms, 타격 팔−몸통 13.9 ms, 손−팔 19.4 ms)이 한 프레임 안팎이라 회전 순서를 가리기 어렵습니다(추론: 수치는 `public/data/chain-ref.json`에서 계산, 확인).
- 30 Hz에서 쓸 만한 지표: 보폭(마커 기준과 일치도 CCC > 0.85, 확인 Aguinaldo 2026), 최대 분리각(추론: 느리게 변함). 힘판이 없어서 지면반력 · 에너지 흐름은 못 만듭니다.

**이용 조건**: MLB 이용약관상 개인 · 비상업 이용만 허용, 자동 수집 금지, 복제 · 배포 금지(이 저장소의 이전 조사 `pipeline/statcast/REPORT.md` 「이용 조건」. 이번에 [mlb.com/tou](https://mlb.com/tou) 원문은 406으로 다시 읽지 못함, 미확인).

### 3.4 TrackMan CSV

결론: 사용자가 TrackMan 세션 CSV를 올리면 공 1개 = Rep 1행(`source = 'device'`)으로 넣습니다. 칸 이름 · 단위 · 부호 · 값 목록은 공식 용어집과 실제 공개 파일로 확인했습니다(`docs/DEVICE_FORMATS.md` 2절). 구현: `lib/devices/import.ts`, 화면 `/report?import=1`(시험 중).

| TrackMan 칸 | 앱 칸 | 변환 | 근거 |
|---|---|---|---|
| `RelSpeed` | `pitch_speed_kmh` | Imperial(mph)이면 × 1.609344, Metric이면 이미 km/h(m/s 아님) | 확인(용어집 예시 값). 단위는 길이 칸(`RelHeight`) 값으로 판정 |
| `RelSide`, `RelHeight`, `Extension` | (칸 없음) | 필요할 때 칸 추가 | 미확인 |
| `SpinRate`, `InducedVertBreak`, `HorzBreak`, `VertApprAngle` | (칸 없음) | 필요할 때 칸 추가 | 미확인 |
| `PlateLocSide`, `PlateLocHeight` | `plate_x`, `plate_z` | `plate_x = −PlateLocSide × 0.3048`, `plate_z = PlateLocHeight × 0.3048`(ft일 때. m면 × 1) | 확인: + = 3루 쪽(포수 왼쪽)이라 부호를 뒤집음. 앞면 통과 · 단위는 용어집 |
| `TaggedPitchType` | `pitch_type` | Fastball · FourSeamFastBall · Four-Seam · Sinker · Cutter → fastball, Slider · Sweeper · Curveball → breaking, ChangeUp · Changeup · Splitter → offspeed, Knuckleball · Other · Undefined · 빈 값 → unknown. `Undefined`면 `AutoPitchType` | 확인(실제 파일 6,893구). 철자 변형이 있어 대소문자 무시 비교 |
| `PitchCall` | `swing_result` | StrikeSwinging → whiff, FoulBall · FoulBallNotFieldable · FoulBallFieldable(Yakkertech Foul · FoulTip) → foul, InPlay → in_play, BallCalled · StrikeCalled · BallinDirt · BallIntentional → take, HitByPitch → 비움 | 확인(실제 파일. 용어집에 없는 FoulBall* 값이 나옴) |
| `ExitSpeed`, `Angle` | `exit_velo_kmh`, `launch_angle_deg` | mph → km/h | 미확인(단위) |
| `Direction`, `Distance` | (칸 없음) | `note` 또는 칸 추가 | 미확인(단위) |

- 존 칸(`zone`)은 `plate_x`를 타자 기준으로 바꿔서 정합니다. 우타자면 그대로, 좌타자면 부호를 뒤집어 "바깥쪽 +"로 만들고 3등분합니다. 이 변환은 이미 `pipeline/statcast/prep.py:64-66`(`x_away`, `z_norm`)과 `model.py:19-30`(`XB`, `ZB`, `add_region`)에 있습니다(확인). TrackMan CSV에는 존 위 · 아래 높이가 없어서, 지금 구현은 고정값 0.46~1.07 m를 씁니다(`lib/devices/import.ts` `SZ_BOT_M` · `SZ_TOP_M`). 선수 키 기준 값은 결정 필요입니다.
- `outcome_source`는 `radar`로 둡니다(확인: 허용 값 radar · app · sensor · other, `0002_video_sessions.sql:35`).
- 이용 조건: Data API는 선택 추가 기능이고 별도 서비스 약관 서명이 필요합니다(확인 [Data API 소개](https://support.trackmanbaseball.com/hc/en-us/articles/5089419125403), Zendesk API로 읽음). 사용자가 자기 세션 CSV를 올리는 경로는 API 계약 없이 가능하다고 보지만(추론), 재배포 조항은 계약서로 확인해야 합니다.

### 3.5 그 밖의 장비

결론: 넷 다 "공 1개 또는 스윙 1번 = 1행" 결과값만 줍니다. 동작 시계열은 없습니다. 0003 칸으로 충분합니다.

| 장비 | 주는 것 | 내보내기 | 앱 칸 · `outcome_source` | 근거 |
|---|---|---|---|---|
| Rapsodo | 투구 · 타구 결과(칸 이름 미확인) | 보고서 다운로드만. CSV는 "더 높은 클라우드 구독"에서만 | `pitch_speed_kmh`, `exit_velo_kmh`, `launch_angle_deg` · `radar`(측정 방식 미확인) | 확인 [Rapsodo FAQ](https://www.rapsodo.com/pages/faq-baseball) |
| Blast Motion | Bat Speed, Attack Angle, Vertical Bat Angle, Time to Contact, Peak Hand Speed, Power, On-Plane Efficiency, Rotational Acceleration, Early Connection, Connection | 앱 · 웹에서 CSV · Excel 저장 | `bat_speed_kmh` · `sensor`. 나머지는 `note` 또는 칸 추가 | 확인 지표 이름 [Metric Definitions](https://blastmotion.com/support/baseball/metric-definitions-3/)(정의 · 단위는 앱 영상에만 있음), 내보내기 [Blast 도움말](https://blastmotion.com/?p=1079)(종목 구분 없는 글) |
| HitTrax | 타구 속도, 발사각, 비거리, 방향, 접촉점 | 내보내기 칸 이름 미확인. OBP README는 "HitTrax 원자료를 내려받아 본 사람은 대부분 알아볼 칸"이라고 씀 | `exit_velo_kmh`, `launch_angle_deg`. `horizontal_distance`(in)는 `plate_x = −값 × 0.0254`(추론: + = 우타 몸쪽 = 포수 왼쪽). `plate_z`는 존 중심 높이를 몰라서 못 채움 · `other` | 확인 OBP 타격 README. [MiLB 기사](https://www.milb.com/rochester/news/redwings-x-hittrax)는 406으로 못 읽음 |
| Pocket Radar | 속도 하나 | **Smart Coach Radar + Pocket Radar Sports 앱**만 속도 기록 CSV 내보내기. Ball Coach 등 다른 모델은 앱과 연결 안 됨(손 입력만). Smart Coach 측정 범위 25~130 mph | `pitch_speed_kmh` 또는 `exit_velo_kmh` · `radar` | 확인 [Pocket Radar 앱 지원](https://www.pocketradar.com/pages/app-support-legacy), [Sports 앱](https://www.pocketradar.com/pages/pocket-radar-sports-app) |

- HitTrax `strike_zone` 번호는 **투수 시점** 그림입니다(확인 OBP 타격 README). 앱의 `zone`은 타자 기준 칸이라(1 = 높은 몸쪽, `0002_video_sessions.sql:31`) 손잡이별 변환표가 필요합니다(추론).
- 장비 CSV는 사용자가 직접 올린 자기 기록이므로 이 앱의 상업 조건과 충돌하지 않는다고 봅니다(추론). 각 회사 이용약관의 데이터 소유 조항은 미확인입니다.

---

## 4. 새 집단으로 코칭 기준 다시 만들기

결론: 기준(분포 · 곡선 · 문턱)은 집단과 센서에 묶여 있습니다. 새 데이터가 들어오면 같은 파이프라인을 다시 돌리고, 사전 등록한 게이트를 통과한 지표만 앱에 냅니다.

**절차** (코칭 파이프라인 `pipeline/coach/`, OBP로 한 번 끝까지 돌렸습니다 — 확인: `pipeline/coach/PREREG.md`, `pipeline/coach/REPORT.md`, 재현 명령은 REPORT 「재현」)

| 단계 | 하는 일 | 산출 |
|---|---|---|
| 1. features | 전체 신호에서 시행별 파생 지표 계산(힘판 충격량, 머리 이동, 손 · 배트 경로, 투구 에너지 흐름 순서). 결과 변수와의 관계는 보지 않음 | `results/features_{motion}.csv` |
| 2. catalog | POI · 파생 지표를 use · duplicate · exclude로 분류. 규칙 제외, 결측 20% 초과 제외, 선수 평균 신뢰도 0.7 미만 제외, 중복(\|r\| > 0.98), 공선성 묶음(선수 평균 \|r\| > 0.7) | `results/catalog.json` |
| 3. curves | 국면마다 101점으로 시간 정규화한 관절 각도 · 각속도 · 힘 · 에너지 곡선 | `results/curves_{motion}.npz` |
| 4. 사전 등록 | 결과를 보기 전에 후보 · 방법 A~I · 게이트를 문서로 고정하고 커밋 | `PREREG.md` |
| 5. analyze | A 전체 성적표, B 연관 선별(선수 평균 부분 r, 선수 순열, BH-FDR q = 0.10), C 곡선 구간(군집 순열), D 타구 생성, E 에너지 경로, F 재현성, G 비슷한 선수, H 영상 지표, I 메타데이터 | `results/*.json`, `REPORT.md` |
| 6. export | 게이트 통과 표시(`pass`)를 붙여 앱용 기준표로 내보냄. 금지 단어 검사 포함 | `public/data/coach/{pitch,swing}.json` |

OBP 결과: 투구 64개 후보 중 15개, 타격 59개 중 6개가 B를 통과했습니다(확인 REPORT). 앱 코칭 엔진은 `lib/coach.ts`이고 통과 지표만 문구로 냅니다.

새 출처를 넣을 때는 1단계 앞에 `build.py`식 변환(2.2절)을 두고, 지표의 "필요한 입력"(2.3절)이 없는 출처는 해당 지표를 건너뜁니다(추론).

**다시 추정해야 하는 이유**
- 수준이 다릅니다. OBP는 대부분 대학 선수입니다(확인). 고교 · 사회인 · 프로는 분포와 곡선이 다를 수 있습니다(추론).
- 센서가 다릅니다. 같은 스윙인데 Blast와 마커 배트 속도가 평균 5.6 km/h 다릅니다(확인, 3.1절). 마커리스 관절 위치는 마커와 52~57 mm 다릅니다(확인, 3.2절). 기준표를 센서마다 따로 두거나, 짝 데이터로 보정식을 만든 뒤 합칩니다(추론).
- 시행 조건이 다릅니다. OBP 타격은 머신 공 하나, 투구는 직구만입니다(확인).

**게이트**
- 지표를 여러 개 동시에 보므로 Benjamini–Hochberg FDR로 거짓 발견을 막습니다.
- 신뢰구간은 **선수 단위 부트스트랩**으로 냅니다. 한 선수의 시행끼리는 닮아서, 시행 단위로 뽑으면 구간이 실제보다 좁아집니다(추론). 이 저장소의 Statcast 실험도 타자 단위 GroupKFold와 부트스트랩을 썼습니다(확인 `pipeline/statcast/REPORT.md`).

**선수 사이 관계 ≠ 한 선수 안의 효과**
- 프로 투수 64명에서 구속과 팔꿈치 내반 토크의 관계는 선수 사이 R² = 0.076, 한 선수 안 R² = 0.957이었습니다(확인: [Slowik 2019, J Athl Train](https://europepmc.org/article/MED/30721094), Europe PMC 초록).
- 그래서 "빠른 투수는 X가 크다"를 근거로 "당신이 X를 키우면 빨라진다"고 말하지 않습니다. 개인 효과는 같은 선수의 반복 기록으로만 봅니다(추론).

---

## 5. 연결 순서와 약관

### 5.1 연결 순서 제안

결론: 지금 스키마에 바로 들어가고 상업 조건 문제가 없는 사용자 장비 CSV가 1순위입니다.

| 순위 | 출처 | 이유 | 선행 작업 | 막는 것 |
|---|---|---|---|---|
| 1 | Pocket Radar · Blast CSV | 칸 1~2개. 0003 칸에 그대로 들어감. 사용자 소유 기록 | CSV 열 이름 확인(실제 파일), km/h 변환 | 없음 |
| 2 | TrackMan · Rapsodo CSV | 코스(`plate_x/z`)까지 들어와 약점 지도 입력이 정확해짐(손 기록 대신) | 단위 · 부호 검증, 존 높이 기본값 | Rapsodo는 상위 구독 필요(확인) |
| 3 | HitTrax CSV | 타구 결과 많음 | 칸 이름 확인, 투수 시점 존 번호 변환표 | 칸 이름 미확인 |
| 4 | 다른 연구실 모션캡처 | 수준이 다른 집단으로 기준 재추정 | `build.py` 매핑 분리, 좌표계 칸 | 데이터 계약 |
| 5 | Hawk-Eye 자세 · Statcast | 내부 연구용 기준 | 없음(이미 `pipeline/statcast/`) | MLB 약관, 팀 계약 |

### 5.2 약관 · 라이선스

| 출처 | 허용 | 제한 | 근거 |
|---|---|---|---|
| OBP | 비영리 이용 · 변경 · 공유(같은 조건) | 영리 금지. 프로 구단 · 금융 분석 회사 관계자는 어떤 용도도 금지 | 확인 [OBP README](https://github.com/drivelineresearch/openbiomechanics) |
| Statcast(Savant) | 개인 · 비상업 | 자동 수집 · 복제 · 배포 금지 | 이전 조사 `pipeline/statcast/REPORT.md`, 이번 재확인 실패(미확인) |
| TrackMan | 사용자 자기 세션 CSV | Data API는 유료 추가 기능 · 서명 약관(미확인) | 원문 403 |
| Blast Motion | 자기 지표 CSV · Excel 내보내기 | 약관 미확인 | 확인(내보내기만) [도움말](https://blastmotion.com/?p=1079) |
| Rapsodo | 보고서 다운로드. CSV는 상위 클라우드 구독 | 약관 미확인 | 확인 [FAQ](https://www.rapsodo.com/pages/faq-baseball) |
| HitTrax | 내보내기 기능 있음(미확인) | 칸 이름 · 약관 미확인 | MiLB 기사 406 |
| Pocket Radar | 속도 기록 CSV | 약관 미확인 | 확인 [앱 지원](https://www.pocketradar.com/pages/app-support-legacy) |

---

## 6. 개인정보

결론: 선수 기록은 개인정보입니다. 이 앱은 원본 영상을 기기 밖으로 보내지 않는 원칙을 장비 데이터에도 그대로 적용하고, 미성년자는 보호자 동의를 받습니다.

- 지금 구조(확인): 클라우드 표는 본인 행만 읽고 씁니다(RLS, `0002_video_sessions.sql:43-46`). 계정을 지우면 기록도 지워집니다(`on delete cascade`, `:8`). 원본 영상과 관절 궤적은 서버로 보내지 않습니다(REVIEW.md R-02, `lib/session.ts:1-5`).
- 장비 CSV에는 선수 이름 · 팀 · 날짜 · 장소가 들어 있을 수 있습니다(추론). 들여올 때 앱 칸에 해당하는 값만 남기고, 원본 파일은 서버에 올리지 않습니다(추론: R-02와 같은 원칙).
- `label`은 자유 입력(40자)이라 실명이 들어갈 수 있습니다(확인 `0002_video_sessions.sql:11`). 화면 안내로 별칭을 권합니다(추론).
- 미성년자: 한국 개인정보 보호법은 만 14세 미만의 개인정보 처리에 법정대리인 동의를 요구합니다(미확인: 법 제22조의2 원문 확인 필요). 고교 · 유소년 선수가 많은 종목이라 가입 흐름에 나이 확인과 보호자 동의가 필요합니다(추론).
- 부상 이력 같은 건강 정보는 민감정보로 다뤄질 수 있습니다(미확인: 법 제23조 확인 필요). 지금은 받지 않으므로, 받기 전에 따로 검토합니다.
- 연구 데이터(OBP)는 이름 없이 숫자 ID만 있습니다(확인 `data/raw/*/metadata.csv`의 `user`).

---

## 출처

- OpenBiomechanics: https://github.com/drivelineresearch/openbiomechanics (README, `baseball_pitching/README.md`, `baseball_hitting/README.md`)
- Baseball Savant CSV 문서: https://baseballsavant.mlb.com/csv-docs
- Statcast 자세 추적(2차 출처): https://builtin.com/articles/mlb-statcast-tech-update-hawk-eye-integration
- MLB 2020 Statcast update(이번에 못 읽음): https://www.mlb.com/news/2020-statcast-update-includes-pose-tracking-capabilities
- MLB 이용약관(이번에 못 읽음): https://mlb.com/tou
- TrackMan(이번에 못 읽음): https://support.trackmanbaseball.com/hc/en-us/articles/5089413493787-Radar-Glossary-Of-Terms , https://support.trackmanbaseball.com/hc/en-us/articles/5089419125403
- Rapsodo FAQ: https://www.rapsodo.com/pages/faq-baseball
- Blast Motion: https://blastmotion.com/support/baseball/metric-definitions-3/ , https://blastmotion.com/?p=1079
- HitTrax(이번에 못 읽음): https://www.milb.com/rochester/news/redwings-x-hittrax
- Pocket Radar: https://www.pocketradar.com/pages/app-support-legacy
- Slowik et al. 2019, Fastball Velocity and Elbow-Varus Torque: https://europepmc.org/article/MED/30721094
- Aguinaldo et al. 2026, Hawk-Eye · Theia3D 정확도: https://pubmed.ncbi.nlm.nih.gov/41294254/
- 저장소 안 근거: `pipeline/build.py`, `pipeline/statcast/REPORT.md`, `pipeline/obp_contact/README.md`, `supabase/migrations/0001~0003`, `lib/trial.ts`, `lib/session.ts`, `LICENSE-DATA.md`, `REVIEW.md`
