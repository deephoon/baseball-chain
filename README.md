# Baseball Chain

투구·타격 동작에서 **힘을 어디서 만들고, 어디로 넘기고, 어디서 잃는지** 3D로 보여 주는 퍼포먼스 분석 도구입니다.

- 기획서: [Baseball Chain 주말 MVP 개발 기획서](https://claude.ai/artifact/K53ZpR5DZ9wwPf9TBikCeu)
- 배포: Vercel (웹) + Supabase (Storage, Postgres, Auth)
- 데이터: OpenBiomechanics Project, CC BY-NC-SA 4.0 ([LICENSE-DATA.md](LICENSE-DATA.md))

## 구조

```text
app/                   Next.js App Router 화면
lib/supabase/          Supabase 클라이언트
public/models/         기본 몸(human.glb) 및 선수 모델(player.glb)
pipeline/              로컬 전처리 (배포하지 않음)
  download.sh          공개 데이터 내려받기
  build.py             시행별 재생 파일(.bin/.json) 생성 (투구·타격)
  validate.py          결과를 원본 CSV와 대조
supabase/migrations/   DB 스키마, RLS, Storage 버킷
data/                  원본·중간 데이터 (git 제외)
```

배포 환경에는 Python 서버가 없습니다. 전처리 결과를 Supabase Storage에 올리고, 브라우저가 직접 읽습니다.

## 로컬 실행

1. 의존성을 설치합니다.
   ```bash
   pnpm install
   ```
2. `.env.example`을 `.env.local`로 복사하고 Supabase URL과 anon key를 넣습니다.
3. 개발 서버를 실행합니다.
   ```bash
   pnpm dev
   ```

## 데이터 준비

1. 데이터를 내려받습니다 (타격 약 100MB, 투구 약 200MB 압축).
   ```bash
   pipeline/download.sh hitting
   ```
2. Python 환경을 만듭니다.
   ```bash
   python3 -m venv pipeline/.venv
   source pipeline/.venv/bin/activate
   pip install -r pipeline/requirements.txt
   ```
3. 재생 파일을 만듭니다. 처음에는 `--limit 20`으로 확인합니다.
   ```bash
   python -I pipeline/build.py --motion hitting --limit 20
   ```
4. 결과를 원본과 대조합니다.
   ```bash
   python -I pipeline/validate.py --motion hitting
   ```
5. 결과는 `pipeline/out/{motion}/`에 생깁니다. 전체 결과는 투구 411개 약 110MB, 타격 677개 약 111MB입니다.

### 재생 파일에 들어 있는 값

| 열 | 내용 | 근거 라벨 |
| --- | --- | --- |
| `t_ms` | 기준 이벤트(투구=릴리스, 타격=임팩트) 기준 시간 | - |
| 관절 좌표 `*_x/_y/_z` | 관절 중심 위치 (m) | 실측 |
| `ke_*` | 분절 병진 운동에너지 (J). de Leva 질량비, 관절 중점 근사 | 추정 |
| `*_force_*_bw` | 지면반력 ÷ 체중 (BW) | 실측 |
| `*_energy_transfer_*`, `*_generated`, `*_seg_pwr` | 관절 에너지 흐름 (투구만, W로 추정. 원본 문서에 단위 없음) | 계산 |

앞발 최대 수직력이 0.5 BW 미만인 시행은 앞발이 힘판 밖에 착지한 것으로 보고 힘 데이터를 넣지 않습니다(`quality_status = partial`).

## 영상 진단(/analyze, 시험판)

폰 영상 1개로 골반 → 몸통 → 팔 → 손의 회전 순서와 타이밍을 추정합니다. 영상은 브라우저 안에서만 분석합니다.

- 자세 추정: MediaPipe Pose Landmarker Full (`@mediapipe/tasks-vision`, Apache-2.0). 모델 파일은 `public/mediapipe/`에 있습니다. WASM은 `pnpm dev`/`pnpm build` 때 `scripts/copy-mediapipe.mjs`가 node_modules에서 복사합니다.
- 계산: `lib/chain.ts`. 폰 영상과 프로 모션캡처에 같은 코드를 씁니다.
- 프로 기준표: `public/data/chain-ref.json`. 다시 만들려면 `pnpm chain-ref --catalog catalog.json`을 실행합니다(약 3분, Storage에서 시행 1,088개를 읽음). `NEXT_PUBLIC_SUPABASE_ANON_KEY`가 있으면 `--catalog` 없이 DB에서 목록을 읽습니다.
- 힘의 크기는 표시하지 않습니다. 모든 결과는 "추정"입니다.

## 3D 선수 모델 다시 만들기

`public/models/human.glb`를 기본 입력으로 삼아 Blender(5.2+)에서 유니폼·클리트·헤어·글러브·야구공·배트·비틀림 보조 뼈를 절차적으로 입혀 `public/models/player.glb`를 생성합니다(외부 에셋 불필요).

```bash
/opt/homebrew/bin/blender -b --python-exit-code 1 \
  -P pipeline/model/dress_human.py -- \
  --in public/models/human.glb \
  --out public/models/player.glb
```

## Supabase 설정

1. Supabase 프로젝트를 만듭니다.
2. SQL Editor에서 `supabase/migrations/0001_init.sql`을 실행합니다. (Supabase CLI를 쓰면 `supabase db push`)
3. Auth에서 이메일 매직 링크를 켭니다.

## Vercel 배포

1. 이 저장소를 Vercel 프로젝트로 가져옵니다.
2. 환경 변수 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`를 넣습니다.
3. `SUPABASE_SERVICE_ROLE_KEY`는 Vercel에 넣지 않습니다. 로컬 업로드 스크립트에서만 씁니다.

## 근거 라벨

화면의 모든 숫자에 다음 중 하나를 붙입니다.

| 라벨 | 뜻 |
| --- | --- |
| 실측 | 장비가 직접 잰 값 (예: 지면반력) |
| 계산 | 실측값에서 수식으로 구한 값 (예: 관절 각속도, 에너지 전달) |
| 추정 | 통계나 가정으로 추론한 값 (예: 영상 기반 분절 속도) |
