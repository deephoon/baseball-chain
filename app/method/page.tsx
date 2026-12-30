// 데이터 · 계산 기술 상세(/method): 전체 아키텍처 · 계층 · 동작 파일 구성 · 근거 라벨 · 화면별 데이터 · 계산 규칙 · 사용자 기록 · 정합성 점검 · 용어
// 시행 수 · 퍼널 · 리그 통과율 · 샘플 파일 열 구성 · 이벤트 시각은 저장소 데이터 기반 계산

import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import TechArchDiagram from "@/components/guide/TechArchDiagram";
import { TermTip } from "@/components/overlays";
import { Badge, ButtonLink, Container, EvidenceBadge, TableRegion, cx } from "@/components/ui";
import { chainFunnel, levelLabel } from "@/lib/obp";
import { OBP } from "@/lib/obp-data";
import { patternsSummary, pct } from "@/lib/patterns";
import { EVENT_LABELS } from "@/lib/trial";
import pitchSample from "@/public/samples/pitch/pitch-1031_2.json";
import swingSample from "@/public/samples/swing/swing-103_1.json";

export const metadata: Metadata = {
  title: "데이터 · 계산 방법 · Baseball Chain",
  description: "OpenBiomechanics 원천 데이터의 전처리 구조, 기준표, 화면별 계산 규칙 문서입니다.",
};

const HERO_BG: CSSProperties = {
  background: "linear-gradient(145deg, rgba(215,25,47,0.12) 0%, rgba(14,14,20,0.96) 46%, rgba(14,14,20,0.99) 100%)",
};

const fmtCount = (n: number) => n.toLocaleString("ko-KR");

const TOC: { id: string; label: string }[] = [
  { id: "arch", label: "전체 구조" },
  { id: "layers", label: "데이터 계층" },
  { id: "file", label: "동작 파일" },
  { id: "evidence", label: "근거 라벨" },
  { id: "screens", label: "화면별 데이터" },
  { id: "rules", label: "계산 규칙" },
  { id: "user", label: "사용자 기록" },
  { id: "check", label: "정합성 점검" },
  { id: "gloss", label: "용어 사전" },
];

// 샘플 헤더 열 이름을 7개 묶음으로 분류
type ColGroup = { label: string; color: string };
const COL_GROUPS: ColGroup[] = [
  { label: "시간", color: "#8d8da2" },
  { label: "관절 좌표 (실측)", color: "#38bdf8" },
  { label: "부위별 운동 에너지 (추정)", color: "#f59e0b" },
  { label: "지면 반력 (실측)", color: "#0ea5e9" },
  { label: "관절 에너지 흐름 (계산)", color: "#14b8a6" },
  { label: "관절 각도 · 각속도 · 배트 각도 (계산)", color: "#2dd4bf" },
  { label: "C3D 마커 (실측)", color: "#d7192f" },
];

function countColumnGroups(columns: readonly string[]): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const c of columns) {
    if (c === "t_ms") counts[0] += 1;
    else if (c.startsWith("mk_")) counts[6] += 1;
    else if (c.startsWith("ke_")) counts[2] += 1;
    else if (c.endsWith("_bw")) counts[3] += 1;
    else if (c.includes("_energy_") || c.endsWith("_seg_pwr")) counts[4] += 1;
    else if (c.includes("_angle_") || c.includes("_velo_") || c.includes("_angular_velocity_") || c.startsWith("bat_")) counts[5] += 1;
    else counts[1] += 1;
  }
  return counts;
}

type CellKind = "srv" | "brw" | "both" | "none";

const MATRIX_COLS = ["동작 파일 (Storage)", "목록 (Postgres)", "chain-ref", "bat-ref", "코칭 자료", "3D · 영상 모델", "내 기록"];
const MATRIX_ROWS: { screen: string; cells: CellKind[] }[] = [
  { screen: "홈 /", cells: ["brw", "none", "srv", "srv", "none", "brw", "none"] },
  { screen: "사용 안내 /guide", cells: ["none", "none", "srv", "srv", "none", "none", "none"] },
  { screen: "기록 찾기 /explore", cells: ["none", "srv", "srv", "srv", "none", "none", "none"] },
  { screen: "3D 동작 비교 /trial/[id]", cells: ["brw", "srv", "srv", "srv", "brw", "brw", "none"] },
  { screen: "힘 전달 패턴 /patterns", cells: ["none", "none", "srv", "srv", "none", "none", "none"] },
  { screen: "영상 분석 /analyze", cells: ["none", "none", "both", "none", "brw", "brw", "brw"] },
  { screen: "빠른 기록 /report", cells: ["none", "none", "none", "none", "none", "none", "brw"] },
];

