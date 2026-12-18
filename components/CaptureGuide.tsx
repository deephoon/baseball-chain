// 촬영 가이드입니다. 영상 분석 실패의 대부분은 촬영 조건에서 생깁니다.

import { Card, CardHeader, cx } from "./ui";

const RULES: { title: string; body: string; must?: boolean }[] = [
  { title: "가슴이 보이는 옆에서", body: "투수–포수 선과 직각으로 찍습니다. 오른손잡이는 1루 쪽, 왼손잡이는 3루 쪽입니다.", must: true },
  { title: "전신과 발끝까지", body: "머리부터 발끝까지 화면에 들어와야 합니다. 3~5 m 떨어지세요. 팔로스루 때도 손이 잘리면 안 됩니다.", must: true },
  { title: "카메라를 고정", body: "삼각대나 벽에 기대어 허리 높이에서 찍습니다. 줌과 손떨림은 정확도를 낮춥니다.", must: true },
  { title: "슬로모션 120~240fps", body: "일반 30fps는 한 프레임이 33 ms라 손과 팔이 번집니다. 아래 '휴대폰 설정'대로 슬로모션으로 찍으세요." },
  { title: "밝은 곳, 한 명만", body: "역광을 피합니다. 화면에 다른 사람이 들어오면 엉뚱한 사람을 따라갈 수 있습니다." },
  { title: "동작 1회, 빈 스윙도 가능", body: "준비 자세부터 팔로스루까지 한 번만 담습니다. 배트와 공이 없어도 됩니다. 동작 구간은 자동으로 찾습니다." },
];

export default function CaptureGuide({ compact = false }: { compact?: boolean }) {
  return (
    <Card as="section" className="overflow-hidden">
      <CardHeader title="촬영 가이드" hint="이 조건을 지키면 결과가 가장 정확합니다. 앞의 세 가지는 꼭 지켜 주세요." />
      <div className={cx("grid gap-5 p-4 md:p-5", compact ? "grid-cols-1 md:grid-cols-[220px_1fr]" : "md:grid-cols-[260px_1fr]")}>
        <TopView />
        <ol className="grid gap-2.5 sm:grid-cols-2">
          {RULES.map((r, i) => (
            <li key={r.title} className="flex gap-3 rounded-xl border border-line bg-raised/50 p-3">
              <span
                className={cx(
                  "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                  r.must ? "bg-amber-400 text-canvas" : "bg-line-strong text-ink-2",
                )}
              >
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-medium text-ink">{r.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-3">{r.body}</p>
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
      "설정 앱 → 카메라 → 슬로모션 녹화를 엽니다.",
      "\"1080p, 240fps\"를 고릅니다.",
      "카메라 앱에서 화면 아래 모드를 \"슬로모션\"으로 바꿉니다.",
      "녹화 버튼을 누르고 동작 1회를 찍습니다.",
    ],
    note: "아이폰 8 이후 모델이 240fps를 지원합니다.",
  },
  {
    name: "갤럭시",
    steps: [
      "카메라 앱 → 더보기를 누릅니다.",
      "\"슬로 모션\"을 고릅니다(\"슈퍼 슬로 모션\"은 녹화가 너무 짧아서 쓰지 않습니다).",
      "녹화 버튼을 누르고 동작 1회를 찍습니다.",
    ],
    note: "S·노트 시리즈는 대부분 240fps, A 시리즈는 대개 120fps 이상입니다.",
  },
];

// 휴대폰별 슬로모션 설정 방법입니다. 메뉴 이름은 OS 버전에 따라 조금 다를 수 있습니다.
function PhoneSetup() {
  return (
    <div className="border-t border-line p-4 md:p-5">
      <p className="text-sm font-medium text-ink">휴대폰 설정</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {PHONES.map((p) => (
          <div key={p.name} className="rounded-xl border border-line bg-raised/40 p-3">
            <p className="text-[13px] font-semibold text-ink">{p.name}</p>
            <ol className="mt-2 flex list-decimal flex-col gap-1 pl-4 text-xs leading-relaxed text-ink-2">
              {p.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="mt-2 text-[11px] text-ink-3">{p.note}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 rounded-lg border border-amber-900/50 bg-amber-950/20 px-3 py-2 text-xs leading-relaxed text-amber-200">
        영상을 옮길 때: 카카오톡 같은 메신저로 보내면 30fps의 느린 영상으로 바뀝니다. 그런 영상은 분석 설정의 &quot;영상 속도&quot;에서
        240fps로 찍었으면 &quot;느리게 ×8&quot;, 120fps로 찍었으면 &quot;느리게 ×4&quot;를 고르세요. 원본을 쓰려면 에어드롭, 케이블, 클라우드 원본 다운로드로 옮기세요.
      </p>
    </div>
  );
}

// 위에서 본 촬영 위치 그림(오른손 타자 기준)
function TopView() {
  return (
    <figure className="flex w-full max-w-[300px] flex-col gap-2">
      <svg viewBox="0 0 260 200" className="w-full rounded-xl border border-line bg-canvas" role="img" aria-label="촬영 위치: 선수 가슴 쪽, 투수–포수 선과 직각, 3~5 m">
        {/* 투수–포수 선 */}
        <line x1="130" y1="14" x2="130" y2="186" stroke="#33333f" strokeDasharray="4 4" />
        <text x="124" y="24" fill="#6e6e80" fontSize="10" textAnchor="end">투수 쪽</text>
        <text x="124" y="182" fill="#6e6e80" fontSize="10" textAnchor="end">포수 쪽</text>
        {/* 선수 */}
        <circle cx="112" cy="110" r="11" fill="#14141b" stroke="#a9a9b8" />
        <line x1="112" y1="98" x2="112" y2="122" stroke="#a9a9b8" strokeWidth="2" />
        <text x="72" y="140" fill="#a9a9b8" fontSize="10">선수(가슴 →)</text>
        {/* 카메라 */}
        <rect x="214" y="100" width="22" height="16" rx="3" fill="#facc15" />
        <polygon points="214,104 204,98 204,118 214,112" fill="#facc15" />
        <text x="200" y="136" fill="#facc15" fontSize="10">카메라</text>
        {/* 시야 */}
        <path d="M204 108 L126 76 L126 140 Z" fill="#facc15" opacity="0.08" />
        {/* 거리 */}
        <line x1="124" y1="160" x2="214" y2="160" stroke="#6e6e80" />
        <line x1="124" y1="155" x2="124" y2="165" stroke="#6e6e80" />
        <line x1="214" y1="155" x2="214" y2="165" stroke="#6e6e80" />
        <text x="152" y="174" fill="#a9a9b8" fontSize="10">3~5 m</text>
        {/* 직각 표시 */}
        <path d="M130 100 h8 v8" fill="none" stroke="#6e6e80" />
      </svg>
      <figcaption className="text-[11px] leading-relaxed text-ink-3">
        위에서 본 그림입니다(오른손잡이). 카메라는 선수 가슴 쪽, 허리 높이에 둡니다.
      </figcaption>
    </figure>
  );
}
