// 촬영 가이드: 영상 분석 정확도에 직결되는 촬영 조건과 휴대폰 설정 안내
// 영상 고르기 옆(좁은 칸)과 분석 설정 아래(넓은 칸, wide)에 같은 내용을 배치만 바꿔 보여 줌

import { Badge, Card, cx } from "./ui";

const RULES: { title: string; body: string; must?: boolean }[] = [
  {
    title: "가슴 쪽 옆면 촬영",
    body: "투수–포수 선과 직각으로 찍어요. 우투 · 우타는 1루 쪽, 좌투 · 좌타는 3루 쪽에 서요.",
    must: true,
  },
  {
    title: "전신과 발끝까지 담기",
    body: "머리부터 발끝까지 화면에 들어와야 해요. 3~5 m 떨어져 찍고, 팔로스루 때도 손이 잘리지 않게 맞춰요.",
    must: true,
  },
  {
    title: "카메라 고정",
    body: "삼각대에 고정하거나 벽에 기대어 허리 높이에서 찍어요. 줌과 손떨림은 정확도를 낮춰요.",
    must: true,
  },
  {
    title: "슬로모션 (120~240fps)",
    body: "일반 30fps(초당 프레임 수)는 프레임 간격이 33 ms라 손과 팔이 번져요. 아래 휴대폰 설정대로 슬로모션으로 찍어요.",
  },
  {
    title: "밝은 곳, 한 명만",
    body: "역광을 피해요. 다른 사람이 함께 찍히면 엉뚱한 사람을 따라갈 수 있어요.",
  },
  {
    title: "동작 1회, 빈 스윙 가능",
    body: "준비 자세부터 팔로스루까지 한 번만 담아요. 배트와 공이 없어도 되고, 동작 구간은 자동으로 찾아요.",
  },
];

