"use client";

// /method 전체 아키텍처 그림: 화면 선택 시 해당 화면이 실제로 읽는 데이터 경로만 강조

import { useState } from "react";
import { Chip } from "@/components/ui";

type ScreenId = "all" | "home" | "explore" | "trial" | "patterns" | "analyze" | "report";

const SCREEN_TABS: { id: ScreenId; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "home", label: "개요 /" },
  { id: "explore", label: "동작 탐색" },
  { id: "trial", label: "동작 비교 · 3D" },
  { id: "patterns", label: "연쇄 패턴" },
  { id: "analyze", label: "영상 진단" },
  { id: "report", label: "빠른 기록" },
];

const ACTIVE_NODES: Record<Exclude<ScreenId, "all">, string[]> = {
  home: ["src", "build", "upload", "storage", "chainref", "poiref", "ref", "obp", "srv", "pages"],
  explore: ["src", "build", "upload", "storage", "chainref", "poiref", "ref", "pg", "catalog", "obp", "srv", "pages", "bcalc"],
  trial: ["src", "build", "upload", "storage", "chainref", "poiref", "coach", "ref", "coachjson", "assets", "static", "pg", "catalog", "obp", "srv", "pages", "bcalc"],
  patterns: ["src", "build", "upload", "storage", "chainref", "poiref", "ref", "obp", "srv", "pages", "bcalc"],
  analyze: ["src", "build", "upload", "storage", "chainref", "coach", "ref", "coachjson", "assets", "static", "obp", "srv", "pages", "bcalc", "idb", "vs"],
  report: ["pages", "bcalc", "idb", "vs"],
};

function notesFor(total: number): Record<ScreenId, string> {
  const n = total.toLocaleString("ko-KR");
  return {
    all: "전체 경로를 보고 있어요. 위에서 화면을 고르면 그 화면이 실제로 읽는 데이터 경로만 남아요.",
    home: "개요(/)는 기준표 두 개(chain-ref · bat-ref)만 써요. 서버가 퍼널 · 대표 투구 비교군 · 기준일을 계산해 HTML로 보내요.",
    explore: "동작 탐색(/explore)은 기준표 줄에 Postgres 목록의 선수 번호를 붙여 표를 만들어요. 필터 · 정렬 · 페이지 상태가 주소에 남고 브라우저가 즉시 걸러요.",
    trial: "동작 비교(/trial/[id])는 가장 많은 데이터를 써요. 서버가 비교군과 핵심 지표 통계를 만들고, 브라우저가 Storage 동작 파일 · 코칭 자료 · 3D 모델을 직접 받아요. Storage에 연결되지 않으면 앱 내장 샘플을 열어요.",
    patterns: `연쇄 패턴(/patterns)은 서버가 기준표 ${n}줄을 한 번 집계해요. 브라우저에는 집계 결과만 보내고 원본 줄은 보내지 않아요. CSV도 같은 기준표에서 만들어요.`,
    analyze: "영상 진단(/analyze · 개발 중)은 영상을 기기 밖으로 보내지 않아요. 브라우저가 MediaPipe로 자세를 추정하고, chain-ref.json과 코칭 자료의 영상 신뢰 기준으로 비교해요. 결과는 이 기기에 먼저 저장해요.",
    report: "빠른 기록(/report)은 측정 데이터를 쓰지 않아요. 내 기록만으로 약점 · 강점 지도와 제구 지도를 계산해요.",
  };
}

type EdgeDef = { a: string; b: string; d: string; label?: { x: number; y: number; text: string } };

