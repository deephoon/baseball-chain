# Data license notice

This project uses data from the [OpenBiomechanics Project](https://github.com/drivelineresearch/openbiomechanics)
by Driveline Baseball, licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

- Processed files derived from that data (for example `trials/*.bin`, `trials/*.json`) are shared under the same license.
- Changes: time alignment to a reference event, windowing, force resampling to 360 Hz and normalization by body weight.
- The data license forbids commercial use and any use by employees, contractors or significant shareholders of
  professional sports organizations or financial analysis firms without a separate license.

Application source code in this repository is separate from the data and is not covered by this notice.

## 상업화 전 교체 목록

앱 소스는 상업적 이용 가능성을 열어 두지만, 아래 자산은 비상업 조건이라 유료 서비스 전에 교체하거나 빼야 함.

| 자산 | 위치 | 조건 |
| --- | --- | --- |
| OBP 파생 데이터(시행 파일, 샘플, 선수 기준표, 배트 기준표, 골반 · 머리 기준표) | `public/samples/`, `public/data/chain-ref.json`, `public/data/bat-ref.json`, `public/data/axis-ref.json`, Storage `trials` | CC BY-NC-SA 4.0, 프로 구단·금융 분석사 관계자 사용 금지 |
| MotionBERT 가중치(Human3.6M 학습) | `public/models/motionbert-full-q8.onnx` | 비상업 연구용 |
| Statcast 파생 결과 | `pipeline/statcast/results/` | MLB 약관상 개인·비상업. 원자료·모델은 앱에 싣지 않음. 앱은 약점 규칙의 식과 이 검증으로 정한 κ = 20·표시 문턱(50/100스윙)만 씀 |
| 공·배트 검출기 학습 데이터 | (아직 없음) | 도입 시 데이터별 라이선스 기록 |

## 3D 사람 모델 (`public/models/human.glb`, `public/models/player.glb`)

- 기본 몸 형태와 뼈대(`human.glb`): MakeHuman 기본 모델 hm08과 MPFB2 game_engine 뼈대·가중치. CC0 1.0.
- 받은 경로: NAVER `anny` 패키지(PyPI, Apache-2.0)에 포함된 MPFB2 데이터(CC0).
- 선수 의류·모자·헤어·클리트·소품·절차적 텍스처(`player.glb`): 외부 에셋 없이 `pipeline/model/dress_human.py`가 `human.glb`를 기반으로 Blender에서 절차적으로 생성함.