export default function CaptureGuide({ wide = false }: { wide?: boolean }) {
  return (
    <Card as="aside" pad="p" className="flex flex-col gap-4" aria-labelledby="capture-guide-title">
      <div>
        <h2 id="capture-guide-title" className="text-h3 text-ink">
          촬영 가이드
        </h2>
        <p className="mt-1 text-sup text-ink-3">필수 세 가지를 맞추면 결과가 가장 정확해요.</p>
      </div>
      <div className={cx("grid gap-4", wide && "tablet:grid-cols-[240px_minmax(0,1fr)]")}>
        <TopView />
        <ol className={cx("grid gap-2", wide && "desktop:grid-cols-2")}>
          {RULES.map((r, i) => (
            <li key={r.title} className="card-inset flex gap-3 p-3">
              <span
                className={cx(
                  "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold",
                  r.must ? "bg-gold/15 text-gold ring-1 ring-inset ring-gold/35" : "bg-raised text-ink-3",
                )}
                aria-hidden="true"
              >
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5 text-h4 text-ink">
                  {r.title}
                  {r.must && <Badge tone="brand">필수</Badge>}
                </p>
                <p className="mt-1 text-sup text-ink-2">{r.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <PhoneSetup />
    </Card>
  );
}

const PHONES: { name: string; steps: string[]; note: string }[] = [
  {
    name: "아이폰",
    steps: [
      "설정 앱 → 카메라 → 슬로모션 녹화를 열어요.",
      "\"1080p, 240fps\"를 골라요.",
      "카메라 앱에서 화면 아래 모드를 \"슬로모션\"으로 바꿔요.",
      "녹화 버튼을 누르고 동작 1회를 찍어요.",
    ],
    note: "아이폰 8 이후 모델이 240fps를 지원해요.",
  },
  {
    name: "갤럭시",
    steps: [
      "카메라 앱 → 더보기를 눌러요.",
      "\"슬로 모션\"을 골라요(\"슈퍼 슬로 모션\"은 녹화가 너무 짧아 쓰지 않아요).",
      "녹화 버튼을 누르고 동작 1회를 찍어요.",
    ],
    note: "S · 노트 시리즈는 대부분 240fps, A 시리즈는 대개 120fps 이상을 지원해요.",
  },
];

// 휴대폰별 슬로모션 설정 방법(OS 버전에 따라 메뉴 이름 차이 가능). 기본 접힘
function PhoneSetup() {
  return (
    <details className="group card-inset">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-el px-3.5 text-h4 text-ink">
        휴대폰 슬로모션 설정
        <span className="text-sup font-normal text-ink-3 group-open:hidden">펼치기 +</span>
        <span className="hidden text-sup font-normal text-ink-3 group-open:inline">접기 −</span>
      </summary>
      <div className="flex flex-col gap-3 border-t border-line p-3.5">
        <div className="grid gap-3 tablet:grid-cols-2">
          {PHONES.map((p) => (
            <div key={p.name}>
              <p className="text-h4 text-ink">{p.name}</p>
              <ol className="mt-1.5 flex list-decimal flex-col gap-1 pl-4 text-sup text-ink-2">
                {p.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <p className="mt-1.5 text-sup text-ink-3">{p.note}</p>
            </div>
          ))}
        </div>
        <p className="rounded-el border border-line-default bg-raised/60 px-3 py-2.5 text-sup text-ink-2">
          <span className="font-semibold text-ink">영상을 옮길 때</span> 카카오톡 같은 메신저로 보내면 30fps 느린 영상으로 바뀌어요. 그런 영상은 분석 설정의 ‘영상 속도’에서 240fps 촬영본이면 ‘느리게 ×8’, 120fps 촬영본이면 ‘느리게 ×4’를 골라 주세요. 원본 그대로 쓰려면 에어드롭, 케이블, 클라우드 원본 다운로드로 옮겨요.
        </p>
      </div>
    </details>
  );
}

// 위에서 본 촬영 위치 도식(우투 · 우타 기준)
function TopView() {
  return (
    <figure className="mx-auto flex w-full max-w-[300px] flex-col gap-2">
      <svg viewBox="0 0 260 200" className="w-full rounded-el border border-line bg-inset" role="img" aria-label="촬영 위치: 선수 가슴 쪽, 투수–포수 선과 직각, 3~5 m">
        {/* 투수–포수 기준선 */}
        <line x1="130" y1="14" x2="130" y2="186" stroke="#343445" strokeDasharray="4 4" />
        <text x="122" y="24" fill="#8d8da2" fontSize="11" textAnchor="end">
          투수 쪽
        </text>
        <text x="122" y="182" fill="#8d8da2" fontSize="11" textAnchor="end">
          포수 쪽
        </text>
        {/* 선수 위치 */}
        <circle cx="112" cy="110" r="11" fill="#1b1b26" stroke="#b6b6c7" strokeWidth="1.5" />
        <line x1="112" y1="98" x2="112" y2="122" stroke="#b6b6c7" strokeWidth="2" />
        <text x="64" y="140" fill="#f0f0f5" fontSize="11">
          선수(가슴 →)
        </text>
        {/* 카메라 위치 */}
        <rect x="214" y="100" width="22" height="16" rx="3" fill="#f6c445" />
        <polygon points="214,104 204,98 204,118 214,112" fill="#f6c445" />
        <text x="196" y="136" fill="#f6c445" fontSize="11">
          카메라
        </text>
        {/* 카메라 시야 */}
        <path d="M204 108 L126 76 L126 140 Z" fill="#f6c445" opacity="0.1" />
        {/* 거리 눈금 */}
        <line x1="124" y1="160" x2="214" y2="160" stroke="#8d8da2" />
        <line x1="124" y1="155" x2="124" y2="165" stroke="#8d8da2" />
        <line x1="214" y1="155" x2="214" y2="165" stroke="#8d8da2" />
        <text x="169" y="176" fill="#b6b6c7" fontSize="11" textAnchor="middle">
          3~5 m
        </text>
        {/* 직각 표시 */}
        <path d="M130 100 h8 v8" fill="none" stroke="#8d8da2" />
      </svg>
      <figcaption className="text-sup text-ink-3">위에서 본 그림이에요(우투 · 우타 기준). 카메라는 선수 가슴 쪽, 허리 높이에 둬요.</figcaption>
    </figure>
  );
}
