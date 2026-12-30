"use client";

// 화면 요소별 데이터 계보: 화면 탭 선택 시 원재료 → 계산 → 화면 표시 3단계 표시

import { useState } from "react";
import type { Evidence } from "@/lib/glossary";
import { Badge, EvidenceBadge, cx } from "@/components/ui";

type ScreenKey = "home" | "explore" | "trial" | "patterns" | "analyze" | "report";
type SourceKind = Evidence | "내 기록";

type LineageRow = {
  source: string;
  kind: SourceKind;
  how: string;
  ui: string;
  visual: string;
};

type ScreenLineage = {
  key: ScreenKey;
  label: string;
  summary: string;
  rows: LineageRow[];
};

function buildScreens(total: number): ScreenLineage[] {
  const n = total.toLocaleString("ko-KR");
  return [
    {
      key: "home",
      label: "홈",
      summary: "3D 투구는 대표 투구 동작 파일 1건에서, 기록 수와 순서 어긋남 건수는 기준표에서 읽습니다.",
      rows: [
        { source: "관절 좌표 (대표 투구 1건)", kind: "실측", how: "스크롤한 만큼 투구 시점을 옮겨 3D 모델을 움직입니다.", ui: "첫 화면의 3D 투수", visual: "3D 애니메이션" },
        { source: "부위별 회전 속도 (대표 투구 1건)", kind: "계산", how: "최고 속도에 이른 시간순으로 정렬합니다(릴리스 = 0 ms).", ui: "골반 · 몸통 · 팔 · 손 이름과 ms", visual: "차례로 밝아지는 글자" },
        { source: "기준표: 대표 투구 구속", kind: "실측", how: "km/h와 mph 단위를 바꿉니다.", ui: "마지막 장면의 구속", visual: "큰 숫자" },
        { source: "기준표 전체 줄 수", kind: "계산", how: "투구 · 타격 기록 수를 집계합니다.", ui: `첫 문장의 ‘${n}건’`, visual: "문장 속 숫자" },
        { source: "기준표: 순서대로 여부", kind: "계산", how: "순서가 어긋난 투구 수를 집계합니다.", ui: "‘순서가 어긋난 곳 보기’ 설명", visual: "문장 속 숫자" },
      ],
    },
    {
      key: "explore",
      label: "기록 찾기",
      summary: `기준표 ${n}줄에 기록 목록 DB의 선수 번호를 합쳐 표를 만듭니다. 필터를 바꾸면 브라우저가 바로 걸러 보여 줍니다.`,
      rows: [
        { source: "기준표: 리그 · 투타 · 구속", kind: "계산", how: "고른 조건에 맞는 줄만 걸러 냅니다.", ui: "기록 목록 표 (페이지당 12줄)", visual: "정렬 표" },
        { source: "기록 목록 DB: 선수 번호", kind: "실측", how: "선수마다 최고 속도 기록 1건씩 고릅니다.", ui: "선수 수 카드, ‘선수당 1건’", visual: "숫자 + 리그 막대" },
        { source: "기준표: 구속 · 타구 속도", kind: "실측", how: "현재 필터에 해당하는 집단의 중앙값과 분포를 계산합니다.", ui: "구속 · 타구 속도 중앙값 카드", visual: "분포 막대" },
        { source: "기준표: 순서대로 여부", kind: "계산", how: "리그별 순서 일치율을 계산합니다.", ui: "순서 일치율 카드", visual: "리그별 막대" },
        { source: "기준표: 부위별 최고 속도 시각", kind: "계산", how: "손 최고 속도를 0 ms로 두고 부위별 시점을 점으로 표시합니다.", ui: "‘힘 전달 타임라인’ 열", visual: "점 4개 띠" },
        { source: "기준표: 골반 → 몸통 간격", kind: "계산", how: "음수이면 순서 어긋남으로 판정합니다.", ui: "간격 수치와 ‘순서 어긋남’ 표시", visual: "숫자 + 상태 표시" },
      ],
    },
    {
      key: "trial",
      label: "3D 동작 비교",
      summary: "3D와 회전 속도 그래프는 동작 파일 1건에서, 비교와 코칭은 기준표와 코칭 자료에서 읽습니다.",
      rows: [
        { source: "관절 좌표 (초당 360회) + C3D 마커", kind: "실측", how: "각 부위의 방향을 계산해 3D 모델을 움직입니다.", ui: "3D 선수 (유니폼 · 심플)", visual: "3D 애니메이션" },
        { source: "부위별 운동 에너지 (12개 부위)", kind: "추정", how: "운동 에너지가 늘어나는 속도를 부위별 최고값에 맞춰 0~1로 정규화하고 60 ms 동안 서서히 줄입니다.", ui: "힘 전달 모드의 색", visual: "힘 전달 색 (검붉음 → 노랑)" },
        { source: "관절 에너지 전달량 (투구만)", kind: "계산", how: "관절을 지나는 에너지 크기를 빛점 밝기로 바꿉니다.", ui: "힘 전달 모드 관절 빛점", visual: "관절 빛점" },
        { source: "부위별 운동 에너지", kind: "추정", how: "부위별 최고값 대비 비율로 바꿉니다.", ui: "운동 에너지 모드", visual: "파랑 → 노랑 → 빨강" },
        { source: "힘판 6개 값 (양발 × 3축)", kind: "실측", how: "축 부호를 보정하고, 작용점은 뒤꿈치에서 발끝 방향 70% 지점으로 추정합니다.", ui: "지면 반력 모드 발밑 화살표", visual: "초록 화살표" },
        { source: "관절 좌표", kind: "실측", how: "골반선 · 어깨선 회전 속도, 팔 각속도, 손 속도를 다시 계산합니다.", ui: "회전 속도 그래프, 부위별 최고 속도 시점", visual: "곡선 4개 + 최고점" },
        { source: "이벤트 시각 (레그킥 · 착지 · 릴리스 등)", kind: "실측", how: "기준 순간(릴리스 · 임팩트 = 0 ms)에 맞춰 정렬합니다.", ui: "재생 막대 눈금, 주요 장면", visual: "눈금 + 장면 칩" },
        { source: "기준표 + 비교군 (같은 리그 · 10 km/h 구간)", kind: "계산", how: "비교군의 10 · 25 · 75 · 90% 분위수를 계산합니다.", ui: "핵심 지표 7개 분포 요약 · 기준 위치", visual: "기준 범위 막대" },
        { source: "코칭 자료: 지표 78~83개 · 통과 여부", kind: "계산", how: "해당 선수의 기록을 뺀 분포로 백분위를 계산하고, 반복 오차(MDC95)보다 작은 차이는 중간으로 분류합니다.", ui: "강점 · 약점 탭, 전체 지표", visual: "카드 · 표 · 막대" },
        { source: "코칭 자료: 빠른 집단 곡선 띠", kind: "계산", how: "구간별 길이를 맞춘 뒤 이 기록의 곡선을 겹쳐 보여 줍니다.", ui: "구간 곡선 탭", visual: "곡선 + 평균 ± SD 띠" },
        { source: "코칭 자료: 비슷한 선수", kind: "계산", how: "체격과 동작이 비슷하면서 평균 결과가 빠른 선수 3명을 고릅니다.", ui: "비슷한 선수 탭", visual: "목록 + 기록 열기" },
        { source: "배트 지표 (타격만)", kind: "실측", how: "센서 배트 속도(실측)와 마커 어택 앵글(계산)을 같은 리그 분포와 비교합니다.", ui: "배트 지표 패널", visual: "기준 범위 막대" },
      ],
    },
    {
      key: "patterns",
      label: "힘 전달 패턴",
      summary: "서버가 기준표 전체를 한 번 집계해 브라우저에는 결과만 보냅니다.",
      rows: [
        { source: "기준표: 골반 → 몸통 · 몸통 → 팔 간격", kind: "계산", how: "앞 단계 순서를 지킨 기록만 다음 단계로 집계합니다.", ui: "단계별 통과 현황", visual: "3단계 통과 막대" },
        { source: "기준표: 순서가 어긋난 기록", kind: "계산", how: "가장 많이 어긋나는 단계와 구간을 계산합니다.", ui: "오른쪽 요약과 ‘어긋난 동작’ 버튼", visual: "요약 카드 + 이동 링크" },
        { source: "기준표: 리그 × 속도 구간", kind: "계산", how: "칸마다 순서 일치율 · 간격 · 최대 분리각 · 어택 앵글(타격)의 중앙값을 계산합니다. 5건 미만인 칸은 숨깁니다.", ui: "리그 × 구속대 히트맵", visual: "색상 격자" },
        { source: "기준표 전체", kind: "계산", how: "엑셀 수식이 실행되지 않도록 값 앞에 보호 문자를 붙입니다.", ui: "CSV 내보내기", visual: "CSV 파일" },
      ],
    },
    {
      key: "analyze",
      label: "영상 분석 (시험 버전)",
      summary: "기기 안에서 영상을 분석하고 측정 선수와 같은 코드로 타이밍을 계산합니다.",
      rows: [
        { source: "내 영상 (스마트폰 측면)", kind: "내 기록", how: "MediaPipe로 프레임마다 관절 33개의 위치를 추정합니다.", ui: "장면 확인 화면의 관절 선", visual: "영상 위 골격 선" },
        { source: "추정한 관절 위치", kind: "추정", how: "측정 선수와 같은 코드로 앞발 착지와 회전 순서를 계산합니다.", ui: "타이밍 진단, 동작 순서 타임라인", visual: "판정 카드 + 점 띠" },
        { source: "기준표 (측정 선수 분포)", kind: "계산", how: "검증된 타이밍 지표를 측정 선수의 10~90% 범위와 비교합니다.", ui: "측정 선수 분포와 비교", visual: "기준 범위 막대" },
        { source: "기준표의 타이밍 값", kind: "계산", how: "검증된 시간 값이 가장 가까운 측정 기록 3건을 고릅니다.", ui: "비슷한 측정 선수", visual: "카드 + 3D 이동" },
        { source: "코칭 자료: 영상 지표 신뢰 기준", kind: "계산", how: "연관성 검증과 영상 오차 기준을 모두 통과한 지표만 코칭에 씁니다. 지금은 한계 안내와 탐색 링크를 함께 표시합니다.", ui: "영상 코칭 포인트", visual: "안내 카드" },
        { source: "진단 결과 + 입력한 결과 속도", kind: "내 기록", how: "기기에 먼저 저장하고, 클라우드 설정을 켜면 익명 계정 공간에 동기화합니다.", ui: "내 기록 목록, 기록 추이, CSV 내보내기", visual: "표 + 추세 그래프" },
      ],
    },
    {
      key: "report",
      label: "빠른 기록 · 약점 지도",
      summary: "측정 선수 데이터는 쓰지 않고 개인 기록만으로 헛스윙 지도와 제구 지도를 만듭니다.",
      rows: [
        { source: "입력한 코스 + 결과", kind: "내 기록", how: "투구 1구마다 한 줄씩 바로 저장합니다.", ui: "9분할 존 빠른 기록 (칸 숫자 · 오늘 개수)", visual: "9칸 격자 패드" },
        { source: "개인 헛스윙 기록 (존 안 스윙)", kind: "내 기록", how: "칸별 헛스윙률을 평균 쪽으로 축소 추정(κ = 20)하고, 확률 80% 이상 · 20% 이하 기준으로 판정합니다.", ui: "내 약점 · 강점 지도 (헛스윙 많은 · 적은 칸)", visual: "9칸 · 구종 지도" },
        { source: "투수: 노린 칸 + 들어간 칸", kind: "내 기록", how: "노린 칸마다 적중률과 평균 오차 거리(칸)를 계산합니다. 10구 이상 쌓인 칸에 색을 표시합니다.", ui: "내 제구 지도", visual: "9칸 제구 격자" },
      ],
    },
  ];
}

