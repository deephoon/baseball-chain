import Image from "next/image";
import Link from "next/link";
import { Badge, ButtonLink, Card, Container, Eyebrow, EvidenceBadge, Grid, Kbd, Stat } from "@/components/ui";

// 샘플 투구(1031_2)의 부위별 운동 에너지 정점 시각 (공 놓는 순간 = 0 ms, 추정값)
const CHAIN = [
  { part: "골반", ms: -172 },
  { part: "몸통", ms: -128 },
  { part: "위팔", ms: -53 },
  { part: "팔뚝", ms: -31 },
  { part: "손", ms: -14 },
];
const CHAIN_COLORS = ["#6d28d9", "#a21caf", "#db2777", "#f97316", "#facc15"];

const MODES = [
  {
    title: "에너지",
    body: "부위마다 지금 얼마나 세게 움직이는지 색으로 보여 줍니다. 파랑은 약함, 빨강은 가장 셀 때입니다.",
    bar: "linear-gradient(90deg,#3b82f6,#facc15,#ef4444)",
    evidence: "추정" as const,
  },
  {
    title: "힘 전달",
    body: "힘이 들어오는 부위가 열화상처럼 밝아집니다. 투구는 관절 에너지 전달량(계산), 타격은 부위 유입량(추정) 기준입니다.",
    bar: "linear-gradient(90deg,#0d0f24,#38146b,#ad1a6b,#f2591a,#fcc729,#fff8bf)",
    evidence: "계산" as const,
  },
  {
    title: "지면 반력",
    body: "발로 땅을 미는 힘을 초록 화살표로 보여 줍니다. 길이 35 cm가 체중 1배입니다.",
    bar: "linear-gradient(90deg,#14532d,#22c55e)",
    evidence: "실측" as const,
  },
];

