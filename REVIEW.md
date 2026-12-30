# REVIEW.md

이 저장소의 PR 리뷰 규칙입니다. 사람과 AI 리뷰어가 같은 기준으로 봅니다. 보고 순서는 필요성 → 의도 → 아키텍처 → 신호표 → 반증 리뷰 → 자동 검사 → 사람 확인 목록 → 판정.

<!-- risk-sensitive: (^|/)(migrations?|workflows|deploy|secrets?)(/|$)|(^|/)lib/(session|weakness)\.ts$|(^|/)pipeline/statcast/ -->
<!-- 민감 경로: DB 마이그레이션 · CI · 사용자 기록 저장(lib/session.ts) · 약점 판정(lib/weakness.ts) · 약점 규칙 검증(pipeline/statcast) -->

## 규칙

- **R-01** · `app/` `components/` · 화면에 새로 보이는 숫자에는 근거 라벨(실측 · 계산 · 추정)을 붙인다 · 근거: `README.md` 「근거 라벨」 · 확인: 새 수치 옆 `EvidenceBadge`(`components/ui.tsx:63`) 사용 여부
- **R-02** · `lib/session.ts` `supabase/migrations/` · 영상 원본과 관절 궤적은 서버로 보내지 않는다. 클라우드에는 추정 지표 · 사용자 입력값 · 투구 상황만 저장한다 · 근거: `README.md` 「영상 분석」, `supabase/migrations/0002_video_sessions.sql:1-2` · 확인: `toRow`(`lib/session.ts`)가 보내는 칸 목록
- **R-03** · `supabase/migrations/` · 사용자 기록 표는 RLS로 본인 행만 읽고 쓴다. 새 마이그레이션이 정책을 풀거나, 기존 행 · 아직 배포 전인 클라이언트를 깨지 않는다 · 근거: `supabase/migrations/0002_video_sessions.sql:40-46` · 확인: SQL 정적 검토(기존 행에 새 제약이 성립하는지)
- **R-04** · `lib/session.ts` `components/` · 기기 기록이 기준이다. 클라우드 실패 · 동기화가 기기 기록을 지우거나 사용자 입력을 잃게 하지 않는다. 기기 저장 실패는 화면에 알린다 · 근거: `lib/session.ts` 머리 주석, `README.md` 「영상 분석」 · 확인: 저장 · 삭제 · 동기화 실패 경로 추적
- **R-05** · `lib/weakness.ts` `components/ZoneReport.tsx` · 약점 · 강점 판정은 `pipeline/statcast/record.py` `estimate()` · `score()`와 같은 식(κ = 20, P ≥ 0.8 / ≤ 0.2)과 문턱(존 안 스윙: 코스 50, 구종 100)을 쓴다. 앱은 여기에 보수적 정책 하나를 더한다: 헛스윙 ≥ `MIN_EACH`(= 5)이고 맞힌 스윙(스윙 − 헛스윙) ≥ 5일 때만 지도를 표시한다(`lib/weakness.ts` `MIN_EACH`, record.py 검증 범위 밖의 앱 추가 규칙). 문구는 "내 기록에서 헛스윙이 많은/적은 칸"이며 다른 선수와 비교한다고 말하지 않는다 · 근거: `pipeline/statcast/REPORT.md` 「2차: 기록 기반 약점 지도」 · 확인: `pnpm test:web`
- **R-06** · `public/data/` `pipeline/` · OBP 파생 데이터는 CC BY-NC-SA 표기를 유지한다. Statcast 원자료 · 거기서 학습한 수치 · 모델은 앱에 싣지 않는다 · 근거: `LICENSE-DATA.md`, `pipeline/statcast/REPORT.md` 「이용 조건」 · 확인: 새 데이터 파일의 `license` 칸, `public/`에 Statcast 파생 파일 없음
- **R-07** · `app/` `components/` `lib/` · Next.js 16 API는 `node_modules/next/dist/docs/` 기준. Cache Components가 켜져 있으므로 서버 렌더 중 난수 · 현재 시각 · 브라우저 저장소를 읽지 않는다 · 근거: `AGENTS.md`, `next.config.ts:5` · 확인: `pnpm build`, 개발 서버 콘솔
- **R-08** · 전체 · `SUPABASE_SERVICE_ROLE_KEY`는 브라우저 코드 · Vercel 환경에 두지 않는다 · 근거: `README.md` 「Vercel 배포」 3 · 확인: `grep -rn SERVICE_ROLE app components lib`가 비어 있음
- **R-09** · `pipeline/` · 받은 데이터를 읽는 Python은 `python -I`로 실행하도록 안내한다 · 근거: `README.md` 「데이터 준비」 · 확인: 새 스크립트의 사용법 줄
- **R-10** · `lib/coach.ts` `components/coach/` `components/VideoDiagnosis.tsx` · 코칭 문구는 선수 사이 연관만 말한다. 인과 · 처방 · 효과 낱말(`BANNED_WORDS`)과 증가량 숫자를 쓰지 않는다. "약점"은 코스 기록 문구와, 정의 줄(`SW_DEFINITION_MARK` "강점 · 약점 기준")을 같은 화면에 보이는 강점 · 약점 패널(`components/coach/StrengthWeakness.tsx`, 문구 `SW`)에만 쓴다. 강점 · 약점은 B 게이트를 통과한 점검 대상 지표(`cueMetrics`, 설명용 제외)에서 빠른 선수 쪽 방향 백분위(그 선수 시행을 모두 뺀 분포, R-11)가 상위 `SW_CUT`(= 30)% 안이면 강점, 하위 30% 안이면 약점(보완해 볼 부분)이다(반올림 백분위로 판정, `lib/coach.ts` `sideOf` · `strengthWeakness`). 다만 그 시행 값과 기준 분포 중앙값의 차이가 그 지표의 MDC95(같은 선수 반복 기록 흔들림, `consistency.mdc95`)보다 작으면 백분위와 상관없이 중간이다(MDC95가 없는 지표는 백분위 규칙만). 백분위 · 요약 비율에는 값의 근거 라벨과 따로 "계산" 라벨을 붙인다. 통과하지 못한 지표는 강점 · 약점으로 부르지 않고 "참고"로만 쓴다. 코칭 수치에는 근거 라벨과 연관 등급(측정 선수 수 포함)을 붙인다. 연관 등급은 사전 등록 게이트(B · H)를 통과한 지표에만 쓰고, 기술 절(D 타구 등)은 "설명용"과 표본(측정 선수 수 · 시행 수)만 적는다. 기울기 · 계수 숫자는 「근거와 한계」를 포함한 화면 어디에도 쓰지 않는다(REPORT.md에만) · 근거: `pipeline/coach/PREREG.md`, `pipeline/coach/REPORT.md` 「한계」 · 확인: `pnpm test:web`(`scripts/coach.test.ts`, `scripts/coachUi.test.ts` 금지어 · `sideOf` · `strengthWeakness` 시험, `scripts/coachRender.test.ts` 강점 · 약점 탭 전수), 화면 새 문구 정적 검토
- **R-11** · `pipeline/coach/` `lib/coach.ts` · 백분위 · 비슷한 선수 · 점검 순위는 그 선수의 시행을 모두 뺀 분포로 계산한다. 연관 선별은 선수 평균 · 선수 순열 p · 선수 단위 부트스트랩 · BH-FDR(q = 0.10)을 쓰고, 통과하지 못한 지표는 점검 대상(cue)으로 쓰지 않는다 · 근거: `pipeline/coach/PREREG.md`, `pipeline/coach/stats.py` `perm_p` · `boot_athletes` · `bh_q` · `pct_excl` · 확인: `pnpm test:pipeline`(`pipeline/tests/test_coach.py`), `pnpm test:web`(`excludeAthlete`)