const EDGES: EdgeDef[] = [
  { a: "src", b: "build", d: "M186,89 H222", label: { x: 190, y: 82, text: "받기" } },
  { a: "src", b: "poiref", d: "M186,320 H222" },
  { a: "src", b: "coach", d: "M186,416 H222" },
  { a: "build", b: "upload", d: "M326,128 V138" },
  { a: "build", b: "storage", d: "M426,89 H462" },
  { a: "upload", b: "pg", d: "M426,170 H462" },
  { a: "storage", b: "chainref", d: "M466,120 L430,226" },
  { a: "chainref", b: "ref", d: "M426,252 H462" },
  { a: "poiref", b: "ref", d: "M426,316 L462,270" },
  { a: "coach", b: "coachjson", d: "M426,410 L462,340" },
  { a: "pg", b: "catalog", d: "M686,170 H722", label: { x: 690, y: 164, text: "REST" } },
  { a: "ref", b: "obp", d: "M694,245 H722" },
  { a: "obp", b: "srv", d: "M826,278 V288" },
  { a: "catalog", b: "srv", d: "M926,170 H944 V330 H930" },
  { a: "srv", b: "pages", d: "M926,370 L962,236", label: { x: 852, y: 420, text: "서버 렌더 HTML" } },
  { a: "storage", b: "bcalc", d: "M686,70 H956 V300 H962", label: { x: 736, y: 63, text: "동작 파일 직접 fetch (공개 URL)" } },
  { a: "static", b: "bcalc", d: "M694,452 H1075 V414", label: { x: 736, y: 445, text: "정적 파일 fetch: 코칭 자료 · chain-ref · 모델" } },
  { a: "pages", b: "bcalc", d: "M1075,250 V266" },
  { a: "bcalc", b: "idb", d: "M1140,410 V516", label: { x: 1146, y: 470, text: "저장" } },
  { a: "idb", b: "vs", d: "M966,555 H690", label: { x: 716, y: 548, text: "익명 로그인 뒤 upsert (설정 시)" } },
];