const SCREEN_CARDS: { title: string; route: string; rows: [string, string][] }[] = [
  {
    title: "홈",
    route: "/",
    rows: [
      ["읽는 데이터", "chain-ref + bat-ref (서버 번들), 대표 투구 pitch-1031_2 동작 파일, 유니폼 모형"],
      ["계산", "골반 · 몸통 · 팔 · 손의 최고 속도 시점, 투구 순서 어긋남 건수"],
      ["표시", "스크롤한 만큼 진행되는 3D 투구, 최고 속도에 이른 순서, 구속, 갈 곳 세 가지"],
    ],
  },
  {
    title: "사용 안내",
    route: "/guide",
    rows: [
      ["읽는 데이터", "chain-ref + bat-ref (서버 번들)"],
      ["계산", "투구 · 타격 단계별 통과, 대표 투구 pitch-1031_2 비교군과 착지 때 앞무릎 각도, 순서 어긋남 예시"],
      ["표시", "전체 기록 수 · 기준일, 사용 방법, 숫자 읽는 법, 화면 안내, 데이터와 화면"],
    ],
  },
  {
    title: "기록 찾기",
    route: "/explore",
    rows: [
      ["읽는 데이터", "기준표 줄 + Postgres 목록(선수 번호 · 리그)"],
      ["계산", "리그 · 투타 · 속도 구간 · 순서 어긋남 필터, 선수당 1건, 정렬(URL 쿼리 유지)"],
      ["표시", "요약 4칸, 12줄 표, 2건을 고르면 /trial/A?vs=B&cmp=h2h 1:1 비교로 이동"],
    ],
  },
  {
    title: "3D 동작 비교",
    route: "/trial/[id]",
    rows: [
      ["서버", "비교군 요약 · 핵심 지표 7개 통계 · 1:1 후보 · 배트 지표 리그 분포"],
      ["브라우저", "동작 파일(.bin) 3D 재생, 앱에서 순서 다시 계산, 4개 모드(동작 · 힘 전달 · 운동 에너지 · 지면 반력)"],
      ["옆 패널", "강점 · 약점, 회전 속도, 에너지 흐름(투구) · 타구 과정(타격), 구간 곡선, 핵심 지표"],
      ["아래 패널", "전체 지표, 낮은 항목 · 코스, 일관성, 비슷한 선수, 근거와 한계"],
    ],
  },
  {
    title: "힘 전달 패턴",
    route: "/patterns",
    rows: [
      ["읽는 데이터", "기준표 전체 (서버에서 한 번에 집계)"],
      ["계산", "단계별 통과, 리그 4 × 속도 구간 5 히트맵(순서 일치율 · 골반 → 몸통 간격 · 최대 분리각 · 어택 앵글). 5건 미만 칸은 숨김"],
      ["표시", "칸을 누르면 같은 조건의 기록 찾기 목록으로 이동, CSV 내려받기(엑셀 수식 실행 방지)"],
    ],
  },
  {
    title: "영상 분석 (시험 버전)",
    route: "/analyze",
    rows: [
      ["입력", "스마트폰 측면 영상 1개 (브라우저 안에서 처리, 밖으로 보내지 않음)"],
      ["계산", "MediaPipe Pose Lite(기본) · Full로 관절 추정 → lib/chain.ts. 원하면 MotionBERT 3D 보정 비교표 계산"],
      ["비교", "chain-ref.json 분포 · 백분위, 비슷한 측정 선수 3명. 판정은 검증된 시간(앞발 착지 → 손 최고 속도, 타격만 앞발 착지 → 골반 45° 회전)에만 적용"],
      ["저장", "추정 지표와 입력 결과값을 IndexedDB → video_sessions에 저장"],
    ],
  },
  {
    title: "빠른 기록 · 약점 지도",
    route: "/report",
    rows: [
      ["입력", "공마다 칸 → 결과(타자 스윙), 노린 칸 → 들어간 칸(투수 제구)"],
      ["계산", "개인 기록만으로 칸별 헛스윙률 평균 축소 추정(κ = 20). 다른 선수와는 비교하지 않음"],
      ["표시", "내 약점 · 강점 지도(코스 50 · 구종 100스윙, 헛스윙 · 맞힌 스윙 각 5스윙 이상) · 투수 제구 지도(칸당 10구 이상 색 표시)"],
    ],
  },
];

const GLOSSARY_ITEMS: { term: string; desc: string }[] = [
  { term: "기록 (trial)", desc: "투구 1구 또는 타격 1스윙의 측정 기록입니다. ID는 pitch-{세션} · swing-{세션} 형식입니다." },
  { term: "OBP", desc: "OpenBiomechanics Project. Driveline 공개 투구 · 타격 모션캡처와 힘판 데이터입니다. 비상업 용도만 허용합니다(CC BY-NC-SA 4.0)." },
  { term: "POI", desc: "Point of Interest. OBP가 기록마다 미리 계산해 둔 공식 요약 지표(구속, 최대 분리각, 배트 속도 등)입니다." },
  { term: "운동 사슬", desc: "골반 → 몸통 → 팔 → 손 차례로 회전 속도가 최고점에 이르는 패턴입니다." },
  { term: "지면 반력 (GRF)", desc: "발이 지면을 밀고 버틸 때 되돌아오는 반작용 힘입니다. 바닥 힘판 실측 값이며 체중의 몇 배인지(BW)로 표시합니다." },
  { term: "C3D", desc: "모션캡처 원시 마커 좌표 파일 형식입니다. 머리 · 손 · 발 방향 표현과 힘판 축 검증에 사용합니다." },
  { term: "RLS", desc: "Row Level Security. Postgres가 행 단위로 읽기 · 쓰기 권한을 검사하는 규칙입니다." },
  { term: "BH-FDR", desc: "여러 지표를 함께 검정할 때 우연히 통과한 항목을 걸러 내는 다중 비교 보정 기법입니다." },
  { term: "MDC95", desc: "같은 선수를 같은 날 여러 번 측정할 때 생기는 오차(SEM)의 약 2.8배(1.96 × √2 × SEM)입니다. 이보다 작은 차이는 반복 오차와 구분하기 어렵습니다." },
];

