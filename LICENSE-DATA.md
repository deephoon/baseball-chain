# Data license notice

This project uses data from the [OpenBiomechanics Project](https://github.com/drivelineresearch/openbiomechanics)
by Driveline Baseball, licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

- Processed files derived from that data (for example `trials/*.bin`, `trials/*.json`) are shared under the same license.
- Changes: time alignment to a reference event, windowing, force resampling to 360 Hz and normalization by body weight.
- The data license forbids commercial use and any use by employees, contractors or significant shareholders of
  professional sports organizations or financial analysis firms without a separate license.

Application source code in this repository is separate from the data and is not covered by this notice.

## 3D 사람 모델 (public/models/human.glb)

- 몸 형태와 뼈대: MakeHuman 기본 모델 hm08과 MPFB2 game_engine 뼈대·가중치. CC0 1.0.
- 받은 경로: NAVER `anny` 패키지(PyPI, Apache-2.0)에 포함된 MPFB2 데이터(CC0).
- 옷·모자·벨트 모양과 색은 `pipeline/model/build_human.py`가 만듭니다.