## 검사

| 검사 | 명령 | 언제 |
|---|---|---|
| 위험 점수 | `python3 <falsify-review>/scripts/risk.py <base>` | 모든 PR |
| 린트 | `pnpm lint` | 모든 PR |
| 타입 | `pnpm typecheck` | 모든 PR |
| 웹 단위 시험 | `pnpm test:web` | 모든 PR |
| 파이프라인 시험 | `pnpm test:pipeline` (`pipeline/.venv` 또는 pandas · numpy · pytest 필요) | `pipeline/` 변경 |
| 빌드 | `NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=ci-placeholder pnpm build` | 모든 PR, 한 번에 하나(무거움) |

- `pnpm`이 없으면 `node_modules/.bin/{eslint,tsc,next}`와 `node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/*.test.ts`로 같은 검사를 돌린다.
- 운영 Supabase에 쓰는 검사는 하지 않는다. 브라우저 확인은 Supabase 환경 변수를 비운 개발 서버로 한다.

## 리뷰어

- 반증 리뷰: 리뷰어는 이 파일의 규칙으로 "틀렸다"를 증명한다(재현 · 실패 시험). 칭찬 없음, 못 찾으면 시도한 공격 목록.
- 리뷰어에게는 요구 원문 · 범위 · 이 파일만 준다. 구현 쪽 설명은 주지 않는다.