export default function MethodPage() {
  const pitchCount = OBP.pitch.length;
  const swingCount = OBP.swing.length;
  const total = pitchCount + swingCount;
  const pitchFunnel = chainFunnel(OBP.pitch);
  const swingFunnel = chainFunnel(OBP.swing);
  const swingLevels = patternsSummary(OBP).swing.levels;
  const hsLevel = swingLevels.find((l) => l.level === "high_school");
  const milbLevel = swingLevels.find((l) => l.level === "milb");

  const pitchColCounts = countColumnGroups(pitchSample.columns);
  const swingColCounts = countColumnGroups(swingSample.columns);
  const pitchEvents = Object.entries(pitchSample.events_ms)
    .map(([k, ms]) => ({ label: EVENT_LABELS[k] ?? k, ms }))
    .sort((a, b) => a.ms - b.ms);
  const swingEvents = Object.entries(swingSample.events_ms)
    .map(([k, ms]) => ({ label: EVENT_LABELS[k] ?? k, ms }))
    .sort((a, b) => a.ms - b.ms);

  const checks: { status: "ok" | "diff" | "warn"; badge: string; title: string; body: string }[] = [
    {
      status: "ok",
      badge: "맞음",
      title: "기준표 행 수",
      body: `chain-ref 투구 ${fmtCount(pitchCount)}구 · 타격 ${fmtCount(swingCount)}스윙 = 총 ${fmtCount(total)}건입니다. 홈 화면과 같은 기준표로 집계합니다.`,
    },
    {
      status: "ok",
      badge: "맞음",
      title: "동작 파일 열 구성",
      body: `내장 샘플 헤더 열 수는 투구 ${pitchSample.columns.length}열 · 타격 ${swingSample.columns.length}열입니다.`,
    },
    {
      status: "ok",
      badge: "맞음",
      title: "지면 반력 부호 보정",
      body: `샘플 헤더(pitch: ${String(pitchSample.force_signs_fixed)}, swing: ${String(swingSample.force_signs_fixed)})에 보정 완료 플래그를 기록해 중복 반전을 방지합니다.`,
    },
    {
      status: "diff",
      badge: "어긋남",
      title: "README 근거 라벨 안내",
      body: "README에는 Storage 헤더의 관절 각도 · 각속도가 예전 라벨(실측)로 적혀 있으나, 현재 샘플과 운영 헤더는 ‘계산’으로 반영되어 있습니다.",
    },
    {
      status: "diff",
      badge: "어긋남",
      title: "쓰지 않는 DB 테이블 5개",
      body: "초기 스키마의 metric_defs · trial_metrics · athlete_metric_stats · notes · share_links와 get_shared_notes 함수는 앱 코드에서 쓰지 않습니다. 지표는 정적 JSON 기준표로 대신합니다.",
    },
    {
      status: "diff",
      badge: "어긋남",
      title: "쓰지 않는 원본 · 입력 파일",
      body: "투구 forces_moments.csv는 내려받은 뒤 전처리 스크립트에서 쓰지 않습니다. public/models/human.glb는 player.glb를 만드는 입력으로만 남고 웹 실행 때는 불러오지 않습니다.",
    },
    {
      status: "warn",
      badge: "주의",
      title: "코칭 자료 제외 기록 43건",
      body: "장면 순서 검사에서 빠진 투구 9구 · 타격 34스윙은 3D 재생은 열리지만 코칭 비교 자료가 비어 있습니다(기준값 안내 표시).",
    },
    {
      status: "warn",
      badge: "주의",
      title: "전처리 수동 실행",
      body: "동작 파일을 다시 만들 때는 upload.py → chain-ref.ts → coach/export.py 순서로 실행해야 합니다.",
    },
  ];

  return (
    <main>
      <Container className="flex flex-col gap-10 pb-20 pt-7 max-tablet:gap-8">
        {/* 머리 히어로 */}
        <section className="card relative overflow-hidden p-7 max-tablet:p-5" style={HERO_BG} aria-labelledby="method-title">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link href="/guide" className="link inline-flex min-h-9 items-center text-sup font-semibold">
                ← 사용 안내
              </Link>
              <span className="text-sup text-ink-3">기준일 {OBP.built}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand">데이터 · 계산 기술 문서</Badge>
              <Badge tone="measured">OBP 실측 {fmtCount(total)}건</Badge>
            </div>
            <h1 id="method-title" className="text-d1 text-balance text-ink">
              데이터 구조와 계산 방법
            </h1>
            <p className="max-w-[72ch] text-[15px] leading-[1.65] text-ink-2">
              공개 모션캡처 데이터(OpenBiomechanics) {fmtCount(total)}건을 로컬에서 전처리해 Supabase와 앱 저장소에 보관합니다. 배포 환경에는 Python 서버가 없습니다. Next.js 서버는 기준표로 요약을 만들고, 브라우저는 필요한 동작 파일만 불러와 3D와 코칭 화면을 표시합니다.
            </p>
            <div className="grid grid-cols-5 gap-2.5 max-desktop:grid-cols-3 max-tablet:grid-cols-2">
              <KpiBox label="측정 기록" value={fmtCount(total)} sub={`투구 ${fmtCount(pitchCount)} · 타격 ${fmtCount(swingCount)}`} badge={<EvidenceBadge kind="실측" />} />
              <KpiBox label="측정 선수" value="198" sub="투구 100 · 타격 98" badge={<EvidenceBadge kind="실측" />} />
              <KpiBox label="동작 파일" value={fmtCount(total * 2)} sub="Storage .bin + .json" badge={<EvidenceBadge kind="계산" />} />
              <KpiBox label="기준 JSON" value="4" sub="chain · bat · coach 2" badge={<EvidenceBadge kind="계산" />} />
              <KpiBox label="제공 화면" value="7" sub="홈 · 안내 · 기록 찾기 · 3D · 패턴 · 영상 · 기록" badge={<Badge>구성</Badge>} className="max-tablet:col-span-2" />
            </div>
          </div>
        </section>

        {/* 문서 내 목차 */}
        <nav
          aria-label="기술 문서 목차"
          className="-mt-4 rounded-card border border-line bg-glass px-2.5 py-2 backdrop-blur-md desktop:sticky desktop:top-[59px] desktop:z-30"
        >
          <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {TOC.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="inline-flex h-8 shrink-0 items-center rounded-el px-2.5 text-[13px] font-medium whitespace-nowrap text-ink-2 transition-colors duration-150 ease-out hover:bg-raised hover:text-ink"
              >
                {item.label}
              </a>
            ))}
          </div>
        </nav>

        {/* 1. 전체 구조 */}
        <section id="arch" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="arch-title">
          <SectionTitle
            id="arch-title"
            title="전체 구조"
            sub="왼쪽에서 오른쪽으로 데이터가 흐릅니다. 화면을 고르면 그 화면의 읽기 경로만 강조되며, 노란 테두리는 사용자 기록입니다."
          />
          <TechArchDiagram total={total} />
        </section>

        {/* 2. 데이터 계층 */}
        <section id="layers" className="flex scroll-mt-28 flex-col gap-3" aria-labelledby="layers-title">
          <SectionTitle
            id="layers-title"
            title="데이터 계층"
            sub="용량과 역할에 따라 4개 계층으로 나눕니다. 용량이 큰 파일은 브라우저가 건별로 불러오고, 기준표는 서버가 집계합니다."
          />
          <div className="card overflow-hidden">
            <TableRegion label="데이터 4계층 비교표">
              <table className="tbl tbl-responsive">
                <caption className="sr-only">데이터 계층별 내용, 위치, 크기, 생성 주체, 사용 주체</caption>
                <thead>
                  <tr>
                    <th scope="col">계층</th>
                    <th scope="col">내용</th>
                    <th scope="col">보관 위치</th>
                    <th scope="col">규모</th>
                    <th scope="col">생성</th>
                    <th scope="col">읽기</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["1 원천", "OBP 전체 신호 CSV, C3D, POI, metadata, HitTrax", "로컬 data/raw/ (git 제외)", "압축 약 300 MB + C3D 617 MB", "download.sh", "전처리 스크립트"],
                    ["2 동작 파일", "기록 1건 = 헤더 JSON + Float32 표 1개", "Supabase Storage trials 버킷, 내장 샘플 2건", `${fmtCount(total)}건 약 221 MB (건당 0.3~0.5 MB)`, "build.py → upload.py", "브라우저(3D), chain-ref.ts"],
                    ["3 기준표 · 코칭", "기록별 요약 지표와 코칭 결과", "git public/data/", "chain-ref 318 KB, bat-ref 86 KB, coach 3.1 MB", "chain-ref.ts, poi_ref.py, coach/export.py", "서버(기준표), 브라우저(코칭 · 영상 기준)"],
                    ["4 사용자 기록", "영상 추정 지표, 빠른 기록(9분할 존)", "IndexedDB → Postgres video_sessions", "1행 = 동작 1건, 지표 8 KB 미만", "사용자(영상 분석 · 빠른 기록)", "본인 브라우저 전용"],
                  ].map(([tier, what, where, size, maker, reader]) => (
                    <tr key={tier}>
                      <td data-label="계층" className="h-auto! py-3! font-semibold text-ink">{tier}</td>
                      <td data-label="내용" className="h-auto! py-3! whitespace-normal! text-ink-2">{what}</td>
                      <td data-label="보관 위치" className="h-auto! py-3! whitespace-normal! font-mono text-[12px] text-ink-2">{where}</td>
                      <td data-label="규모" className="h-auto! py-3! whitespace-normal! text-ink-2">{size}</td>
                      <td data-label="생성" className="h-auto! py-3! whitespace-normal! font-mono text-[12px] text-ink-3">{maker}</td>
                      <td data-label="읽기" className="h-auto! py-3! whitespace-normal! text-ink-2">{reader}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableRegion>
          </div>
          <p className="text-sup leading-relaxed text-ink-3">
            목록 테이블(Postgres <code className="font-mono">athletes</code> · <code className="font-mono">trials</code>)은 업로드할 때 만들어지며 앱은 선수 번호와 리그만 조회합니다(<code className="font-mono">lib/catalog.ts</code>). 목록을 불러오지 못해도 기준표로 기록 찾기 표를 만들고, 3D는 내장 샘플 2건을 사용합니다.
          </p>
        </section>

        {/* 3. 동작 파일 구성 */}
        <section id="file" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="file-title">
          <SectionTitle
            id="file-title"
            title="동작 파일 구성"
            sub="행은 프레임(초당 360회), 열은 측정 · 계산 값인 Float32 행렬입니다. 헤더 JSON에 열 이름, 이벤트 시각, 단위, 근거 라벨을 기록합니다."
          />

          <div className="card card-p flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              <ColumnStack name={`투구 샘플 ${pitchSample.id}`} counts={pitchColCounts} />
              <ColumnStack name={`타격 샘플 ${swingSample.id}`} counts={swingColCounts} />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sup text-ink-2">
              {COL_GROUPS.map((g) => (
                <span key={g.label} className="inline-flex items-center gap-1.5">
                  <span className="inline-block size-2.5 rounded-[3px]" style={{ background: g.color }} aria-hidden="true" />
                  {g.label}
                </span>
              ))}
              <span className="text-ink-3">타격 원본에는 관절 에너지 흐름 열 없음</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 max-desktop:grid-cols-1">
            <article className="card card-p flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">시간축 기준</h3>
                <EvidenceBadge kind="실측" />
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                파일 시간 <code className="font-mono">t_ms</code>는 투구 릴리스 · 타격 임팩트가 0 ms입니다. 투구는 −1,500~+300 ms, 타격은 −1,200~+300 ms 구간을 저장합니다.
              </p>
              <EventTimeline title={`투구 샘플 ${pitchSample.id} (${pitchSample.frames}프레임)`} events={pitchEvents} />
              <EventTimeline title={`타격 샘플 ${swingSample.id} (${swingSample.frames}프레임)`} events={swingEvents} />
              <p className="text-sup leading-relaxed text-ink-3">
                주의: 기준표(<code className="font-mono">chain-ref.json</code>)는 <strong className="text-ink-2">손 속도 최고점 = 0 ms</strong> 기준입니다. 3D 동작 비교 화면에서 두 시각을 함께 쓸 때는 그 기록의 손 최고 속도 시각만큼 오프셋을 보정합니다(<code className="font-mono">lib/compare.ts</code>).
              </p>
            </article>

            <article className="card card-p flex flex-col gap-3">
              <h3 className="text-h3 text-ink">좌표와 단위</h3>
              <ul className="flex list-disc flex-col gap-2 pl-4 text-[13.5px] leading-relaxed text-ink-2">
                <li>
                  원본 좌표 z-up(m) → 3D 화면(three.js) y-up 변환: <code className="font-mono">(x, y, z) → (x, z, −y)</code> (<code className="font-mono">lib/trial.ts</code>)
                </li>
                <li>
                  <TermTip term="grf">지면 반력</TermTip> 단위는 체중 배수(BW)입니다. 원본 CSV의 반대 축 부호를 C3D 힘판 기준으로 <code className="font-mono">build.py</code>에서 보정한 뒤 <code className="font-mono">force_signs_fixed: true</code> 로 기록합니다.
                </li>
                <li>
                  부위별 운동 에너지 <code className="font-mono">ke_*</code>(J): de Leva 질량비와 관절 중점 속도로 구한 병진 에너지 근사값입니다.
                </li>
                <li>에너지 흐름 열은 원본 문서에 단위가 적혀 있지 않아 헤더에 ‘W (원본 문서 미기재, 확인 필요)’로 표시합니다.</li>
                <li>
                  앞발 최대 수직력이 0.5 BW 미만이면 힘판 밖 착지 기록으로 판정하고 힘 값을 비워 둡니다(<code className="font-mono">quality_status = partial</code>)
                </li>
                <li>
                  타격 원본 열 <code className="font-mono">lhjc</code> · <code className="font-mono">rhjc</code>는 손 좌표이고, 엉덩이는 <code className="font-mono">left_hip</code> · <code className="font-mono">right_hip</code>
                </li>
              </ul>
            </article>
          </div>
        </section>

        {/* 4. 근거 라벨 */}
        <section id="evidence" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="evidence-title">
          <SectionTitle id="evidence-title" title="근거 라벨" sub="파일 헤더 · 기준표 · 화면 배지 공통 분류 기준입니다." />
          <div className="grid grid-cols-3 gap-4 max-tablet:grid-cols-1">
            <article className="card card-p flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">실측</h3>
                <EvidenceBadge kind="실측" />
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">장비로 직접 잰 값입니다. 관절 좌표(모션캡처), 지면 반력(힘판), 구속, 타구 속도, Blast 배트 센서 속도가 여기에 들어갑니다.</p>
            </article>
            <article className="card card-p flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">계산</h3>
                <EvidenceBadge kind="계산" />
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">실측 좌표에서 수식으로 계산한 값입니다. 관절 각도 · 각속도, 배트 각도, 어택 앵글, 회전 순서 · 간격, 분리각, 에너지 흐름, 코칭 지표 대부분이 여기에 들어갑니다.</p>
            </article>
            <article className="card card-p flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">추정</h3>
                <EvidenceBadge kind="추정" />
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">근사하거나 AI 모델로 추정한 값입니다. 부위별 운동 에너지, 타격 관절 열, 스마트폰 영상 분석 결과 전체, MotionBERT 3D 보정 값이 여기에 들어갑니다.</p>
            </article>
          </div>
        </section>

        {/* 5. 화면별 데이터 */}
        <section id="screens" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="screens-title">
          <SectionTitle
            id="screens-title"
            title="화면별 데이터"
            sub="화면별 데이터 출처와 서버 · 브라우저 실행 위치입니다."
          />
          <div className="card overflow-hidden">
            <TableRegion label="화면별 데이터 읽기 위치 표">
              <table className="tbl">
                <caption className="sr-only">화면별 데이터 출처와 서버 · 브라우저 읽기 위치</caption>
                <thead>
                  <tr>
                    <th scope="col">화면</th>
                    {MATRIX_COLS.map((c) => (
                      <th key={c} scope="col" className="text-center!">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MATRIX_ROWS.map((r) => (
                    <tr key={r.screen}>
                      <td className="font-semibold text-ink">{r.screen}</td>
                      {r.cells.map((c, i) => (
                        <td key={MATRIX_COLS[i]} className="text-center">
                          <RunPill kind={c} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableRegion>
          </div>

          <div className="grid grid-cols-2 gap-4 max-desktop:grid-cols-1">
            {SCREEN_CARDS.map((card) => (
              <article key={card.route} className="card card-p flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h3 className="text-h3 text-ink">{card.title}</h3>
                  <code className="rounded-inner bg-raised px-1.5 py-0.5 font-mono text-[12px] text-ink-3">{card.route}</code>
                </div>
                <dl className="flex flex-col gap-2 text-[13.5px]">
                  {card.rows.map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[74px_minmax(0,1fr)] gap-2.5 max-tablet:grid-cols-1 max-tablet:gap-0.5">
                      <dt className="text-sup font-semibold text-ink-3">{k}</dt>
                      <dd className="leading-relaxed text-ink-2">{v}</dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </div>
        </section>

        {/* 6. 계산 규칙 */}
        <section id="rules" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="rules-title">
          <SectionTitle id="rules-title" title="계산 규칙" sub="화면 판정과 통계의 계산 규칙입니다. 단계별 통과 수치는 기준표로 실시간 집계합니다." />

          <div className="grid grid-cols-2 gap-4 max-desktop:grid-cols-1">
            <article className="card card-p flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">운동 사슬</h3>
                <code className="font-mono text-sup text-ink-3">lib/chain.ts</code>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                골반선 · 어깨선 수평 회전 속도, 팔 각속도(투구: 팔꿈치 신전, 타격: 앞팔 위팔), 골반 중심 기준 손 속도의 최고점 시각을 계산합니다. 스마트폰 영상과 모션캡처에 같은 코드를 씁니다.
              </p>
              <dl className="flex flex-col gap-2 text-[13.5px]">
                <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2">
                  <dt className="text-sup font-semibold text-ink-3">순서대로</dt>
                  <dd className="text-ink-2">골반 최고점 ≤ 몸통 최고점 ≤ 팔 최고점입니다. 같은 프레임(0 ms 차이)도 통과로 봅니다.</dd>
                </div>
                <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2">
                  <dt className="text-sup font-semibold text-ink-3">부위 간격</dt>
                  <dd className="text-ink-2">
                    <code className="font-mono">tp</code> 골반 → 몸통 · <code className="font-mono">at</code> 몸통 → 팔 · <code className="font-mono">ha</code> 팔 → 손 (ms)
                  </dd>
                </div>
                <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2">
                  <dt className="text-sup font-semibold text-ink-3">탐색 구간</dt>
                  <dd className="text-ink-2">앞발 착지 150 ms 전 ~ 기준 이벤트 직후(팔로스루 제외)</dd>
                </div>
              </dl>
            </article>

            <article className="card card-p flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">단계별 통과</h3>
                <EvidenceBadge kind="계산" />
              </div>
              <p className="text-[13.5px] text-ink-2">1단계 전체 → 2단계 골반 먼저 → 3단계 몸통 먼저</p>
              <FunnelGroup title="투구" unit="구" f={pitchFunnel} />
              <FunnelGroup title="타격" unit="스윙" f={swingFunnel} />
              {hsLevel && milbLevel && (
                <p className="text-sup text-ink-3">
                  타격은 상위 리그일수록 3단계 통과율이 낮습니다({levelLabel(hsLevel.level, true)} {pct(hsLevel.pass, hsLevel.n)}% → {levelLabel(milbLevel.level, true)} {pct(milbLevel.pass, milbLevel.n)}%). 이유는 이 데이터만으로 단정할 수 없습니다.
                </p>
              )}
            </article>

            <article className="card card-p flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">비교군과 범위 판정</h3>
                <code className="font-mono text-sup text-ink-3">lib/obp.ts</code>
              </div>
              <dl className="flex flex-col gap-2 text-[13.5px]">
                <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-2">
                  <dt className="text-sup font-semibold text-ink-3">비교군</dt>
                  <dd className="text-ink-2">같은 리그 + 10 km/h 구간으로 묶습니다. 15건 미만이면 같은 리그 전체로 넓히며 본인 기록은 뺍니다.</dd>
                </div>
                <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-2">
                  <dt className="text-sup font-semibold text-ink-3">기준 범위</dt>
                  <dd className="text-ink-2">비교군 25~75% 구간</dd>
                </div>
                <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-2">
                  <dt className="text-sup font-semibold text-ink-3">경계 구간</dt>
                  <dd className="text-ink-2">비교군 10~25% 또는 75~90% 구간</dd>
                </div>
                <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-2">
                  <dt className="text-sup font-semibold text-ink-3">범위 밖</dt>
                  <dd className="text-ink-2">10% 미만 또는 90% 초과</dd>
                </div>
              </dl>
            </article>

            <article className="card card-p flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">코칭 지표를 추린 기준</h3>
                <EvidenceBadge kind="계산" />
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                분석 전 방법과 기준을 <code className="font-mono">PREREG.md</code>에 미리 고정했습니다. 체격 통제 선수 평균 상관, 선수 순열 p, 선수 단위 부트스트랩, BH-FDR q ≤ 0.10을 모두 통과한 지표만 추립니다.
              </p>
              <TableRegion label="코칭 자료 투구 · 타격 표본과 통과 수" className="rounded-el border border-line">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th scope="col">항목</th>
                      <th scope="col">투구</th>
                      <th scope="col">타격</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="text-ink-2">사용 기록 · 선수</td>
                      <td className="font-mono text-ink">402 · 100명</td>
                      <td className="font-mono text-ink">643 · 97명</td>
                    </tr>
                    <tr>
                      <td className="text-ink-2">결과 변수</td>
                      <td className="text-ink">구속 (실측)</td>
                      <td className="text-ink">배트 속도 (계산)</td>
                    </tr>
                    <tr>
                      <td className="text-ink-2">후보 → 통과 (점검 대상)</td>
                      <td className="font-mono text-ink">64 → 15 (14)</td>
                      <td className="font-mono text-ink">59 → 6 (5)</td>
                    </tr>
                    <tr>
                      <td className="text-ink-2">곡선 통과 구간</td>
                      <td className="font-mono text-ink">34구간</td>
                      <td className="font-mono text-ink">1구간</td>
                    </tr>
                    <tr>
                      <td className="text-ink-2">빠른 집단 (상위 1/3)</td>
                      <td className="text-ink">34명 (87.2 mph 이상)</td>
                      <td className="text-ink">33명 (68.0 mph 이상)</td>
                    </tr>
                  </tbody>
                </table>
              </TableRegion>
              <p className="text-sup text-ink-3">
                장면 순서 검사에서 빠진 투구 9구 · 타격 34스윙을 뺀 1,045건을 실었습니다. 결과 직전 지표 각 1개는 설명용으로 따로 둡니다.
              </p>
            </article>
          </div>

          <div className="grid grid-cols-3 gap-4 max-desktop:grid-cols-1">
            <article className="card card-p flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">힘 전달 색</h3>
                <code className="font-mono text-sup text-ink-3">lib/flow.ts</code>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                부위의 운동 에너지가 늘어나는 속도(dKE/dt 양수)를 부위별 최고값으로 정규화해 0~1 색 값으로 바꾸고 60 ms 시간 상수로 서서히 줄입니다. 투구 관절 빛점은 원본 에너지 전달량 |stp + jfp|(계산), 타격은 아래 부위의 힘 전달 색(추정)을 사용합니다.
              </p>
            </article>
            <article className="card card-p flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">지면 반력 화살표</h3>
                <code className="font-mono text-sup text-ink-3">lib/grf.ts</code>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                원본 CSV의 투구 앞발 x, 좌투 앞발 y, 우타 양발 y의 반대 부호를 C3D 힘판과 모두 대조해 보정했습니다. 작용점은 원본에 없어 뒤꿈치 → 발끝 선의 70% 지점으로 추정합니다(평균 오차 약 4~5 cm).
              </p>
            </article>
            <article className="card card-p flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">약점 · 강점 지도</h3>
                <code className="font-mono text-sup text-ink-3">lib/weakness.ts</code>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                개인 기록만 사용합니다. 칸별 헛스윙률을 개인 평균 쪽으로 축소 추정(κ = 20)해 평균보다 높을 확률이 80% 이상이면 ‘헛스윙이 많은 칸’, 20% 이하이면 ‘적은 칸’으로 나눕니다. 코스 50 · 구종 100스윙, 헛스윙 · 맞힌 스윙 각 5스윙 이상부터 표시합니다.
              </p>
            </article>
          </div>
        </section>

        {/* 7. 사용자 기록 */}
        <section id="user" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="user-title">
          <SectionTitle
            id="user-title"
            title="사용자 기록"
            sub="영상 분석과 빠른 기록은 같은 형식(SessionRecord)을 씁니다. 기기에 먼저 저장하며, 클라우드 설정을 켜면 동기화합니다."
          />
          <figure className="card card-sm flex flex-col gap-2.5">
            <div className="card-inset overflow-x-auto p-3" role="region" aria-label="사용자 기록 저장과 동기화 흐름" tabIndex={0}>
              <svg
                viewBox="0 0 1000 170"
                className="block h-auto w-full min-w-[720px]"
                role="img"
                aria-label="영상 분석과 빠른 기록 입력이 SessionRecord 형식으로 IndexedDB에 먼저 저장되고, 익명 로그인을 켜면 Supabase video_sessions에 동기화되는 흐름"
              >
                <defs>
                  <marker id="user-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                    <path d="M0,0 L10,5 L0,10 z" fill="var(--text-tertiary)" />
                  </marker>
                </defs>
                <rect x="10" y="18" width="196" height="48" rx="8" fill="var(--bg-surface)" stroke="var(--border-strong)" />
                <text x="22" y="39" fill="var(--text-primary)" fontSize="12.5" fontWeight="700">영상 분석 /analyze</text>
                <text x="22" y="56" fill="var(--text-secondary)" fontSize="11.5">자세 추정 → 추정 지표</text>

                <rect x="10" y="84" width="196" height="48" rx="8" fill="var(--bg-surface)" stroke="var(--border-strong)" />
                <text x="22" y="105" fill="var(--text-primary)" fontSize="12.5" fontWeight="700">빠른 기록 /report</text>
                <text x="22" y="122" fill="var(--text-secondary)" fontSize="11.5">9분할 존 칸 · 결과 입력</text>

                <path d="M206,42 L266,74 M206,108 L266,76" stroke="var(--text-tertiary)" fill="none" strokeWidth="1.4" />

                <rect x="266" y="48" width="166" height="54" rx="8" fill="var(--bg-surface)" stroke="var(--border-strong)" />
                <text x="280" y="71" fill="var(--text-primary)" fontSize="12.5" fontWeight="700">SessionRecord</text>
                <text x="280" y="89" fill="var(--text-secondary)" fontSize="11.5">동작 1건 = 1행</text>

                <path d="M432,75 H476" stroke="var(--text-tertiary)" strokeWidth="1.4" markerEnd="url(#user-ah)" />

                <rect x="480" y="48" width="184" height="54" rx="8" fill="var(--bg-surface)" stroke="var(--ev-estimated-fg)" />
                <text x="494" y="71" fill="var(--text-primary)" fontSize="12.5" fontWeight="700">IndexedDB (기기)</text>
                <text x="494" y="89" fill="var(--text-secondary)" fontSize="11.5">먼저 저장 · 삭제 표시 유지</text>

                <path d="M664,75 H732" stroke="var(--text-tertiary)" strokeWidth="1.4" markerEnd="url(#user-ah)" />
                <text x="668" y="66" fill="var(--text-secondary)" fontSize="11">탭 간 잠금</text>

                <rect x="736" y="48" width="250" height="54" rx="8" fill="var(--bg-surface)" stroke="var(--ev-estimated-fg)" />
                <text x="750" y="71" fill="var(--text-primary)" fontSize="12.5" fontWeight="700">Supabase video_sessions</text>
                <text x="750" y="89" fill="var(--text-secondary)" fontSize="11.5">익명 계정 · 본인 행 전용 (RLS)</text>

                <path d="M572,102 V138 H420" stroke="var(--text-tertiary)" fill="none" strokeWidth="1.4" markerEnd="url(#user-ah)" />
                <text x="428" y="156" fill="var(--text-secondary)" fontSize="11.5">약점 지도 · 내 기록 · 기록 추이 · CSV 내보내기에서 기기 기록 조회</text>
              </svg>
            </div>
            <figcaption className="text-sup text-ink-3">
              영상 파일은 저장하지 않으며 추정 지표와 입력 결과(속도 · 칸 · 결과)만 남깁니다.
            </figcaption>
          </figure>

          <div className="grid grid-cols-2 gap-4 max-tablet:grid-cols-1">
            <article className="card card-p flex flex-col gap-2">
              <h3 className="text-h3 text-ink">클라우드 동기화 조건</h3>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                Supabase 익명 로그인을 켜면 클라우드에 저장합니다. 꺼져 있거나 연결에 실패하면 기기 기록만 유지합니다. ‘내 기록’을 열면 아직 보내지 못한 기록을 다시 보내고 같은 계정의 클라우드 기록을 동기화합니다.
              </p>
            </article>
            <article className="card card-p flex flex-col gap-2">
              <h3 className="text-h3 text-ink">표 구조 변경</h3>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                <code className="font-mono">0002_video_sessions.sql</code>로 영상 기록 테이블과 본인 전용 RLS를 만들었습니다. 이후 <code className="font-mono">0003_reps.sql</code>에서 출처(video · manual 등), 묶음 번호, 노린 칸을 더해 빠른 기록까지 테이블 하나로 합쳤습니다.
              </p>
            </article>
          </div>
        </section>

        {/* 8. 정합성 점검 */}
        <section id="check" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="check-title">
          <SectionTitle id="check-title" title="정합성 점검" sub="저장소 코드와 데이터 파일 대조 결과입니다." />
          <ul className="flex flex-col gap-2.5">
            {checks.map((c) => (
              <li key={c.title} className="card card-sm grid grid-cols-[64px_minmax(0,1fr)] items-start gap-3 max-tablet:grid-cols-1 max-tablet:gap-1.5">
                <Badge tone={c.status === "ok" ? "ok" : c.status === "diff" ? "out" : "brand"} className="justify-center">
                  {c.badge}
                </Badge>
                <div className="min-w-0">
                  <strong className="text-h4 text-ink">{c.title}</strong>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">{c.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* 9. 용어 사전 */}
        <section id="gloss" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="gloss-title">
          <SectionTitle id="gloss-title" title="용어 사전" />
          <dl className="card overflow-hidden divide-y divide-line">
            {GLOSSARY_ITEMS.map((g) => (
              <div key={g.term} className="grid grid-cols-[170px_minmax(0,1fr)] gap-3 px-4 py-3 max-tablet:grid-cols-1 max-tablet:gap-1">
                <dt className="text-h4 text-ink">{g.term}</dt>
                <dd className="text-[13.5px] leading-relaxed text-ink-2">{g.desc}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* 바닥 이동 카드 */}
        <section className="card card-p flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13.5px] text-ink-2">
              기준표 기준일 {OBP.built} · 출처 OpenBiomechanics Project (Driveline Baseball), CC BY-NC-SA 4.0.
            </p>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/guide" variant="secondary">
                ← 사용 안내
              </ButtonLink>
              <ButtonLink href="/explore" variant="primary">
                기록 찾기 →
              </ButtonLink>
            </div>
          </div>
          <p className="text-sup text-ink-3">
            기록 수 · 단계별 통과 · 리그 통과율은 <code className="font-mono">public/data/</code> 기준표, 동작 파일 열 수 · 이벤트 시각은 <code className="font-mono">public/samples/</code> 헤더에서 계산합니다.
          </p>
        </section>
      </Container>
    </main>
  );
}

function SectionTitle({ id, title, sub }: { id: string; title: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <h2 id={id} className="text-h2 text-ink">
        {title}
      </h2>
      {sub && <p className="mt-1 max-w-[74ch] text-[13.5px] leading-relaxed text-ink-2">{sub}</p>}
    </div>
  );
}

function KpiBox({
  label,
  value,
  sub,
  badge,
  className,
}: {
  label: string;
  value: string;
  sub: string;
  badge: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("card-inset flex flex-col gap-1 px-3.5 py-2.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sup text-ink-3">{label}</span>
        {badge}
      </div>
      <p className="font-mono text-h2 tabular-nums text-ink">{value}</p>
      <p className="text-[11px] text-ink-3">{sub}</p>
    </div>
  );
}

function ColumnStack({ name, counts }: { name: string; counts: number[] }) {
  const tot = counts.reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
        <strong className="font-semibold text-ink">{name}</strong>
        <span className="font-mono text-sup tabular-nums text-ink-2">총 {tot}열</span>
      </div>
      <div className="flex h-8 overflow-hidden rounded-el bg-raised" role="img" aria-label={`${name} 열 ${tot}개 구성`}>
        {counts.map((n, i) =>
          n > 0 ? (
            <div
              key={COL_GROUPS[i].label}
              title={`${COL_GROUPS[i].label} ${n}열`}
              style={{ width: `${(n / tot) * 100}%`, background: COL_GROUPS[i].color }}
              className="flex h-full items-center justify-center overflow-hidden font-mono text-[11px] font-bold text-on-brand whitespace-nowrap"
            >
              {n >= 6 ? n : ""}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}

function EventTimeline({ title, events }: { title: string; events: { label: string; ms: number }[] }) {
  const lo = -800;
  const hi = 100;
  const pos = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sup font-semibold text-ink-3">{title}</p>
      <div className="flex flex-col gap-1">
        {events.map((ev) => {
          const zero = ev.ms === 0;
          return (
            <div
              key={ev.label}
              className={cx("grid grid-cols-[88px_minmax(0,1fr)_76px] items-center gap-2 text-[12px]", zero ? "font-semibold text-ink" : "text-ink-2")}
            >
              <span className="truncate">{ev.label}</span>
              <span className="relative h-3.5" aria-hidden="true">
                <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line-strong" />
                <span className="absolute inset-y-0 w-px bg-brand" style={{ left: pos(0) }} />
                <span
                  className={cx("absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full", zero ? "bg-brand" : "bg-ink-3")}
                  style={{ left: pos(ev.ms) }}
                />
              </span>
              <span className="text-right font-mono tabular-nums text-ink-2">
                {ev.ms > 0 ? "+" : ""}
                {ev.ms.toLocaleString("ko-KR")} ms
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RunPill({ kind }: { kind: CellKind }) {
  if (kind === "srv") return <Badge tone="brand">서버</Badge>;
  if (kind === "brw") return <Badge>브라우저</Badge>;
  if (kind === "both") return <Badge tone="ok">서버 + 브라우저</Badge>;
  return <span className="text-ink-3">·</span>;
}

function FunnelGroup({ title, unit, f }: { title: string; unit: string; f: ReturnType<typeof chainFunnel> }) {
  const rows = [
    { label: "1 전체", value: f.total },
    { label: "2 골반 먼저", value: f.stage2 },
    { label: "3 몸통 먼저", value: f.stage3 },
  ];
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sup text-ink-3">
        <strong className="font-semibold text-ink">{title}</strong> · 3단계 통과 {pct(f.stage3, f.total)}%
      </p>
      <div className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[78px_minmax(0,1fr)_76px] items-center gap-2 text-[12.5px]">
            <span className="text-ink-2">{r.label}</span>
            <span className="h-5 overflow-hidden rounded-inner bg-raised">
              <span className="block h-full rounded-inner bg-brand" style={{ width: `${(r.value / Math.max(1, f.total)) * 100}%` }} />
            </span>
            <span className="text-right font-mono font-semibold tabular-nums text-ink">
              {fmtCount(r.value)}
              {unit}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
