# Data license notice

This project uses data from the [OpenBiomechanics Project](https://github.com/drivelineresearch/openbiomechanics)
by Driveline Baseball, licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

- Processed files derived from that data (for example `trials/*.bin`, `trials/*.json`) are shared under the same license.
- Changes: time alignment to a reference event, windowing, force resampling to 360 Hz and normalization by body weight.
- The data license forbids commercial use and any use by employees, contractors or significant shareholders of
  professional sports organizations or financial analysis firms without a separate license.

Application source code in this repository is separate from the data and is not covered by this notice.

## 3D 사람 모델 (`public/models/human.glb`, `public/models/player.glb`)

- 기본 몸 형태와 뼈대(`human.glb`): MakeHuman 기본 모델 hm08과 MPFB2 game_engine 뼈대·가중치. CC0 1.0.
- 받은 경로: NAVER `anny` 패키지(PyPI, Apache-2.0)에 포함된 MPFB2 데이터(CC0).
- 선수 의류·모자·헤어·클리트·소품·절차적 텍스처(`player.glb`): 외부 에셋 없이 `pipeline/model/dress_human.py`가 `human.glb`를 기반으로 Blender에서 절차적으로 생성함.
