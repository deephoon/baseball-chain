# 야구 영상 비전 적용 가이드

> YOLO 같은 영상 인식 기술을 이 앱(브라우저 우선, 상업화 가능성 유지)에 어떻게 쓸 수 있는지 정리한 문서입니다.
> 작성 2026-12-20. 폰 · 영상 고도화는 지금 진행 중인 코칭 작업 **다음** 프로젝트입니다. 이 문서는 그때 쓸 설계 근거입니다.
> 라이선스 내용은 법률 자문이 아닙니다.

**근거 라벨**

| 라벨 | 뜻 |
|---|---|
| 확인 | 이번 조사에서 원문을 직접 읽음. 링크나 `경로:줄`을 붙임 |
| 추론 | 확인한 사실에서 이끈 판단. 이유나 계산을 붙임 |
| 미확인 | 원문을 못 읽었거나 기억에 기댄 내용. 확인할 방법을 붙임 |

---

## 1. 결론

- 폰 한 대로 믿고 쓸 수 있는 것은 **몸 회전 순서와 대략의 타이밍**(지금 `/analyze`)까지입니다. 그다음 후보는 **240 fps 측면 영상의 구속**입니다. 배트 속도는 공개된 실측 검증이 없어 실험으로만 다룹니다.
- 상업화 가능성을 지키려면 Ultralytics YOLO(AGPL-3.0), BaseballCV(AGPL-3.0 커뮤니티판), Sapiens · CoTracker3(CC BY-NC), MotionBERT의 Human3.6M 가중치는 유료판에 싣지 않습니다. 후보는 검출 RF-DETR N/S/M/L · RT-DETR · YOLOX(Apache-2.0), 2D 자세 MediaPipe · RTMPose · ViTPose(Apache-2.0), 3D 몸 SAM 3D Body(SAM License) + MHR(Apache-2.0)입니다.
- 브라우저 실행은 onnxruntime-web WASM이 기본입니다. WebGPU는 공식 문서에 "실험 기능"으로 적혀 있고, Safari · iOS는 지원 목록에 없습니다.
- 물리 한계가 가장 큰 벽입니다. 90 mph 공은 60 fps에서 한 프레임에 67 cm 갑니다. 구속과 어택 앵글은 프레임 하나의 오차가 그대로 결과 오차가 되므로, 240 fps와 물리 보정(공 지름 · 낙하 g)을 전제로 합니다.
- 적용 순서는 ① 240 fps 구속 → ② 배트 경로 → ③ 여러 투구 겹쳐 보기 → ④ 서버 선택형 3D 몸입니다. 단계마다 정답 데이터와 사전 등록한 게이트를 통과해야 화면에 냅니다.

---

## 2. 촬영 환경별 가능 범위

결론: 카메라 수와 프레임률이 할 수 있는 일을 정합니다. 폰 한 대는 "2D 타이밍", 방송은 "대략의 3D 자세와 구종 추정", 구장 다중 카메라는 "공 · 배트 · 몸 3D"까지 갑니다.

| 환경 | 카메라 | 할 수 있는 것 | 어려운 것 | 근거 |
|---|---|---|---|---|
| (a) 폰 측면 60~240 fps | 1대, 고정 | 회전 순서 · 간격, 분리각(지금 기능). 240 fps면 공 궤적 2D와 구속(보정 필요) | 깊이, 회전수, 배트 3D, 힘 | 확인 `README.md` 「영상 진단」 |
| (b) 방송 | 30~60 fps, 움직이는 카메라, 중견수 시점 | 투수 3D 자세 추정, 구종 추정(6종 61~68%, 8종 80.4%), 구속 회귀 RMSE 3.6 mph | 카메라 컷 · 줌, 공이 관중석 배경에 묻힘, 영상 권리 | 3절 표 |
| (c) 구장 다중 카메라 | Hawk-Eye 12대. 투구용 5대가 2023년 100 → 300 fps | 공 · 배트 · 몸 3D, 몸 18점 30 Hz | 데이터 접근 계약 | 아래 |

