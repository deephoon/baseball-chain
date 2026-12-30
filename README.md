# Baseball Chain

투구·타격 동작에서 **힘을 어디서 만들고, 어디로 넘기고, 어디서 잃는지** 3D로 보여 주는 퍼포먼스 분석 도구입니다.

- 기획서: [Baseball Chain 주말 MVP 개발 기획서](https://claude.ai/artifact/K53ZpR5DZ9wwPf9TBikCeu)
- 배포: Vercel (웹) + Supabase (Storage, Postgres, Auth)
- 데이터: OpenBiomechanics Project, CC BY-NC-SA 4.0 ([LICENSE-DATA.md](LICENSE-DATA.md))

## 구조

```text
app/                   Next.js App Router 화면
components/coach/      시행 화면 아래 코칭 패널
lib/supabase/          Supabase 클라이언트
lib/coach.ts           코칭 엔진(백분위 · 점검 순위 · 비슷한 선수 · 문구 규칙)
public/models/         기본 몸(human.glb) 및 선수 모델(player.glb)
public/data/coach/     코칭 자료(pitch.json · swing.json, pipeline/coach/export.py 결과)
pipeline/              로컬 전처리 (배포하지 않음)
  download.sh          공개 데이터 내려받기
  build.py             시행별 재생 파일(.bin/.json) 생성 (투구·타격)
  validate.py          결과를 원본 CSV와 대조
  coach/               OBP 전체 지표 분류 · 사전 등록 분석 · 코칭 자료 내보내기
supabase/migrations/   DB 스키마, RLS, Storage 버킷
docs/                  외부 데이터 연결(DATA_SOURCES.md) · 영상 비전(VISION.md) 조사, 디자인 v3 시안
data/                  원본·중간 데이터 (git 제외)
```

## 화면

| 주소 | 화면 | 하는 일 |
| --- | --- | --- |
| `/` | 홈 | 실제 측정한 투구 하나를 3D로 보여 줌. 스크롤한 만큼 동작이 진행되고 골반 · 몸통 · 팔 · 손이 최고 속도에 이른 순서와 구속을 표시. 아래에 기록 찾기 · 패턴 · 빠른 기록 링크 |
| `/guide` | 사용 안내 | 사용 방법 · 추천 순서 · 숫자 읽는 법 · 화면 안내(실제 화면 캡처 `public/guide/`) · 데이터 출처 · 데이터 연결도 · 자주 묻는 질문. 건수와 퍼널은 기준표에서 계산 |
| `/method` | 데이터 · 계산 방법 | 데이터 계층, 동작 파일 구성, 근거 라벨, 화면별 데이터, 계산 규칙, 정합성 점검 |
| `/explore` | 기록 찾기 | 리그 · 구속대 · 손 · 순서 어긋남 필터, 정렬, 비교할 2건 고르기. 필터 · 페이지 · 선택은 주소에 남음 |
| `/trial/[id]` | 3D 동작 비교 | 왼쪽 3D 선수, 오른쪽 부위별 회전 속도 그래프(누르거나 끌면 3D가 그 시점으로 이동), 재생 막대(Space · ← → · 0.25/0.5/1×), 힘 전달 · 운동 에너지 · 지면 반력 모드, 골반선 · 머리 궤적 안내선과 "골반 · 머리" 탭(아래 절), 아래 코칭 · 시점 비교 · 지표 표 · 데이터 근거는 제목을 눌러 펼침. `?vs=<id>&cmp=h2h`면 1:1 비교 |
| `/patterns` | 힘 전달 패턴 | 단계별 통과, 리그 × 구속대 히트맵(칸을 누르면 같은 조건의 기록 찾기 목록), CSV 내려받기 |
| `/analyze` | 영상 분석 | 폰 영상 1개로 회전 순서 · 타이밍 추정(아래 절) |
| `/report` | 빠른 기록 · 약점 지도 | 공 하나마다 칸과 결과 기록, 내 기록 기반 약점 · 강점 지도(아래 절) |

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

개발 서버에서는 저장소 요청에 실패한 경우 내장 샘플 또는 동일 ID의 `data/out/{pitching,hitting}/trials` 파일을 읽습니다. 로컬 전처리 기록에는 별도 배지가 표시되며 운영 빌드에서는 이 경로를 사용할 수 없습니다.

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
| 관절 각도 · 각속도, 배트 각도 | 마커 좌표에서 구한 값 | 계산 |
| `ke_*` | 분절 병진 운동에너지 (J). de Leva 질량비, 관절 중점 근사 | 추정 |
| `*_force_*_bw` | 지면반력 ÷ 체중 (BW) | 실측 |
| `*_energy_transfer_*`, `*_generated`, `*_seg_pwr` | 관절 에너지 흐름 (투구만, W로 추정. 원본 문서에 단위 없음) | 계산 |

앞발 최대 수직력이 0.5 BW 미만인 시행은 앞발이 힘판 밖에 착지한 것으로 보고 힘 데이터를 넣지 않습니다(`quality_status = partial`).

관절 각도 · 각속도의 근거 라벨을 "실측"에서 "계산"으로 바꿨습니다(`pipeline/build.py` `GROUP_EVIDENCE`). 저장소 안 샘플은 고쳤지만, 이미 Storage에 올린 재생 파일 헤더는 예전 라벨을 담고 있습니다. `build.py`를 다시 돌린 뒤 `python -I pipeline/upload.py --motion pitching`(타격도 같음)으로 다시 올려야 화면 라벨이 바뀝니다.

## 코칭(시행 화면 3D 옆 패널 · 아래)

OBP 투구 411개 · 타격 677개의 모든 POI 지표, 관절 각도 · 각속도 시계열, 힘판, 에너지 흐름, HitTrax를 써서 "어디를 점검해 볼지"를 보여 줍니다.

- 분석: `pipeline/coach/`. 결과를 보기 전에 방법과 통과 기준을 `PREREG.md`에 고정했고, 결과와 한계는 `REPORT.md`에 있습니다. 연관 선별은 선수 평균 · 선수 순열 p · 선수 단위 부트스트랩 · BH-FDR(q = 0.10)이며, 통과한 지표만 점검 대상으로 씁니다.
- 다시 만들기: `REPORT.md` 「재현」의 순서(features → catalog → curves → analyze)를 돌린 뒤 `python -I pipeline/coach/export.py`. 결과는 `public/data/coach/*.json`입니다.
- 3D 옆 데이터 패널(탭): 강점 · 약점(기본, 동작 구간별 묶음 · 누르면 3D가 그 장면 · 시점으로 이동), 부위별 회전 속도 그래프, 골반 · 머리(아래 절), 결과가 만들어지는 과정(투수는 다리 → 골반 → 몸통 → 어깨 → 팔꿈치 에너지 흐름, 타자는 배트 속도 → 발사각), 구간 곡선, 핵심 지표. 3D와 같은 재생 시각을 씁니다.
- 아래 패널(전체 보기): 전체 지표, 낮은 항목 · 코스, 일관성(SEM · MDC95), 비슷한 체격 · 동작에서 선수 평균이 더 빠른 선수, 근거와 한계.
- 문구 규칙(`REVIEW.md` R-10 · R-11): 선수 사이 연관만 말하고 인과 · 처방 낱말을 쓰지 않습니다. "약점"은 코스 기록과, 정의 줄을 함께 보이는 강점 · 약점 탭에만 씁니다(통과 지표에서 빠른 쪽 방향 상위 30% 안 = 강점, 하위 30% 안 = 약점). 백분위 · 비슷한 선수 · 점검 순위는 그 선수의 시행을 모두 뺀 분포로 계산합니다. 금지어는 `pnpm test:web`이 화면 소스 전체를 검사합니다.
- 한계: 선수 사이 연관은 한 선수 안의 효과가 아닙니다. 구간 곡선의 "빠른 집단" 띠와 에너지 중앙값은 집단 전체 값이라 본인 기록도 들어 있습니다.

## 골반선 · 머리 위치(시행 화면)

양 고관절을 이은 선의 기울기와 회전, 머리가 움직인 자리를 3D 선과 숫자로 보고 측정 선수 범위와 견줍니다. 모든 값의 근거는 "계산"입니다.

- 3D 안내선: 골반선(실선 + 같은 방향의, 더 긴 수평 점선)과 머리 궤적(고리 = 시작 자리, 선 = 끝 이벤트까지의 길, 점 = 지금 자리). 무대 아래 조작 줄 맨 앞의 칩으로 켜고 끕니다. "동작" 모드에서는 무대 오른쪽 위(폭 761px 미만에서는 무대 바로 아래 줄)에 지금 값이 나옵니다. 폭 761px 미만에서 부위를 고르면 닫을 때까지 그 자리에 부위 에너지가 나옵니다. 그 자리가 화면 아래에 있으면 보일 만큼 내리고, 머리글 뒤에 있으면 3D와 함께 보이게 올립니다. 폭 1120px 이하에서는 무대가 머리글 아래에 붙어 있고, 높이 500px 미만(눕힌 휴대폰 등)에서는 붙지 않고 함께 스크롤되며, 옆 패널에서 장면을 고르면 3D가 보이게 올라갑니다. 머리 값은 재는 구간 안에서만 나오고 밖에서는 "—"입니다.
- "골반 · 머리" 탭: 골반 기울기 · 머리 곡선(투수는 좌우 이동, 타자는 시작 자리와의 거리. 누르기 · 끌기 · 화살표로 시점 이동), 지표별 값 · 측정 선수 범위(이 선수의 시행 제외) · 반복 오차(MDC95), 장면 이동 버튼(값을 잰 순간과 그 움직임이 잘 보이는 카메라로 이동). 기울기의 +는 앞발 쪽 골반이 높다는 뜻입니다.
- 계산: `lib/axis.ts`. 재는 구간은 투구 앞발 착지(`foot_contact`) → 릴리스, 타격 앞발 고정(`front_foot_plant`) → 임팩트로 `pipeline/coach/common.py`와 같습니다. 이벤트 순서가 맞지 않는 기록은 기울기 곡선만 보여 줍니다.
- 읽는 법: 수평선은 기울기를 재는 기준선이고 목표가 아닙니다. 기울기 장면 버튼은 골반 높이에서 보여 주어 수평 점선이 화면에서도 수평입니다. 다른 각도에서는 점선도 기울어 보이므로, 실선의 앞발 쪽 끝이 점선보다 위인지 아래인지로 읽습니다. 투수는 홈으로 나아가며 머리도 크게 움직이므로 거리 대신 좌우 이동을 보여 줍니다. 타자는 구간 안에서 시작 자리와 가장 멀어진 거리와 임팩트 때 거리를 함께 보여 줍니다(나갔다 돌아온 머리는 임팩트 때 거리만으로 알 수 없음). 이 탭의 값은 연관 선별을 통과하지 못했거나 선별한 적이 없어 참고로만 쓰고 강점 · 약점 판정에 넣지 않습니다.
- 기준표: `public/data/axis-ref.json`(투구 402개 · 100명, 타격 643개 · 97명, 그중 머리 마커 623개). `data/out/`에 재생 파일을 만든 뒤 `pnpm axis-ref`를 실행합니다(다른 폴더는 `--dir`). 실행하면 `pipeline/coach/results/features_*.csv`의 머리 이동 값과의 차이도 출력합니다.

## 영상 분석(/analyze, 시험판)

폰 영상 1개로 골반 → 몸통 → 팔 → 손의 회전 순서와 타이밍을 추정합니다. 영상은 브라우저 안에서만 분석합니다.

- 자세 추정: MediaPipe Pose Landmarker Full (`@mediapipe/tasks-vision`, Apache-2.0). 모델 파일은 `public/mediapipe/`에 있습니다. WASM은 `pnpm dev`/`pnpm build` 때 `scripts/copy-mediapipe.mjs`가 node_modules에서 복사합니다.
- 계산: `lib/chain.ts`. 폰 영상과 프로 모션캡처에 같은 코드를 씁니다.
- 프로 기준표: `public/data/chain-ref.json`. 다시 만들려면 `pnpm chain-ref --catalog catalog.json`을 실행합니다(약 3분, Storage에서 시행 1,088개를 읽음). `NEXT_PUBLIC_SUPABASE_ANON_KEY`가 있으면 `--catalog` 없이 DB에서 목록을 읽습니다.
- 힘의 크기는 표시하지 않습니다. 모든 결과는 "추정"입니다.
- 판정과 영상 코칭 카드는 같은 신뢰 기준(`lib/field.ts` `videoReliable`)을 씁니다. 투구 "앞발 착지 → 골반 45°"는 모션캡처에서는 연관 선별을 통과했지만, 폰 2D 오차(약 +51 ms)가 측정 선수 사이 차이보다 커서 코칭하지 않습니다.
- 진단 기록(`lib/session.ts`): 결과를 이 기기(IndexedDB, 개수 상한 없음)에 먼저 저장하고, Supabase `video_sessions` 표에도 올립니다. 예전 localStorage 기록은 처음 열 때 한 번 옮깁니다. 영상은 저장하지 않고 추정 지표와 사용자가 입력한 구속·타구 속도·배트 속도(km/h), 공이 들어온 칸과 결과만 저장합니다. 클라우드 저장은 Supabase 익명 로그인을 씁니다. 꺼져 있으면 기기에만 남습니다. "내 기록"을 열면 못 올린 기록을 다시 올리고 같은 계정의 클라우드 기록을 받아 옵니다. 익명 계정은 기기마다 다르므로, "다른 기기와 기록 합치기"에서 이메일을 연결하면 같은 이메일로 연결한 기기끼리 기록을 합칩니다(익명 → 이메일 계정 전환, 이 기기 기록은 새 계정에 다시 올림). 메일 링크는 PKCE 방식이라 메일을 요청한 브라우저에서만 열리고, 다른 계정과 합치기 전에 "이 기기 기록 N건을 이메일 계정과 합칠까요?"를 묻습니다. 실제 메일 왕복을 확인하기 전까지 이 카드는 `/analyze?link=1#records`에서만 보입니다(`components/AccountLink.tsx` `ACCOUNT_LINK_PUBLIC`). 같은 계정의 다른 기기에서 지운 기록은 동기화(전체 받아 오기 성공) 때 이 기기에서도 지웁니다. CSV로 내려받습니다. "기록 추이"는 지표를 날짜 · 출처 · 조건(선수 · 스윙 종류 · 자세 모델 · 계산 버전)별 세션으로 묶고, 조건이 같은 두 세션 차이가 내 기록의 같은 날 반복 오차(MDC95 = 1.96 × √2 × SEM, 비율은 95% 범위)보다 클 때만 차이가 있다고 표시합니다. 같은 날 반복 기준이라 날마다 달라지는 촬영 조건은 반영하지 않습니다. 장비 이름을 모르는 장비 기록(다른 기기에서 받아 온 기록)은 비교하지 않습니다(`lib/trend.ts`).
- 3D 보정(실험, `lib/lift3d.ts`): MediaPipe 화면 좌표를 MotionBERT Full(Apache-2.0 코드, Human3.6M 학습 가중치 = 비상업 연구용)로 다시 3D 추정합니다. 모델은 `public/models/motionbert-full-q8.onnx`(8비트, 44 MB), 실행은 onnxruntime-web WASM(`public/ort/`, 빌드 때 복사)입니다. 기본 판정은 바꾸지 않고 비교 표만 보여 줍니다.
  - 검증 1(가상 폰 화면, 프로 39개 시행, 관절 중심을 측면 카메라로 투영 + 4 px 잡음): 스윙 골반 45° 회전 오차 중앙값 24 ms, 몸통 15 ms, 최대 분리각 7°. 투구 골반 12 ms, 몸통 26 ms, 분리각 18°. Lite 모델은 스윙 회전이 35~45 ms 늦게 나와서 쓰지 않습니다.
  - 검증 2(렌더링한 프로 시행 영상 2개, 5회 분석, MediaPipe 실제 출력 사용): 몸통 45° 회전 오차가 기본 약 −70 ms → 3D 대부분 ±20 ms. 스윙 골반 45°는 기본(±5 ms)이 3D(±15 ms)보다 정확. 분리각은 둘 다 실제보다 25~40° 작음.

## 내 리포트(/report)

영상 없이 공 하나마다 칸과 결과를 눌러 기록하고, 내 기록으로 약점·강점을 봅니다.

- 빠른 기록(`components/QuickLog.tsx`): 타자는 칸 → 결과, 투수는 노린 칸 → 들어간 칸. 구종·상황은 직전 값을 유지합니다. 1행 = 공 1개(`video_sessions.source = 'manual'`).
- 약점·강점 지도(`lib/weakness.ts`): `pipeline/statcast/record.py`와 같은 식. 칸 헛스윙률을 내 평균 쪽으로 당겨(κ = 20) 계산하고, 내 평균보다 높을 확률 80% 이상이면 "헛스윙이 많은 칸", 20% 이하면 "적은 칸"입니다. 코스는 존 안 스윙 50개, 구종은 100개부터 표시합니다(검증: `pipeline/statcast/REPORT.md`). 다른 선수와 비교하지 않습니다.
- 제구 지도: 노린 칸별 적중률과 평균 빗나간 거리(칸).
- 시험: `pnpm test:web` (scipy 값과 비교).

## 배트 지표(타격 시행 화면)

- `public/data/bat-ref.json`: OBP 타격 POI의 배트 속도(Blast 센서, 실측), 임팩트 배트 속도·어택 앵글(마커 기반, 계산), 타구 속도(실측). 다시 만들려면 `python -I pipeline/poi_ref.py`.
- 3D 화면의 색 관은 배트 sweet spot 궤도(임팩트 250 ms 전 ~ 50 ms 후), 빠를수록 붉습니다.
- 확인: sweet spot 궤적으로 다시 계산한 어택 앵글이 POI 값과 중앙 오차 0.88°(임팩트 2프레임 전 구간 기준). 임팩트 앞뒤 중앙 차분은 6.89°로 맞지 않습니다. 접촉 근처에서 각도가 프레임당 약 3.5° 바뀌므로, 영상으로 어택 앵글을 잴 때는 임팩트 프레임 오차가 그대로 각도 오차가 됩니다.

## 3D 선수 모델 다시 만들기

### 심플 모델 (기본)

![투구와 타격의 기준 시점 140 ms 전, 기준 시점, 100 ms 후](docs/mannequin-preview.png)

Blender 5.2에서 `pipeline/model/mannequin.blend`를 열면 투구와 타격 샘플을 나란히 볼 수 있습니다. 1~61프레임은 기준 시점 −400~+200 ms를 10 ms 간격으로 추출한 구간입니다. 41프레임이 릴리스와 임팩트입니다. 양쪽 모델은 부위별 메시를 공유합니다. 동작 데이터의 출처와 이용 조건은 [LICENSE-DATA.md](LICENSE-DATA.md)를 참고하세요.

웹은 `public/models/mannequin.glb`에서 모자와 팔다리 등 11개 메시를 읽습니다. 골반·복부·가슴은 `lib/torso.ts`에서 매 프레임 고관절과 어깨 위치에 맞춰 곡면으로 연결합니다. 세 부위의 경계에서 정점과 법선을 공유하고, 색상과 클릭 영역은 각각 유지합니다. `lib/rig.ts`가 각 기록의 프레임으로 위치와 회전을 제어합니다. 이때 화면에는 `lib/trialClean.ts`가 결측 관절 보간, 흘러간 마커 제외, 팔다리 길이 보정을 한 시각화용 복사본을 쓰고, 지표 계산은 원본을 그대로 씁니다. 모형 파일을 못 불러오면 심플 모델은 기본 도형으로, 유니폼 모델은 심플 모델로 대체하고, WebGL이 없으면 3D 자리에만 안내를 띄웁니다. 기본 동작 보기에서는 투구 팔과 배트를 주황색으로 표시합니다.

두 파일을 다시 만들려면 아래 명령을 실행합니다. 원본에 직접 수정한 내용은 재생성 전에 다른 이름으로 저장하세요.

```bash
node --import ./scripts/ts-resolve.mjs --experimental-strip-types pipeline/model/poses.mjs
blender -b --factory-startup --python-exit-code 1 -P pipeline/model/mannequin.py
```

Blender 데스크톱에서는 새 General 장면의 텍스트 편집기에서 `mannequin.py`를 열어 실행할 수 있습니다.

### 유니폼 모델 (선택)

![투구와 타격의 기준 시점 140 ms 전, 기준 시점, 100 ms 후](docs/player-preview.png)

[투구와 스윙 슬로모션](docs/player-motion.mp4) · [글러브와 유니폼 확대](docs/player-detail.png)

미리보기는 샘플 동작을 별도 조명으로 렌더링했습니다. 투수용 글러브는 Blender 장면에서 선수 옆에 별도 메시로 두었습니다. 웹에서는 `lib/playerGear.ts`에서 생성한 글러브를 투구 방향에 따라 반대쪽 손에 부착합니다.

체형과 의상은 `pipeline/model/player.blend`에서 편집할 수 있습니다. 웹에서 동작을 재생할 때는 `components/HumanBody.tsx`가 개별 기록에 맞춰 59개 뼈의 자세와 장비 위치를 계산합니다. 머리 방향과 손가락 굽힘은 시각화용 추정값입니다.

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
4. 영상 분석 기록: SQL Editor에서 `supabase/migrations/0002_video_sessions.sql`을 실행하고, Authentication → Sign In / Providers에서 "Allow anonymous sign-ins"를 켭니다. 공개 출시 전에는 익명 가입 남용을 막도록 CAPTCHA(Attack Protection)를 켜는 것을 권장합니다.
5. 빠른 기록(영상 없는 기록): SQL Editor에서 `supabase/migrations/0003_reps.sql`을 실행합니다. 실행 전에는 새 칸이 없어서 클라우드 저장이 "0003 마이그레이션 필요"로 실패하고 기기에만 남습니다.
   - 클라우드 요청은 15초가 지나면 중단하고 기기 기록은 그대로 둡니다. DB가 거부한 기록(값 확인 필요)은 다른 기록을 막지 않고 기기에 남습니다.
6. 다른 기기와 기록 합치기(이메일 연결, `/analyze#records`): Authentication → Sign In / Providers에서 Email을 켜고 "Confirm email"을 켜 둡니다. 새 이메일 계정을 만드는 로그인을 허용하려면 "Allow new users to sign up"도 켭니다. Authentication → URL Configuration에서 Site URL을 배포 주소로, Redirect URLs에 `https://<배포 주소>/analyze**`(미리보기 · 로컬 주소도 쓰면 각각)를 넣습니다. 앱은 PKCE(`lib/supabase/client.ts` `flowType: "pkce"`)라 메일 링크가 `/analyze?sb_flow_id=…&code=…`로 돌아오므로 쿼리까지 받는 `**` 형태로 넣습니다. 허용 목록에 없어 Site URL(`/`)로 돌아오면 `components/LinkReturn.tsx`가 `/analyze`로 넘깁니다. 기본 메일 발송은 시간당 개수 제한이 낮으니 출시 전에 SMTP를 연결합니다. 메일 링크는 메일을 요청한 브라우저에서만 열립니다(code verifier가 그 브라우저에 있음). 실제 메일 왕복을 확인한 뒤 `components/AccountLink.tsx` `ACCOUNT_LINK_PUBLIC`을 true로 바꿉니다.
7. 장비 기록 가져오기(`/report?import=1`, 시험 중): `supabase/migrations/0004_device.sql`은 **적용 전** 초안입니다. 아직 실행하지 않습니다. 지금은 장비 이름이 이 기기에만 남고, 같은 파일을 다시 올려도 기록 id가 같아 덮어씁니다. 형식 근거는 `docs/DEVICE_FORMATS.md`.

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