export default function Home() {
  return (
    <main className="flex flex-col">
      {/* 첫 화면 */}
      <section className="relative overflow-hidden border-b border-line">
        <div className="grid-bg pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -right-40 -top-40 h-[560px] w-[560px] rounded-full bg-fuchsia-600/15 blur-[120px]" />
        <div className="pointer-events-none absolute -left-40 top-40 h-[420px] w-[420px] rounded-full bg-violet-700/15 blur-[120px]" />
        <Container className="relative py-14 md:py-20 lg:py-24">
          <Grid className="items-center gap-y-10">
            <div className="col-span-4 md:col-span-8 lg:col-span-5">
              <Eyebrow>투구 · 타격 3D 동작 분석</Eyebrow>
              <h1 className="mt-4 text-[2.5rem] font-semibold leading-[1.1] tracking-[-0.035em] text-ink md:text-display">
                힘을 어디서 만들고,
                <br />
                <span className="heat-text">어디로 넘기는지</span> 봅니다.
              </h1>
              <p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-2">
                선수 198명의 모션캡처·힘판 측정 데이터로 골반부터 손끝까지 힘이 이어지는 순서를 3D로 보여 줍니다. 모든 값에 실측·계산·추정 근거를 붙였습니다.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <ButtonLink href="/explore" variant="primary" size="lg">
                  기록 찾기
                </ButtonLink>
                <ButtonLink href="/trial/pitch-1031_2" size="lg">
                  투구 샘플 보기 →
                </ButtonLink>
              </div>
              <p className="mt-6 hidden items-center gap-1.5 text-xs text-ink-3 sm:flex">
                <Kbd>Space</Kbd> 재생 · <Kbd>←</Kbd> <Kbd>→</Kbd> 1장면 이동
              </p>
            </div>
            <div className="col-span-4 md:col-span-8 lg:col-span-7">
              <Link href="/trial/pitch-1031_2" className="group relative block">
                <div className="absolute -inset-px rounded-[18px] bg-gradient-to-br from-violet-500/40 via-fuchsia-500/20 to-amber-400/30 opacity-70 blur-[2px] transition group-hover:opacity-100" />
                <div className="relative overflow-hidden rounded-[18px] border border-line bg-[#0b0b0f]">
                  <Image
                    src="/images/hero-flow.jpg"
                    alt="투구 동작에서 몸 안 힘 전달을 열지도로 표시한 3D 화면"
                    width={920}
                    height={575}
                    priority
                    className="h-auto w-full transition duration-700 group-hover:scale-[1.015]"
                  />
                  <div className="absolute left-4 top-4 flex gap-2">
                    <Badge tone="neutral" className="bg-canvas/80 backdrop-blur">힘 전달 보기</Badge>
                    <Badge tone="neutral" className="bg-canvas/80 backdrop-blur">투구 · 145.5 km/h</Badge>
                  </div>
                  <div className="absolute inset-x-4 bottom-4 flex items-center gap-3 rounded-lg bg-canvas/85 px-3 py-2 text-xs text-ink-2 backdrop-blur">
                    <span className="heat-bar h-1.5 w-16 shrink-0 rounded-full sm:w-20" />
                    <span className="truncate">밝을수록 힘 유입 많음</span>
                    <span className="ml-auto shrink-0 text-ink-3 transition-colors duration-150 group-hover:text-ink">열기 →</span>
                  </div>
                </div>
              </Link>
            </div>
          </Grid>
        </Container>
      </section>

      {/* 숫자 */}
      <section className="border-b border-line">
        <Container>
          <div className="grid grid-cols-2 gap-x-6 gap-y-6 py-8 md:grid-cols-4 md:gap-0 md:divide-x md:divide-line md:py-0">
            {[
              { v: "198", u: "명", l: "선수 (고교·대학·독립·마이너)" },
              { v: "1,088", u: "개", l: "기록 (투구 411 · 타격 677)" },
              { v: "28", u: "개", l: "원시 마커 (머리·몸통·손·발)" },
              { v: "360", u: "Hz", l: "측정 속도 (1초에 360장)" },
            ].map((s, i) => (
              <div key={s.l} className={`md:px-8 md:py-8 ${i === 0 ? "md:pl-0" : ""}`}>
                <Stat value={s.v} unit={s.u} label={s.l} />
              </div>
            ))}
          </div>
        </Container>
      </section>

      {/* 사슬 읽는 법 */}
      <section>
        <Container className="py-16 md:py-24">
          <Grid className="gap-y-10">
            <div className="col-span-4 md:col-span-8 lg:col-span-4">
              <Eyebrow>힘 전달 순서 (키네틱 체인)</Eyebrow>
              <h2 className="mt-3 text-title font-semibold text-ink">몸 중심에서 끝으로, 차례로 빨라지는 동작</h2>
              <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
                골반이 먼저 가장 빨라지고, 몸통·위팔·팔뚝·손이 차례로 이어받습니다. 기록 화면에서 구간마다 간격을 측정 선수 1,088명과 비교합니다.
              </p>
              <p className="mt-4 flex items-center gap-2 text-xs text-ink-3">
                <EvidenceBadge kind="추정" /> 투구 샘플 #1031_2 · 부위별 최고 속도 시점
              </p>
            </div>
            <Card className="col-span-4 p-5 md:col-span-8 md:p-8 lg:col-span-8">
              <ChainDiagram />
            </Card>
          </Grid>
        </Container>
      </section>

      {/* 보기 방식 */}
      <section className="border-t border-line">
        <Container className="py-16 md:py-24">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div>
              <Eyebrow>보기 방식</Eyebrow>
              <h2 className="mt-3 text-title font-semibold text-ink">같은 동작, 세 가지 보기</h2>
            </div>
            <p className="max-w-md text-sm text-ink-3">뷰어 왼쪽 위에서 전환 · 사람·뼈대 모두 같은 색</p>
          </div>
          <Grid className="mt-10 gap-y-4">
            {MODES.map((m) => (
              <Card key={m.title} className="col-span-4 flex flex-col gap-4 p-5 md:col-span-8 lg:col-span-4">
                <span className="h-2 w-full rounded-full" style={{ background: m.bar }} />
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-ink">{m.title}</h3>
                  <EvidenceBadge kind={m.evidence} />
                </div>
                <p className="text-sm leading-relaxed text-ink-2">{m.body}</p>
              </Card>
            ))}
          </Grid>
        </Container>
      </section>

      {/* 종목 */}
      <section className="border-t border-line">
        <Container className="py-16 md:py-24">
          <Grid className="gap-y-4">
            {[
              { m: "pitch", t: "투구", n: "411", d: "레그킥부터 릴리스까지 · 관절 에너지 전달량(계산) 포함", s: "/trial/pitch-1031_2" },
              { m: "swing", t: "타격", n: "677", d: "앞발 착지부터 임팩트까지 · 배트와 두 팔 흐름 포함", s: "/trial/swing-103_1" },
            ].map((x) => (
              <Card key={x.m} className="col-span-4 flex flex-col justify-between gap-8 p-6 md:col-span-4 md:p-8 lg:col-span-6">
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-xl font-semibold text-ink">{x.t}</h3>
                    <span className="font-mono text-sm tabular-nums text-ink-3">{x.n}개 기록</span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-ink-2">{x.d}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ButtonLink href={`/explore?m=${x.m}`} variant="secondary" size="sm">
                    {x.t} 목록
                  </ButtonLink>
                  <ButtonLink href={x.s} variant="ghost" size="sm">
                    샘플 바로 보기 →
                  </ButtonLink>
                </div>
              </Card>
            ))}
          </Grid>
        </Container>
      </section>
    </main>
  );
}