**(b) 방송**
- MLB-YouTube 클립은 60 fps입니다(확인: [Piergiovanni & Ryoo 2018](https://arxiv.org/abs/1804.03247) 본문 "The YouTube videos contain 60fps"). 다른 연구의 중견수 영상은 30 fps였습니다(확인: [Wiedemann 2020](https://arxiv.org/abs/2003.03856) 4.1절).
- 방송 중견수 화면에서는 공이 관중석 배경에 묻혀 거의 보이지 않아, 공 추적은 측면 화면에서 했습니다(확인: Wiedemann 2020).

**(c) 구장 다중 카메라**
- 구장마다 Hawk-Eye 12대. 예전에는 투구 추적 5대가 100 fps, 선수 · 타구 추적 7대가 50 fps였고, 2023년에 투구 추적 카메라가 300 fps로 바뀌었습니다. 위치는 홈 뒤 2대, 1루 · 3루 쪽 각 1대, 중견수 쪽 1대입니다(확인: [SI 2023-11-15](https://www.si.com/mlb/2023/11/15/how-it-works-mlb-pitch-tracking-baseball-statcast)).
- 배트 추적은 이 고속 카메라 5대로 하고, 배트 속도는 헤드에서 약 6인치 안쪽 sweet spot에서 잽니다(확인: [MLB 2024-05-13](https://www.mlb.com/news/what-you-need-to-know-about-statcast-bat-tracking)). 이 글에 정확도 수치는 없습니다(확인).
- 몸 자세는 18점을 초당 30번 추적합니다(확인, 2차 출처: [Built In 2020-10-05](https://builtin.com/articles/mlb-statcast-tech-update-hawk-eye-integration)).
- 대학 투수 18명을 마커 · Hawk-Eye · Theia3D로 동시에 찍은 연구에서, 관절 위치 평균 오차는 Hawk-Eye 56.6 mm, Theia3D 52.0 mm였습니다. 보폭은 잘 맞았고(CCC > 0.85) 어깨 회전 값은 흔들렸습니다(확인: [Aguinaldo 2026, J Sports Sci](https://pubmed.ncbi.nlm.nih.gov/41294254/) 초록, [UKY 페이지](https://scholars.uky.edu/en/publications/assessing-the-accuracy-of-in-stadium-and-portable-multi-camera-ma/)는 403이라 Europe PMC로 읽음).

---

## 3. 작업별 모델 · 라이선스 · 정확도

결론: 야구 전용으로 공개된 모델은 대부분 AGPL이라 쓸 수 없습니다. Apache 범용 검출기에 **직접 찍고 직접 라벨한 데이터**로 학습시키는 길이 유일하게 깨끗합니다.

### 3.1 작업 표

| 작업 | 상업 가능 후보 (라이선스) | 쓰지 않는 것 (이유) | 브라우저 | 현실적 정확도 |
|---|---|---|---|---|
| 공 검출 · 추적 | RF-DETR N/S/M/L (Apache-2.0), RT-DETR (Apache-2.0), YOLOX (Apache-2.0), D-FINE (코드 Apache-2.0), TrackNetV3 (MIT, 가중치 포함). 추적기는 SORT 방식 직접 구현 | YOLO26/YOLO11 (AGPL-3.0 또는 유료), BaseballCV `ball_tracking` (AGPL), D-FINE의 Objects365 가중치 (상업 허용 보장 없음) | ONNX → onnxruntime-web (추론) | 범용 COCO 검출기는 방송 투구 영상의 10% 미만에서만 공을 찾음. 차영상 방식은 95% (확인 Wiedemann 2020) |
| 배트 검출 · 경로 · 속도 | 손목 키포인트(MediaPipe) + 배트 끝 · 손잡이 검출. RF-DETR 분할 · Keypoint(Preview) (Apache-2.0), 라벨 작업에 SAM 2 (Apache-2.0) | BaseballCV `bat_tracking.pt` (AGPL) | 가능(추론) | 방송 영상 배트 검출 22.3% 프레임, 움직임 검출을 더해 66.8% (확인 Wiedemann 2020). 연구실 측면 1대 키포인트 평균 2.4~2.6 px, 배트 속도 · 각도 오차는 미공개 (확인 Driveline, 6.2절) |
| 2D 자세 | MediaPipe Pose (Apache-2.0, 지금 사용), RTMPose · RTMO · RTMW (mmpose, Apache-2.0), ViTPose (Apache-2.0) | Sapiens (CC BY-NC 4.0) | MediaPipe는 지금 WASM으로 동작(확인 `README.md`) | 렌더링한 프로 시행 영상에서 지금 판정(MediaPipe 2D 기반)의 스윙 골반 45° 회전 시각 오차 약 ±5 ms, 몸통 약 −70 ms (확인 `README.md:82`). 모델 자체 정확도 수치는 이번에 보지 않음(미확인) |
| 단안 3D 자세 | SAM 3D Body (SAM License) + MHR (Apache-2.0), GVHMR (PRL, 조건부) | MotionBERT Human3.6M 가중치 (비상업), Sapiens | SAM 3D Body는 631M · 840M 파라미터라 서버(추론). MotionBERT는 지금 WASM 실험 기능 | pitchAI(카메라 1대)는 마커 대비 시계열 각도 RMSE 4.37~20.78°, 팔 속도 RMSE 3.62 m/s (확인, 5절). 이 저장소 MotionBERT: 가상 폰 화면(4 px 잡음)에서 스윙 골반 · 몸통 45° 회전 오차 중앙값 24 · 15 ms (확인 `README.md:81`). 렌더링 영상에서 몸통 오차를 약 −70 ms → 대부분 ±20 ms로 줄였지만 분리각은 25~40° 작게 나옴 (확인 `README.md:82`) |
| 홈플레이트 · 존 · 글러브 · 프레이밍 | RF-DETR에 직접 라벨 학습 | BaseballCV `glove_tracking` · `homeplate_tracking` (AGPL) | 가능(추론) | 공개 검증 없음(미확인). 존 높이는 타자 자세에서 추정해야 하고, 프레이밍은 포수 뒤 · 중견수 시점이 필요(추론) |
| 영상으로 구종 | — | — | — | 방송 6종: 원 논문 최고 36.4%(무작위 17.0%), 골격 기반 후속 연구 61~68%. 방송 3D 운동학 8종 80.4%(투구 119,561개) (확인, 아래) |
| 선수 추적 | SORT · ByteTrack 계열. `roboflow/trackers` (Apache-2.0, Python) | — | 직접 구현 필요(추론) | 이 앱은 한 화면에 선수 한 명이라 우선순위 낮음(추론) |
| 점 추적 | — | CoTracker3 (대부분 CC BY-NC) | — | — |

### 3.2 라이선스 세부 (확인한 것만)

| 대상 | 내용 | 근거 |
|---|---|---|
| Ultralytics (YOLO26 · YOLO11) | 저장소 라이선스 AGPL-3.0. 상업 제품은 Enterprise License로 AGPL 의무를 피함. YOLO26은 2026-01-14 출시, 블로그는 ONNX · TensorRT · CoreML · OpenVINO 내보내기를 언급 | 확인 [GitHub](https://github.com/ultralytics/ultralytics), [YOLO26 블로그](https://www.ultralytics.com/blog/ultralytics-yolo26-the-new-standard-for-edge-first-vision-ai)(블로그 자체에는 AGPL 문구 없음) |
| RF-DETR | `rfdetr` 패키지(학습 · 추론 · 내보내기 코드), 검출 N/S/M/L, 분할 전 크기, Keypoint(Preview)는 Apache-2.0. 검출 Atto/Femto/Pico · XL · 2XL · NAS는 PML 1.0(자체 호스팅 상업 사용은 Enterprise 필요) | 확인 [GitHub](https://github.com/roboflow/rf-detr) |
| D-FINE | 코드 Apache-2.0. Objects365로 학습 · 사전학습한 가중치(`*_obj365`, `*_obj2coco`)는 "상업 허용으로 보면 안 됨" | 확인 [GitHub](https://github.com/Peterande/D-FINE) |
| RT-DETR, YOLOX, SAM 2, MediaPipe, mmpose, ViTPose, MotionBERT(코드), OpenCV | Apache-2.0 | 확인 GitHub API 라이선스 칸 |
| onnxruntime | MIT | 확인 GitHub API |
| 사전학습 가중치 전반 | 코드가 Apache여도 학습 데이터 조건이 따로 붙을 수 있음. RTMW · ViTPose 가중치의 학습 데이터 조건은 이번에 보지 않음 | 미확인: 각 모델 카드 확인 |
| SAM 3D Body · SAM 3 | SAM License(2025-11-19). 비상업 조항 없음. 재배포할 때 약관 사본 제공, 연구 발표에 사용 표기, 역공학 금지, 무역 통제 · ITAR · 군사 · 핵 · 첩보 · 무기 용도 금지. SAM 3D Body 체크포인트는 Hugging Face 접근 신청 필요 | 확인 [sam-3d-body LICENSE](https://github.com/facebookresearch/sam-3d-body), sam3 LICENSE 비교 |
| MHR (Momentum Human Rig) | Apache-2.0 | 확인 [GitHub](https://github.com/facebookresearch/MHR) |
| GVHMR | PRL v1.0. 스포츠 훈련 등 건강 목적 상업 프로젝트는 등록하면 무료. 범용 모션캡처 서비스는 불허. SMPL · SMPL-X 라이선스는 따로 받아야 함 | 확인 GitHub LICENSE |
| MotionBERT 가중치 | 이 저장소가 "Human3.6M 학습 = 비상업 연구용"으로 분류 | 확인 `LICENSE-DATA.md:20`. Human3.6M 약관 원문은 미확인 |
| Sapiens | CC BY-NC 4.0 | 확인 GitHub LICENSE |
| CoTracker3 | "대부분 CC-BY-NC", 일부만 MIT · Apache | 확인 README 「License」 |
| TrackNetV3 | MIT(코드와 사전학습 체크포인트 모두). 배드민턴 셔틀콕 데이터로 학습, 시험 정확도 97.51% | 확인 [GitHub](https://github.com/qaz812345/TrackNetV3) |
| TrackNetV4 · V5 | V4는 논문 · 프로젝트 페이지만 찾음, 코드 저장소 · 라이선스는 못 찾음. V5는 검색 결과 없음 | 미확인 [arXiv 2409.14543](https://arxiv.org/abs/2409.14543) |
| BaseballCV | README: 커뮤니티판 AGPL-3.0 + 상업판. 프로 구단은 상업판 신청 필요. GitHub 표시는 "MIT, AGPL-3.0". 모델 대부분이 Ultralytics YOLO 기반 | 확인 [GitHub](https://github.com/dylandru/BaseballCV). YOLO 기반 모델도 AGPL로 본다(추론) |
| Roboflow Universe 데이터셋 | 데이터셋마다 올린 사람이 정한 라이선스 | 미확인: 쓸 데이터셋 페이지마다 확인 |
| MLB-YouTube | 저장소에 라이선스 없음(GitHub API 칸 비어 있음). 영상은 2017 포스트시즌 방송 | 확인 [GitHub](https://github.com/piergiaj/mlb-youtube). 상업 학습에 못 쓴다고 봄(추론: 방송 권리) |

### 3.3 구종 · 구속 연구 수치

| 연구 | 입력 | 결과 | 근거 |
|---|---|---|---|
| MLB-YouTube (2018) | 방송 60 fps, 6종(직구 · 싱커 · 커브 · 체인지업 · 슬라이더 · 너클커브) | 구종 최고 36.4%(무작위 17.0%), 구속 회귀 RMSE 3.6 mph | 확인 [논문 PDF](https://arxiv.org/pdf/1804.03247) 표 6 · 7 |
| 골격 기반 후속 연구 | 2D OpenPose 골격, 6종 | 61~68% | 확인 [arXiv 2603.04874](https://arxiv.org/abs/2603.04874) 관련 연구 절. 68.2% 단일 수치(SPIE 2025)는 검색 요약만 봄(미확인) |
| Bright, Lu, Zelek (2026) | 방송 단안 3D 자세(DreamPose3D), 8종, 투구 119,561개, 공 정보 없음 | 80.4% | 확인 arXiv 2603.04874 |
| PitcherNet (CVPRW 2024) | 방송 영상 → 3D 자세 → 구속 · 릴리스 · 익스텐션 | 구속이 정답의 1% 안 43.4%, 5% 안 94.9%(MLBPitchDB 기준). 레이더 대비 mph 오차는 없음 | 확인 [arXiv 2405.07407](https://arxiv.org/abs/2405.07407) 본문. 소속은 워털루대, 볼티모어 오리올스는 사사(Mitacs)에만 나옴 |

---

## 4. 물리 한계 (계산)

결론: 60 fps 폰 영상으로 구속 · 배트 속도 · 어택 앵글을 재면 프레임 하나의 오차만으로 쓸 수 없는 수준이 됩니다. 240 fps에서도 보정 없이는 레이더와 맞추기 어렵습니다. 아래 표는 모두 **추론(계산)** 이고, 출발 수치만 확인한 값입니다.

| 항목 | 60 fps | 120 fps | 240 fps | 계산 |
|---|---|---|---|---|
| 한 프레임 길이 | 16.7 ms | 8.3 ms | 4.2 ms | 1 / fps |
| 90 mph 공의 프레임당 이동 | 67 cm | 34 cm | 17 cm | 40.2 m/s × 프레임 길이 |
| 18 m 비행(약 0.45 s)에서 ±1 프레임 시간 오차 → 구속 오차 | ±3.7% (90 mph에서 ±3.4 mph) | ±1.9% (±1.7) | ±0.9% (±0.8) | 프레임 길이 ÷ 447 ms. 프레임 안 위치 맞춤(서브프레임) 없음 가정 |
| 70 mph 배트 sweet spot의 프레임당 이동 | 52 cm | 26 cm | 13 cm | 31.3 m/s × 프레임 길이 |
| 배트 가속 구간(OBP 중앙값 103 ms, 확인 `pipeline/obp_contact/README.md:53`)의 프레임 수 | 6 | 12 | 25 | 103 ms ÷ 프레임 길이 |
| 임팩트 근처 어택 앵글의 프레임당 변화 | 약 21° | 약 10.5° | 약 5.3° | 360 Hz에서 프레임당 약 3.5°(확인 `README.md` 「배트 지표」)를 시간 비례로 늘림 |
| 회전 간격 중앙값(타격 팔−몸통 13.9 ms ~ 투구 몸통−골반 41.7 ms, 확인 `public/data/chain-ref.json`에서 계산) 대비 | 1~2.5 프레임 | 2~5 프레임 | 3~10 프레임 | 간격 ÷ 프레임 길이 |

**공 크기와 흐림**
- 공 지름은 약 7.3 cm입니다. 릴리스부터 홈까지 담으려고 측면 화면 폭을 20 m로 잡으면, 1080p(가로 1,920 px)에서 1 m = 96 px이라 공은 약 7 px입니다(추론: 계산).
- 셔터가 1/240초면 노출 동안 공이 16.8 cm(약 16 px) 움직여, 공보다 두 배 긴 줄무늬가 됩니다. 1/1,000초면 4 cm(약 4 px)입니다(추론: 계산). 폰 카메라가 실제로 고르는 셔터 속도는 미확인입니다(기기별로 메타데이터 확인).
- Driveline도 흐림이 검출 신뢰도를 낮춘다고 썼습니다(확인, 6.2절).

**측면 카메라 한 대의 편향**
- MLB 측면 영상 331개에서, 공이 투수–타자 수직면 위에 있다고 가정하고 구속을 잰 결과 평균 절대 오차 2.53 mph였습니다. 한쪽 카메라는 평균 2.27 mph 낮게(표준편차 1.61), 반대쪽 카메라는 평균 2.5 mph 높게 나왔습니다. 저자는 평면 가정 때문이라고 봅니다(확인: [Wiedemann 2020](https://arxiv.org/pdf/2003.03856) 4.5.2절).
- 공은 날아가며 느려지므로, 구간 평균 속도는 릴리스 속도보다 낮습니다. 레이더 값과 비교하기 전에 이 차이를 보정해야 합니다(추론. 감속 폭은 미확인: 공기 저항 모델이나 레이더 동시 측정으로 확인).

**배트**
- 방송 영상에서 범용 검출기는 스윙 프레임의 22.3%에서만 배트를 찾았고, 움직임 검출을 더해도 66.8%였습니다. 주로 스윙 초반에 찾았습니다(확인 Wiedemann 2020 4.5.3절).
- 폰 영상 배트 속도를 실측과 비교한 공개 검증은 이번 조사에서 찾지 못했습니다. Driveline의 연구실 실험도 키포인트 픽셀 오차만 공개했습니다(확인, 6.2절). 상용 앱의 폰 배트 속도 검증 자료는 미확인입니다.
- 이 저장소의 발견: 임팩트 근처에서 어택 앵글이 360 Hz 기준 프레임당 약 3.5° 바뀌므로, 영상으로 어택 앵글을 잴 때는 임팩트 프레임 오차가 그대로 각도 오차가 됩니다(확인 `README.md` 「배트 지표」).

---

## 5. 상용 제품 기준점

결론: 업체 주장 수치는 목표선으로만 씁니다. 동료 심사를 거친 것은 pitchAI 하나였고, 나머지는 검증 방법이 공개되지 않았습니다.

| 제품 | 장비 | 주장 · 내용 | 검증 수준 | 근거 |
|---|---|---|---|---|
| PitchLab | 아이폰 1대 | 구속 평균 절대 오차 1.2 mph, 무브먼트 1.5 in(베타 테스터 자료) | 업체 자체 | 미확인: [Devpost](https://devpost.com/software/pitchlab)가 403이라 검색 요약만 봄 |
| Athla "Baseball: Video Speed Radar" | 기기 1대, 투구 선 기준 약 20 ft 앞 · 20 ft 옆, 실외 | Stalker II Pro 대비 ±0.3 mph | 검증 방법 미기재 | 확인 [App Store](https://apps.apple.com/us/app/id1092992847) |
| Baseball Radar Gun + (LW Brands) | 기기 1대, 240 fps 권장, 사용자가 릴리스 · 통과 프레임을 고름 | ±0.5 mph | 리뷰에 "프레임을 잘못 고르면 과대" | 확인 [App Store](https://apps.apple.com/app/id1248662974) |
| Uplift Capture | 아이폰 · 아이패드 2대 | MLB 드래프트 컴바인 등에서 사용. "MLB 팀 3분의 1 이상이 써 봄"(CEO 발언) | 정확도 수치 없음 | 확인 [TechCrunch 2023-06-29](https://techcrunch.com/2023/06/29/major-league-baseball-embraces-3d-motion-tracking-to-scout-players) |
| Mustard: Pitching | 정면 + 열린 측면 2개 시점 | 3D 동작 분석, 2025-05-27 Pocket Radar 연동 | 정확도 수치 없음 | 확인 [App Store](https://apps.apple.com/app/id1526812408) |
| pitchAI | 카메라 1대 | 투수 10명, 마커 대비 시계열 각도 r² 0.69~0.98, RMSE 4.37~20.78°, 팔 속도 RMSE 3.62 m/s, 보폭 RMSE 키의 5.75% | 동료 심사 논문(Sports Biomech 2025). 저자에 Boddy KJ 포함, 이해상충 진술은 원문 미열람(미확인) | 확인 [Dobos 2025](https://www.pubmed.gov/36409062/) 초록(Europe PMC로 읽음) |
| Theia Bat Tracking | "표준 고속 영상"(카메라 수 · Hz 미기재), Theia3D 추가 모듈 | 마커 대비 배트 평면 각 중앙 차이 3° 이내(약 300명, 2,000스윙 이상). Driveline · PLNU가 시험 | 업체 발표 | 확인 [PR Newswire 2025-12-11](https://www.prnewswire.com/news-releases/theia-launches-worlds-first-ai-powered-markerless-bat-and-body-tracking-built-on-deep-learning-models-delivering-3d-baseball-swing-analysis-in-real-world-baseball-environments-302638217.html) |
| Driveline 연구실 배트 CV | 고속 카메라 1대 | 키포인트 평균 2.4~2.6 px | 내부 연구 | 6.2절 |

---

## 6. 오픈소스 · 공개 사례 분석

### 6.1 `chonyy/ML-auto-baseball-pitching-overlay`

결론: 아이디어(여러 투구를 한 화면에 겹쳐 궤적 비교)는 그대로 가져오고, 코드와 가중치는 쓰지 않습니다. 라이선스 파일이 없고 가중치의 학습 데이터 출처도 없기 때문입니다.

**동작** (확인: [GitHub](https://github.com/chonyy/ML-auto-baseball-pitching-overlay) 소스 직접 읽음)

| 단계 | 구현 | 위치 |
|---|---|---|
| 입력 · 출력 | 투구 클립 폴더 → 겹친 영상 1개. XVID, 원래 fps의 절반(느린 재생) | `pitching_overlay.py`, `src/generate_overlay.py:9-12` |
| 검출 | YOLOv4-tiny 416, TensorFlow SavedModel. NMS iou 0.45 · score 0.5 뒤 신뢰도 0.95 초과만 사용 | `pitching_overlay.py:33-40`, `src/get_pitch_frames.py:162-168` |
| 추적 | SORT, `max_age=8`, `min_hits=3`, `iou_threshold=0.1` | `src/get_pitch_frames.py:59-63` |
| 빈 프레임 채우기 | 화면 좌표에서 y = x의 2차식(`np.polyfit(…, 2)`), x는 앞뒤 검출 사이 등간격 | `src/utils.py:35-72` |
| 시간 맞추기 | SORT가 처음 확정한 공 프레임의 20프레임 전부터, 마지막 추적 뒤 10프레임까지 | `src/get_pitch_frames.py:98-129` |
| 화면 맞추기 | 영상마다 한 번 `image_registration.cross_correlation_shifts`(FFT 상호상관)로 이동량 계산 → 평행이동만 `warpAffine` | `src/generate_overlay.py:73-89` |
| 겹치기 | 가장 긴 클립이 배경. 누적 평균(alpha = 1 / (k+2)), 기준 클립 가중 0.55, 궤적은 두께 22 px 선 | `src/generate_overlay.py:14-64`, `src/utils.py:17` |
| 구속 | 계산하지 않음 | — |

- 라이선스: README에 MIT 배지만 있고 LICENSE 파일은 없습니다(확인: GitHub API 라이선스 칸 `null`, 파일 목록에 없음). 라이선스 파일이 없으면 재사용 권리가 불분명하다고 봅니다(추론).
- 가중치(`model/yolov4-tiny-baseball-416/`)는 저장소에 있지만 학습 데이터와 라이선스 설명이 없습니다(확인). 앱에 싣지 않습니다.
- 마지막 커밋 2024-06-05(확인: GitHub API). 논문은 ACM ICMR 2021(확인: README 링크).
- 한계(추론): 평행이동만 맞추므로 줌 · 회전 · 손떨림은 못 맞춥니다. 시간 기준이 "공이 처음 잡힌 프레임"이라 릴리스와 몇 프레임 어긋날 수 있습니다. 2차식은 원근을 무시한 화면 근사라 겹쳐 보기에는 충분하지만 측정에는 못 씁니다.

**이 앱에서 쓰는 법**
- **지금(모션캡처 데이터)**: 한 선수의 시행을 릴리스 · 임팩트 0 ms로 맞춰 손 경로와 배트 sweet spot 경로를 한 3D 화면에 겹칩니다. 릴리스 순간 손 위치가 몇 cm 흩어지는지로 "반복성"을 보여 줍니다. 시행 파일이 이미 기준 이벤트 0 ms로 정렬되어 있고(확인 `pipeline/build.py` 머리 주석), 3D 화면에 sweet spot 궤도 관이 있으므로(확인 `README.md:96`) 새 모델 없이 됩니다(추론). OBP는 투수당 평균 약 4개, 타자당 4~9개 시행입니다(확인: 411/100, `pipeline/obp_contact/README.md`).
- **나중(폰 단계)**: 브라우저에서 다시 만듭니다. 검출 RF-DETR N/S(Apache, ONNX → onnxruntime-web), SORT 방식 추적기(직접 구현), 2차식 보간, OpenCV.js 위상 상관으로 화면 맞추기(OpenCV Apache-2.0 확인. OpenCV.js 기본 빌드에 `phaseCorrelate`가 들어 있는지는 미확인). 투구 터널 · 릴리스 일관성 화면을 만듭니다. 검출기는 동의받고 직접 찍은 영상으로 학습하고, 데이터별 라이선스를 `LICENSE-DATA.md` 「공·배트 검출기 학습 데이터」 칸에 기록합니다(확인: 칸이 이미 있음, `LICENSE-DATA.md:22`).

### 6.2 Driveline "Bat Tracking, Computer Vision, and the Next Frontier" (2025-02-07)

결론: 측면 카메라 한 대로 배트를 잰 가장 자세한 공개 기록입니다. 축척 · 보정 · 좌타 처리 방법은 배울 만하지만, 배트 속도 · 각도의 실측 대비 오차는 공개하지 않았습니다. 코드 · 데이터도 공개 언급이 없습니다.

출처: [Driveline 블로그](https://drivelinebaseball.com/blogs/blog/bat-tracking-computer-vision-and-the-next-frontier), Clayton Thompson · Adam Bloebaum(Driveline R&D). 아래는 이번에 본문을 직접 읽고 확인한 내용입니다.

| 항목 | 내용 | 근거 |
|---|---|---|
| 카메라 | 2014년형 Edgertronic SC1 한 대를 측면에 두고, 모션캡처 연구실과 연동해 스윙마다 자동 촬영 | 확인 |
| 프레임률 | 촬영 fps는 본문에 없음. 결론에 "our 120 FPS model" 문구가 있음 | 확인 |
| 모델 | 배트 끝(cap)과 손잡이(knob)를 찾는 전용 자세 추정 모델. YOLOv8은 "예전에 다른 작업에 써 본 경험"으로만 언급되고, 이 모델이 YOLOv8인지는 본문에서 확인 못 함 | 확인(YOLOv8 사용 여부는 미확인) |
| 공 검출 | 약 1만 장을 반자동으로 라벨(기존 모델 예측을 사람이 고침) | 확인 |
| sweet spot · 접촉 | sweet spot = cap에서 knob 쪽 1/3 지점. 공 위치 변화와 공–sweet spot 거리로 접촉을 찾고 직전 프레임을 씀 | 확인 |
| 3D | 3D 복원 없음. 단안 깊이 추정은 계산이 무겁고 들쭉날쭉해 접음. 위치 정규화는 "결정적 실수"였다고 씀 | 확인 |
| 축척 | 스윙 전체에서 **보이는 배트 길이의 최댓값**. 배트 수직 각이 겉보기 길이를 바꿔, 비슷한 거리의 우타자끼리 약 20 px 차이 | 확인 |
| 좌타 | 알고리즘이 오른쪽 → 왼쪽 공 이동을 가정해서, 좌타 영상은 좌우를 뒤집어 우타처럼 처리 | 확인 |
| 보정 | LOESS로 원값을 모션캡처 값에 맞춤(예: 70 mph → 73.09 mph, 8° → 8.99°) | 확인 |
| 지표 | 최고 배트 속도, 어택 앵글, 스윙 전체 속도 곡선 | 확인 |
| 검증 | 수동 라벨 약 3,200장 대비 평균 오차 knob 2.63 px, cap 2.44 px(최대 14.7 · 15.7 px). 배트 속도 · 각도의 모션캡처 대비 오차(mph · °)는 없음. Hawk-Eye · Blast 비교 없음 | 확인 |
| 한계 | 흐림이 검출 신뢰도를 낮춤. 일반 Butterworth 평활이 최고 가속 신호를 지움. 추가 수집 전에는 50~75 mph 밖에서 약함 | 확인 |
| 흐림 대처 | cap · knob 중 하나만 신뢰도가 낮아도 프레임을 버리지 않게 바꿔 문제 프레임의 데이터 손실을 약 50% 줄임 | 확인 |
| 특허 · 공개 | 2024년 미국 특허 출원(US 63/634,678). 코드 · 데이터 공개 언급 없음 | 확인 |
| 다음 단계 | 속도 곡선을 모션캡처로 검증, 시각화 도구, 코치용 지표 | 확인 |

---

## 7. 이 앱의 적용 단계

결론: 코칭 작업이 끝난 뒤 시작합니다(지금은 보류). 브라우저에서 돌고, Apache · MIT · BSD 부품만 쓰고, 단계마다 정답 자료로 게이트를 통과해야 화면에 냅니다. 통과 전에는 숫자를 보여 주지 않습니다.

| 단계 | 화면에 나오는 것 | 정답 자료 | 게이트(제안, 숫자는 사전 등록 때 고정) | 라이선스 |
|---|---|---|---|---|
| 1. 240 fps 측면 구속 | 구속(추정) | 레이더 동시 측정 | 레이더 대비 평균 절대 오차 · 편향의 95% CI가 정한 값 이내 | RF-DETR N/S, 자체 학습 데이터 |
| 2. 배트 경로 | 손 · 배트 경로, 나중에 배트 속도 | OBP 배트 마커(내부), Blast 동시 측정 | 떼어 둔 선수에서 mph · ° 오차 보고, 문턱 통과 | 같음 |
| 3. 여러 투구 겹쳐 보기 | 궤적 겹침, 릴리스 흩어짐 | 화면 맞추기 잔차 | 정렬 잔차가 공 지름보다 작을 때만 겹침 | OpenCV.js, 직접 구현 |
| 4. 서버 선택형 3D 몸 | 3D 자세 · 회전 타이밍 | 렌더링한 프로 시행 영상 | 지금 MotionBERT보다 오차가 작을 때만 채택 | SAM License + MHR |

### 7.1 단계 1: 240 fps 측면 영상 구속

- 흐름: 공 검출 → 추적 → 릴리스 뒤 구간 궤적 → 물리 보정 → 속도.
- 축척 보정: 공 지름 7.3 cm만 쓰면 공이 7 px이라 1 px 오차가 14%가 됩니다(추론: 1/7). 그래서 투수판–홈 거리 같은 큰 기준 길이를 함께 씁니다(추론. 규정 거리 18.44 m는 미확인: 규칙서 확인).
- 시간 보정: 공을 알려진 높이에서 떨어뜨려 찍고, 2차식을 맞춰 g가 9.8 m/s²로 나오는지 봅니다. 실제 프레임 간격(가변 프레임률)과 축척을 한 번에 검사합니다(추론). 앱은 이미 실제 Hz(`real_hz`)와 파일 fps(`file_fps`)를 따로 저장합니다(확인 `0002_video_sessions.sql:16-17`).
- 편향 줄이기: 카메라를 투구 선에 수직으로 두고 거리를 잽니다. 평면 가정만으로 ±2.5 mph 편향이 난 사례가 있습니다(확인, 4절).
- 게이트: 레이더(Pocket Radar 등)와 동시에 잰 투구로 평균 절대 오차와 편향의 신뢰구간을 냅니다. 비교 기준선은 업체 주장 0.3~1.2 mph(5절)입니다. 통과 못 하면 "추정" 표시로도 내지 않습니다.

### 7.2 단계 2: 배트 경로

- 흐름: MediaPipe 손목 키포인트(이미 있음) + 배트 끝 · 손잡이 검출(RF-DETR Keypoint 또는 분할, Apache, 자체 학습).
- Driveline 사례에서 가져올 다섯 가지:
  1. **축척은 알려진 물체 길이로.** 고정 상자로 위치를 정규화하지 않습니다. 스윙 중 겉보기 배트 길이의 최댓값을 축척으로 쓰고(확인, 6.2절), 사용자가 입력한 배트 길이로 m 단위를 정합니다(추론).
  2. **보정 곡선은 정답으로 학습하고, 떼어 둔 선수로 오차를 보고합니다.** 모션캡처나 센서 값으로 LOESS 같은 보정을 학습하고(확인 Driveline 방식), 학습에 쓰지 않은 선수에서 mph · ° 오차를 냅니다. Driveline이 공개하지 않은 바로 그 숫자를 우리 게이트로 둡니다(추론).
  3. **120~240 fps를 권장합니다**(추론: 배트 가속 구간 103 ms가 60 fps에서는 6프레임뿐이고, 어택 앵글이 프레임당 약 21° 바뀜. 4절).
  4. **좌타는 좌우를 뒤집어 우타로 처리합니다**(확인 Driveline 방식). 앱의 `handedness` 칸으로 뒤집습니다.
  5. **OBP 타격 C3D의 배트 강체 마커로 정답을 만듭니다.** 마커 10개 중 MARKER1~3이 배트 양 끝을 정의합니다(확인 [OBP 타격 README](https://github.com/drivelineresearch/openbiomechanics/blob/main/baseball_hitting/README.md) 「Bat Rigid Body」). 이것으로 cap · knob 3D 궤적을 만들고 가상 측면 카메라로 투영하면, 축척 · 보정 · 속도 계산 단계를 검증할 수 있습니다(추론. 이 저장소 「검증 1: 가상 폰 화면」과 같은 방식, 확인 `README.md:81`). 검출 자체는 실제 영상이 있어야 검증됩니다. OBP 라이선스상 내부 연구에만 씁니다(확인 `LICENSE-DATA.md`).
- 평활은 약하게 합니다. 일반 Butterworth가 최고 가속 신호를 지웠다는 보고가 있습니다(확인 Driveline).
- 어택 앵글은 임팩트 프레임이 정확해야 하므로 게이트 통과 전에는 내지 않습니다(확인 `README.md` 「배트 지표」). 그 전까지는 손 경로만 보여 줍니다. 손 궤적 기울기는 어택 앵글 대용품 후보지만 아직 검증하지 않았습니다(확인 `pipeline/statcast/REPORT.md:82`).
- 배트 속도는 Blast 센서와 동시에 찍어 검증합니다. 같은 스윙에서도 Blast와 마커 값이 평균 5.6 km/h 다르므로(확인, `docs/DATA_SOURCES.md` 3.1절) 정답 기준을 먼저 정합니다.

### 7.3 단계 3: 여러 투구 겹쳐 보기

- 모션캡처 버전은 지금 데이터로 됩니다(6.1절). 폰 버전은 단계 1의 검출 · 추적을 재사용합니다.
- 게이트: 화면 맞추기 뒤 남은 이동량(배경 기준)이 공 지름(약 7 px)보다 작을 때만 겹칩니다. 크면 "카메라가 움직였습니다"로 안내합니다(추론).

### 7.4 단계 4: 서버 선택형 3D 몸 (SAM 3D Body + MHR)

- 서버에서 돌립니다. 모델이 631M · 840M 파라미터라 브라우저에는 무겁습니다(확인: 파라미터 수, 추론: 브라우저 불가).
- 앱 원칙과 부딪힙니다. 이미지가 입력이라 원본 프레임이 기기를 떠납니다(확인 sam-3d-body README "single image"). 사용자가 직접 켠 경우에만 보내고, 처리 뒤 바로 지우고, 결과(관절 궤적)만 돌려줍니다(추론). 이때 REVIEW.md R-02(영상 원본은 서버로 보내지 않음)를 먼저 고쳐야 합니다(확인 `REVIEW.md` R-02).
- 라이선스: SAM License는 비상업 조항이 없지만, 재배포 때 약관 사본을 붙이고 무역 통제를 지켜야 합니다. MHR은 Apache-2.0입니다(확인, 3.2절).
- 게이트: 렌더링한 프로 시행 영상(이 저장소 「검증 2」 방식, 확인 `README.md:82`)에서 몸통 45° 회전 시각 오차와 분리각 오차가 지금 MotionBERT보다 작아야 채택합니다. MotionBERT 가중치는 비상업이라 유료판 전에 어차피 빠질 대상입니다(확인 `LICENSE-DATA.md:20`).

---

## 8. 출처

**구장 · 방송**
- SI, How it works: MLB pitch tracking (2023-11-15): https://www.si.com/mlb/2023/11/15/how-it-works-mlb-pitch-tracking-baseball-statcast
- MLB, What you need to know about Statcast bat tracking (2024-05-13): https://www.mlb.com/news/what-you-need-to-know-about-statcast-bat-tracking
- Built In, A Deeper Look at MLB's New Statcast (2020-10-05): https://builtin.com/articles/mlb-statcast-tech-update-hawk-eye-integration
- MLB 2020 Statcast update(406, 못 읽음): https://www.mlb.com/news/2020-statcast-update-includes-pose-tracking-capabilities
- Aguinaldo et al. 2026, J Sports Sci: https://pubmed.ncbi.nlm.nih.gov/41294254/ , https://scholars.uky.edu/en/publications/assessing-the-accuracy-of-in-stadium-and-portable-multi-camera-ma/

**연구**
- Piergiovanni & Ryoo 2018, MLB-YouTube: https://arxiv.org/abs/1804.03247 , 데이터 https://github.com/piergiaj/mlb-youtube
- Wiedemann et al. 2020, A Tracking System For Baseball Game Reconstruction: https://arxiv.org/abs/2003.03856
- Bright et al. 2024, PitcherNet: https://arxiv.org/abs/2405.07407
- Bright, Lu, Zelek 2026, Pitch Type Anticipation from Broadcast 3D Kinematics: https://arxiv.org/abs/2603.04874
- Dobos et al. 2025, Validation of pitchAI: https://www.pubmed.gov/36409062/
- TrackNetV4(코드 못 찾음): https://arxiv.org/abs/2409.14543

**모델 · 라이브러리**
- Ultralytics: https://github.com/ultralytics/ultralytics , https://www.ultralytics.com/blog/ultralytics-yolo26-the-new-standard-for-edge-first-vision-ai
- RF-DETR: https://github.com/roboflow/rf-detr
- D-FINE: https://github.com/Peterande/D-FINE
- RT-DETR: https://github.com/lyuwenyu/RT-DETR , YOLOX: https://github.com/Megvii-BaseDetection/YOLOX
- MediaPipe: https://github.com/google-ai-edge/mediapipe , mmpose: https://github.com/open-mmlab/mmpose , ViTPose: https://github.com/ViTAE-Transformer/ViTPose
- Sapiens: https://github.com/facebookresearch/sapiens
- SAM 2: https://github.com/facebookresearch/sam2 , SAM 3: https://github.com/facebookresearch/sam3
- SAM 3D Body: https://github.com/facebookresearch/sam-3d-body , MHR: https://github.com/facebookresearch/MHR
- MotionBERT: https://github.com/Walter0807/MotionBERT , GVHMR: https://github.com/zju3dv/GVHMR
- CoTracker: https://github.com/facebookresearch/co-tracker
- TrackNetV3: https://github.com/qaz812345/TrackNetV3
- BaseballCV: https://github.com/dylandru/BaseballCV
- roboflow/trackers: https://github.com/roboflow/trackers
- onnxruntime-web: https://onnxruntime.ai/docs/get-started/with-javascript/web.html
- OpenCV: https://github.com/opencv/opencv

**사례 · 상용 제품**
- chonyy/ML-auto-baseball-pitching-overlay: https://github.com/chonyy/ML-auto-baseball-pitching-overlay
- Driveline, Bat Tracking, Computer Vision, and the Next Frontier (2025-02-07): https://drivelinebaseball.com/blogs/blog/bat-tracking-computer-vision-and-the-next-frontier
- PitchLab(403, 못 읽음): https://devpost.com/software/pitchlab
- Athla: https://apps.apple.com/us/app/id1092992847
- Baseball Radar Gun +: https://apps.apple.com/app/id1248662974
- Uplift Labs(TechCrunch): https://techcrunch.com/2023/06/29/major-league-baseball-embraces-3d-motion-tracking-to-scout-players
- Mustard: https://apps.apple.com/app/id1526812408
- Theia Bat Tracking: https://www.prnewswire.com/news-releases/theia-launches-worlds-first-ai-powered-markerless-bat-and-body-tracking-built-on-deep-learning-models-delivering-3d-baseball-swing-analysis-in-real-world-baseball-environments-302638217.html
- OpenBiomechanics(배트 강체 마커): https://github.com/drivelineresearch/openbiomechanics/blob/main/baseball_hitting/README.md

**저장소 안 근거**: `README.md`(「영상 진단」 「배트 지표」), `LICENSE-DATA.md`, `REVIEW.md`, `pipeline/build.py`, `pipeline/obp_contact/README.md`, `pipeline/statcast/REPORT.md`, `public/data/chain-ref.json`, `supabase/migrations/0002_video_sessions.sql`