export default function TechArchDiagram({ total }: { total: number }) {
  const [selected, setSelected] = useState<ScreenId>("all");
  const focused = selected !== "all";
  const onSet = focused ? new Set(ACTIVE_NODES[selected]) : null;
  const nodeOn = (id: string) => !onSet || onSet.has(id);
  const edgeOn = (a: string, b: string) => !!onSet && onSet.has(a) && onSet.has(b);
  const staticFrameOn = !onSet || onSet.has("ref") || onSet.has("coachjson") || onSet.has("assets") || onSet.has("static");

  const boxProps = (id: string, user?: boolean) => {
    const on = nodeOn(id);
    const active = focused && on;
    return {
      opacity: on ? 1 : 0.16,
      stroke: active ? "var(--brand-primary)" : user ? "var(--ev-estimated-fg)" : "var(--border-strong)",
      strokeWidth: active ? 2 : 1.2,
    };
  };

  const nText = total.toLocaleString("ko-KR");
  const fileCount = (total * 2).toLocaleString("ko-KR");

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="경로 강조 화면 선택" className="flex flex-wrap gap-1.5">
        {SCREEN_TABS.map((t) => (
          <Chip key={t.id} neutral={t.id === "all"} pressed={selected === t.id} onClick={() => setSelected(t.id)}>
            {t.label}
          </Chip>
        ))}
      </div>

      <figure className="flex flex-col gap-2.5">
        <div
          className="card-inset overflow-x-auto p-3"
          role="region"
          aria-label="원천 데이터에서 서버와 브라우저 화면까지 이어지는 전체 아키텍처"
          tabIndex={0}
        >
          <svg
            viewBox="0 0 1200 610"
            className="block h-auto w-full min-w-[900px]"
            role="img"
            aria-label="원천 데이터가 로컬 전처리를 거쳐 Supabase와 앱 저장소에 보관되고, 서버와 브라우저가 이를 읽어 화면을 구성하는 흐름. 사용자 기록은 브라우저에서 기기 저장소와 Supabase로 동기화됨."
          >
            <defs>
              <marker id="arch-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
              </marker>
            </defs>

            <text x="16" y="30" fill="var(--text-tertiary)" fontSize="12" fontWeight="700">원천 (공개 데이터)</text>
            <text x="226" y="30" fill="var(--text-tertiary)" fontSize="12" fontWeight="700">로컬 전처리 · Mac (배포 제외)</text>
            <text x="466" y="30" fill="var(--text-tertiary)" fontSize="12" fontWeight="700">저장소</text>
            <text x="726" y="30" fill="var(--text-tertiary)" fontSize="12" fontWeight="700">Vercel 서버 · Next.js 16</text>
            <text x="966" y="30" fill="var(--text-tertiary)" fontSize="12" fontWeight="700">브라우저</text>

            <g opacity={staticFrameOn ? 1 : 0.16} className="transition-opacity duration-200">
              <rect x="458" y="204" width="236" height="262" rx="10" fill="none" stroke="var(--border-default)" strokeDasharray="5 4" />
              <text x="470" y="458" fill="var(--text-secondary)" fontSize="11" fontWeight="700">git public/ · Vercel 정적 파일</text>
            </g>

            {/* 원천 */}
            <g opacity={boxProps("src").opacity} className="transition-opacity duration-200">
              <rect x="16" y="50" width="170" height="420" rx="10" fill="var(--bg-surface)" stroke={boxProps("src").stroke} strokeWidth={boxProps("src").strokeWidth} />
              <text x="28" y="74" fill="var(--text-primary)" fontSize="13" fontWeight="700">OpenBiomechanics</text>
              <text x="28" y="92" fill="var(--text-secondary)" fontSize="11.5">dataset-v1 · Driveline</text>
              <text x="28" y="108" fill="var(--text-secondary)" fontSize="11.5">CC BY-NC-SA 4.0</text>
              <text x="28" y="140" fill="var(--text-primary)" fontSize="13" fontWeight="700">전체 신호 CSV</text>
              <text x="28" y="158" fill="var(--text-secondary)" fontSize="11.5">360 Hz 관절 좌표</text>
              <text x="28" y="174" fill="var(--text-secondary)" fontSize="11.5">힘판 (양발)</text>
              <text x="28" y="190" fill="var(--text-secondary)" fontSize="11.5">관절 각도 · 각속도</text>
              <text x="28" y="206" fill="var(--text-secondary)" fontSize="11.5">에너지 흐름 (투구만)</text>
              <text x="28" y="240" fill="var(--text-primary)" fontSize="13" fontWeight="700">C3D 원시 마커</text>
              <text x="28" y="258" fill="var(--text-secondary)" fontSize="11.5">머리 · 손 · 발 28개</text>
              <text x="28" y="292" fill="var(--text-primary)" fontSize="13" fontWeight="700">POI 지표</text>
              <text x="28" y="310" fill="var(--text-secondary)" fontSize="11.5">투구 81열 · 타격 127열</text>
              <text x="28" y="344" fill="var(--text-primary)" fontSize="13" fontWeight="700">metadata</text>
              <text x="28" y="362" fill="var(--text-secondary)" fontSize="11.5">리그 · 키 · 몸무게</text>
              <text x="28" y="396" fill="var(--text-primary)" fontSize="13" fontWeight="700">HitTrax (타격)</text>
              <text x="28" y="414" fill="var(--text-secondary)" fontSize="11.5">타구 속도 · 발사각</text>
              <text x="28" y="446" fill="var(--text-secondary)" fontSize="11.5">GitHub 릴리스에서</text>
              <text x="28" y="462" fill="var(--text-secondary)" fontSize="11.5">download.sh로 내려받음</text>
            </g>

            {/* 로컬 전처리 */}
            <g opacity={boxProps("build").opacity} className="transition-opacity duration-200">
              <rect x="226" y="50" width="200" height="78" rx="10" fill="var(--bg-surface)" stroke={boxProps("build").stroke} strokeWidth={boxProps("build").strokeWidth} />
              <text x="238" y="70" fill="var(--text-primary)" fontSize="13" fontWeight="700">build.py</text>
              <text x="238" y="86" fill="var(--text-secondary)" fontSize="11.5">시행마다 표 하나로 결합</text>
              <text x="238" y="102" fill="var(--text-secondary)" fontSize="11.5">좌표 · 힘 · 에너지 · 마커</text>
              <text x="238" y="118" fill="var(--text-secondary)" fontSize="11.5">힘 부호 보정, 0 ms 맞춤</text>
            </g>
            <g opacity={boxProps("upload").opacity} className="transition-opacity duration-200">
              <rect x="226" y="142" width="200" height="56" rx="10" fill="var(--bg-surface)" stroke={boxProps("upload").stroke} strokeWidth={boxProps("upload").strokeWidth} />
              <text x="238" y="164" fill="var(--text-primary)" fontSize="13" fontWeight="700">upload.py</text>
              <text x="238" y="184" fill="var(--text-secondary)" fontSize="11.5">service_role 키 (로컬 전용)</text>
            </g>
            <g opacity={boxProps("chainref").opacity} className="transition-opacity duration-200">
              <rect x="226" y="212" width="200" height="66" rx="10" fill="var(--bg-surface)" stroke={boxProps("chainref").stroke} strokeWidth={boxProps("chainref").strokeWidth} />
              <text x="238" y="234" fill="var(--text-primary)" fontSize="13" fontWeight="700">chain-ref.ts (Node)</text>
              <text x="238" y="252" fill="var(--text-secondary)" fontSize="11.5">Storage {nText}건을 읽어</text>
              <text x="238" y="268" fill="var(--text-secondary)" fontSize="11.5">lib/chain.ts로 계산</text>
            </g>
            <g opacity={boxProps("poiref").opacity} className="transition-opacity duration-200">
              <rect x="226" y="292" width="200" height="56" rx="10" fill="var(--bg-surface)" stroke={boxProps("poiref").stroke} strokeWidth={boxProps("poiref").strokeWidth} />
              <text x="238" y="314" fill="var(--text-primary)" fontSize="13" fontWeight="700">poi_ref.py</text>
              <text x="238" y="334" fill="var(--text-secondary)" fontSize="11.5">POI 배트 지표 추출</text>
            </g>
            <g opacity={boxProps("coach").opacity} className="transition-opacity duration-200">
              <rect x="226" y="362" width="200" height="108" rx="10" fill="var(--bg-surface)" stroke={boxProps("coach").stroke} strokeWidth={boxProps("coach").strokeWidth} />
              <text x="238" y="384" fill="var(--text-primary)" fontSize="13" fontWeight="700">coach/ 분석</text>
              <text x="238" y="402" fill="var(--text-secondary)" fontSize="11.5">features → catalog</text>
              <text x="238" y="418" fill="var(--text-secondary)" fontSize="11.5">→ curves → analyze</text>
              <text x="238" y="434" fill="var(--text-secondary)" fontSize="11.5">→ export.py</text>
              <text x="238" y="458" fill="var(--text-secondary)" fontSize="11.5">사전 등록 PREREG.md</text>
            </g>

            {/* 저장소 */}
            <g opacity={boxProps("storage").opacity} className="transition-opacity duration-200">
              <rect x="466" y="50" width="220" height="78" rx="10" fill="var(--bg-surface)" stroke={boxProps("storage").stroke} strokeWidth={boxProps("storage").strokeWidth} />
              <text x="478" y="70" fill="var(--text-primary)" fontSize="13" fontWeight="700">Supabase Storage</text>
              <text x="478" y="86" fill="var(--text-secondary)" fontSize="11.5">trials/&#123;동작&#125;/&#123;id&#125;.bin · .json</text>
              <text x="478" y="102" fill="var(--text-secondary)" fontSize="11.5">{fileCount}파일 · 약 221 MB</text>
              <text x="478" y="118" fill="var(--text-secondary)" fontSize="11.5">공개 읽기 버킷</text>
            </g>
            <g opacity={boxProps("pg").opacity} className="transition-opacity duration-200">
              <rect x="466" y="142" width="220" height="56" rx="10" fill="var(--bg-surface)" stroke={boxProps("pg").stroke} strokeWidth={boxProps("pg").strokeWidth} />
              <text x="478" y="164" fill="var(--text-primary)" fontSize="13" fontWeight="700">Postgres athletes · trials</text>
              <text x="478" y="184" fill="var(--text-secondary)" fontSize="11.5">198명 · {nText}행 (공개 읽기)</text>
            </g>
            <g opacity={boxProps("ref").opacity} className="transition-opacity duration-200">
              <rect x="466" y="212" width="220" height="66" rx="10" fill="var(--bg-surface)" stroke={boxProps("ref").stroke} strokeWidth={boxProps("ref").strokeWidth} />
              <text x="478" y="234" fill="var(--text-primary)" fontSize="13" fontWeight="700">기준표</text>
              <text x="478" y="252" fill="var(--text-secondary)" fontSize="11.5">chain-ref.json 318 KB</text>
              <text x="478" y="268" fill="var(--text-secondary)" fontSize="11.5">bat-ref.json 86 KB</text>
            </g>
            <g opacity={boxProps("coachjson").opacity} className="transition-opacity duration-200">
              <rect x="466" y="292" width="220" height="70" rx="10" fill="var(--bg-surface)" stroke={boxProps("coachjson").stroke} strokeWidth={boxProps("coachjson").strokeWidth} />
              <text x="478" y="314" fill="var(--text-primary)" fontSize="13" fontWeight="700">코칭 자료 coach/</text>
              <text x="478" y="332" fill="var(--text-secondary)" fontSize="11.5">pitch.json 1.4 MB</text>
              <text x="478" y="348" fill="var(--text-secondary)" fontSize="11.5">swing.json 1.7 MB</text>
            </g>
            <g opacity={boxProps("assets").opacity} className="transition-opacity duration-200">
              <rect x="466" y="374" width="220" height="62" rx="10" fill="var(--bg-surface)" stroke={boxProps("assets").stroke} strokeWidth={boxProps("assets").strokeWidth} />
              <text x="478" y="396" fill="var(--text-primary)" fontSize="13" fontWeight="700">샘플 2건 · 모델 파일</text>
              <text x="478" y="414" fill="var(--text-secondary)" fontSize="11.5">3D 몸 glb · MediaPipe</text>
              <text x="478" y="430" fill="var(--text-secondary)" fontSize="11.5">MotionBERT 44 MB</text>
            </g>
            <g opacity={boxProps("vs", true).opacity} className="transition-opacity duration-200">
              <rect x="466" y="520" width="220" height="70" rx="10" fill="var(--bg-surface)" stroke={boxProps("vs", true).stroke} strokeWidth={boxProps("vs", true).strokeWidth} />
              <text x="478" y="542" fill="var(--text-primary)" fontSize="13" fontWeight="700">Postgres video_sessions</text>
              <text x="478" y="560" fill="var(--text-secondary)" fontSize="11.5">동작 1번 = 1행 (영상 · 빠른 기록)</text>
              <text x="478" y="576" fill="var(--text-secondary)" fontSize="11.5">본인 행만 읽고 씀 (RLS)</text>
            </g>

            {/* Vercel 서버 */}
            <g opacity={boxProps("catalog").opacity} className="transition-opacity duration-200">
              <rect x="726" y="142" width="200" height="56" rx="10" fill="var(--bg-surface)" stroke={boxProps("catalog").stroke} strokeWidth={boxProps("catalog").strokeWidth} />
              <text x="738" y="164" fill="var(--text-primary)" fontSize="13" fontWeight="700">getCatalog()</text>
              <text x="738" y="184" fill="var(--text-secondary)" fontSize="11.5">REST 조회 · 1시간 캐시</text>
            </g>
            <g opacity={boxProps("obp").opacity} className="transition-opacity duration-200">
              <rect x="726" y="212" width="200" height="66" rx="10" fill="var(--bg-surface)" stroke={boxProps("obp").stroke} strokeWidth={boxProps("obp").strokeWidth} />
              <text x="738" y="234" fill="var(--text-primary)" fontSize="13" fontWeight="700">lib/obp-data.ts</text>
              <text x="738" y="252" fill="var(--text-secondary)" fontSize="11.5">기준표를 서버 번들에만 포함</text>
              <text x="738" y="268" fill="var(--text-secondary)" fontSize="11.5">(브라우저 전송 없음)</text>
            </g>
            <g opacity={boxProps("srv").opacity} className="transition-opacity duration-200">
              <rect x="726" y="292" width="200" height="110" rx="10" fill="var(--bg-surface)" stroke={boxProps("srv").stroke} strokeWidth={boxProps("srv").strokeWidth} />
              <text x="738" y="314" fill="var(--text-primary)" fontSize="13" fontWeight="700">서버 계산</text>
              <text x="738" y="334" fill="var(--text-secondary)" fontSize="11.5">개요 숫자 · 퍼널</text>
              <text x="738" y="350" fill="var(--text-secondary)" fontSize="11.5">탐색 표 줄 · 비교군</text>
              <text x="738" y="366" fill="var(--text-secondary)" fontSize="11.5">연쇄 패턴 열지도</text>
              <text x="738" y="382" fill="var(--text-secondary)" fontSize="11.5">CSV 내려받기</text>
            </g>

            {/* 브라우저 */}
            <g opacity={boxProps("pages").opacity} className="transition-opacity duration-200">
              <rect x="966" y="50" width="218" height="200" rx="10" fill="var(--bg-surface)" stroke={boxProps("pages").stroke} strokeWidth={boxProps("pages").strokeWidth} />
              <text x="978" y="72" fill="var(--text-primary)" fontSize="13" fontWeight="700">화면 6개</text>
              <text x="978" y="96" fill="var(--text-secondary)" fontSize="11.5">/ 개요</text>
              <text x="978" y="120" fill="var(--text-secondary)" fontSize="11.5">/explore 동작 탐색</text>
              <text x="978" y="144" fill="var(--text-secondary)" fontSize="11.5">/trial/[id] 동작 비교 · 3D</text>
              <text x="978" y="168" fill="var(--text-secondary)" fontSize="11.5">/patterns 연쇄 패턴 분석</text>
              <text x="978" y="192" fill="var(--text-secondary)" fontSize="11.5">/analyze 영상 진단 (개발 중)</text>
              <text x="978" y="216" fill="var(--text-secondary)" fontSize="11.5">/report 빠른 기록 · 약점 지도</text>
            </g>
            <g opacity={boxProps("bcalc").opacity} className="transition-opacity duration-200">
              <rect x="966" y="270" width="218" height="140" rx="10" fill="var(--bg-surface)" stroke={boxProps("bcalc").stroke} strokeWidth={boxProps("bcalc").strokeWidth} />
              <text x="978" y="292" fill="var(--text-primary)" fontSize="13" fontWeight="700">브라우저 계산</text>
              <text x="978" y="312" fill="var(--text-secondary)" fontSize="11.5">동작 파일 → 3D 몸 구동</text>
              <text x="978" y="330" fill="var(--text-secondary)" fontSize="11.5">체인 · 힘 전달 열 · 지면 반력</text>
              <text x="978" y="348" fill="var(--text-secondary)" fontSize="11.5">코칭 패널 (백분위 · 곡선)</text>
              <text x="978" y="366" fill="var(--text-secondary)" fontSize="11.5">영상 자세 추정 (기기 안)</text>
              <text x="978" y="384" fill="var(--text-secondary)" fontSize="11.5">약점 지도 · 제구 지도 계산</text>
            </g>
            <g opacity={boxProps("idb", true).opacity} className="transition-opacity duration-200">
              <rect x="966" y="520" width="218" height="70" rx="10" fill="var(--bg-surface)" stroke={boxProps("idb", true).stroke} strokeWidth={boxProps("idb", true).strokeWidth} />
              <text x="978" y="542" fill="var(--text-primary)" fontSize="13" fontWeight="700">IndexedDB (이 기기)</text>
              <text x="978" y="560" fill="var(--text-secondary)" fontSize="11.5">기록을 먼저 여기 저장</text>
              <text x="978" y="576" fill="var(--text-secondary)" fontSize="11.5">영상 파일 미저장</text>
            </g>

            {/* 화살표 */}
            {EDGES.map((e) => {
              const on = edgeOn(e.a, e.b);
              const color = on ? "var(--brand-primary)" : "var(--text-tertiary)";
              return (
                <g
                  key={`${e.a}-${e.b}`}
                  style={{ color }}
                  opacity={focused ? (on ? 1 : 0.14) : 0.72}
                  className="transition-opacity duration-200"
                >
                  <path d={e.d} fill="none" stroke="currentColor" strokeWidth={on ? 2 : 1.4} markerEnd="url(#arch-ah)" />
                  {e.label && (
                    <text x={e.label.x} y={e.label.y} fill={on ? "var(--text-primary)" : "var(--text-secondary)"} fontSize="11">
                      {e.label.text}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
        <figcaption className="text-sup text-ink-3">
          빌드 때 기준표(chain-ref · bat-ref)는 서버 번들에 포함되고, 코칭 자료와 모델은 같은 public/ 경로에서 브라우저가 직접 받아요.
        </figcaption>
      </figure>

      <p className="card card-sm min-h-[56px] text-[13px] leading-relaxed text-ink-2" aria-live="polite">
        {notesFor(total)[selected]}
      </p>
    </div>
  );
}