const SOURCE_BORDER: Record<SourceKind, string> = {
  실측: "border-l-[3px] border-l-ev-measured",
  계산: "border-l-[3px] border-l-ev-calculated",
  추정: "border-l-[3px] border-l-ev-estimated",
  "내 기록": "border-l-[3px] [border-left-style:dashed] border-l-gold",
};

export default function ElementMap({ total }: { total: number }) {
  const screens = buildScreens(total);
  const [active, setActive] = useState<ScreenKey>("trial");
  const cur = screens.find((s) => s.key === active) ?? screens[2];

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="화면별 데이터 요소 선택" className="flex flex-wrap gap-1.5">
        {screens.map((s) => {
          const on = s.key === active;
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              id={`el-tab-${s.key}`}
              aria-selected={on}
              aria-controls="el-panel"
              onClick={() => setActive(s.key)}
              className={cx(
                "chip transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.97]",
                on && "border-brand bg-brand-subtle font-semibold text-on-brand",
              )}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <div id="el-panel" role="tabpanel" aria-labelledby={`el-tab-${cur.key}`} className="flex flex-col gap-3">
        <p className="text-[13px] leading-relaxed text-ink-2">{cur.summary}</p>

        <div className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1.15fr)_28px_minmax(0,1fr)] items-center px-1 text-sup font-semibold text-ink-3 max-tablet:hidden" aria-hidden="true">
          <span>데이터</span>
          <span />
          <span>계산 방식</span>
          <span />
          <span>화면 표시</span>
        </div>

        <ul className="flex flex-col gap-2">
          {cur.rows.map((r) => (
            <li
              key={`${cur.key}-${r.source}-${r.ui}`}
              className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1.15fr)_28px_minmax(0,1fr)] items-stretch max-tablet:grid-cols-1"
            >
              <div className={cx("card-inset flex flex-col justify-between gap-1.5 px-3.5 py-2.5", SOURCE_BORDER[r.kind])}>
                <span className="text-h4 text-ink">{r.source}</span>
                <div>{r.kind === "내 기록" ? <Badge>내 기록</Badge> : <EvidenceBadge kind={r.kind} />}</div>
              </div>
              <span className="flex items-center justify-center text-ink-3 max-tablet:h-5 max-tablet:rotate-90" aria-hidden="true">
                →
              </span>
              <div className="card-inset flex items-center px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-2">{r.how}</div>
              <span className="flex items-center justify-center text-ink-3 max-tablet:h-5 max-tablet:rotate-90" aria-hidden="true">
                →
              </span>
              <div className="card-inset flex flex-col justify-between gap-1.5 border-brand-border/60 px-3.5 py-2.5">
                <span className="text-h4 text-ink">{r.ui}</span>
                <div>
                  <Badge tone="brand">{r.visual}</Badge>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