function ChainDiagram() {
  const first = CHAIN[0].ms, last = CHAIN[CHAIN.length - 1].ms;
  const pos = (ms: number) => ((ms - first) / (last - first)) * 100;
  return (
    <div className="flex flex-col gap-8">
      {/* 시간 축 위 부위별 최고 속도 시점 */}
      <div className="relative pt-2">
        <div className="relative mx-3 h-1.5 rounded-full" style={{ background: `linear-gradient(90deg, ${CHAIN_COLORS.join(",")})` }}>
          {CHAIN.map((c, i) => (
            <span
              key={c.part}
              className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full ring-4 ring-surface"
              style={{ left: `${pos(c.ms)}%`, background: CHAIN_COLORS[i] }}
            />
          ))}
        </div>
        <div className="relative mx-3 mt-3 h-11">
          {CHAIN.map((c, i) => (
            <div
              key={c.part}
              className={`absolute top-0 text-center ${i % 2 ? "translate-y-5" : ""} -translate-x-1/2`}
              style={{ left: `${pos(c.ms)}%` }}
            >
              <p className="whitespace-nowrap font-mono text-xs tabular-nums text-ink-3">
                {Math.abs(c.ms)} ms 전
              </p>
            </div>
          ))}
        </div>
      </div>
      {/* 순서 카드 */}
      <ol className="grid grid-cols-5 gap-2 md:gap-3">
        {CHAIN.map((c, i) => (
          <li key={c.part} className="relative flex flex-col items-center gap-2 rounded-xl border border-line bg-raised px-1 py-3 md:py-4">
            <span className="font-mono text-xs text-ink-3">{i + 1}</span>
            <span className="h-2 w-2 rounded-full" style={{ background: CHAIN_COLORS[i] }} />
            <span className="text-xs font-medium text-ink md:text-sm">{c.part}</span>
            {i < CHAIN.length - 1 && (
              <span className="absolute -right-2 top-1/2 z-10 hidden -translate-y-1/2 text-ink-3 md:block md:-right-[11px]">›</span>
            )}
          </li>
        ))}
      </ol>
      <p className="text-sm text-ink-2">
        몸통에서 손까지 <span className="font-semibold tabular-nums text-ink">{CHAIN[4].ms - CHAIN[1].ms} ms</span>. 이 사이에 위팔과 팔뚝이 차례로 빨라집니다.
      </p>
    </div>
  );
}
