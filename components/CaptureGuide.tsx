// 촬영 가이드입니다. 영상 분석 실패의 대부분은 촬영 조건에서 생깁니다.

import { Card, CardHeader, cx } from "./ui";

const RULES: { title: string; body: string; must?: boolean }[] = [
  { title: "가슴이 보이는 옆에서", body: "투수–포수 선과 직각으로 찍습니다. 오른손잡이는 1루 쪽, 왼손잡이는 3루 쪽입니다.", must: true },
  { title: "전신과 발끝까지", body: "머리부터 발끝까지 화면에 들어와야 합니다. 3~5 m 떨어지세요. 팔로스루 때도 손이 잘리면 안 됩니다.", must: true },
  { title: "카메라를 고정", body: "삼각대나 벽에 기대어 허리 높이에서 찍습니다. 줌과 손떨림은 정확도를 낮춥니다.", must: true },
  { title: "슬로모션 120~240fps", body: "일반 30fps는 한 프레임이 33 ms라 손과 팔이 번집니다. 설정 → 카메라 → 슬로모션 녹화에서 240fps를 고르세요." },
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
    </Card>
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
