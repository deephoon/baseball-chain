// 체인 스트립: 골반 · 몸통 · 팔 · 손(0 ms) 최고 속도 시점을 한 줄에 찍음
// 가까운 점은 위아래로 갈라 겹침 해소, 순서가 뒤집힌 구간은 코랄 점선. 점마다 정확한 시점을 <title>로 보여 줌
// 시간 축은 동작별(lib/viz.ts CHAIN_AXIS). 표시 범위 밖은 끝에 고정하고 바깥쪽 화살표 · "표시 범위 밖(실제 N ms)"(RangeBar와 같은 방식)

import { signedInt } from "@/lib/obp";
import { CHAIN4, CHAIN4_LABEL, chainStripLayout, type Chain4Key, type ChainDot, type ChainMotion, type ChainTimes } from "@/lib/viz";

export default function ChainStrip({
  chain,
  inOrder,
  motion,
  width = 168,
  height = 24,
}: {
  chain: ChainTimes;
  inOrder: boolean;
  motion: ChainMotion;
  width?: number;
  height?: number;
}) {
  const l = chainStripLayout(chain, motion, width, height);
  const out = (t: number) => `표시 범위 밖(실제 ${signedInt(t)} ms)`;
  const outs = l.dots.filter((d) => d.clamped).map((d) => `${CHAIN4_LABEL[d.key]} ${out(d.t)}`);
  const label =
    `골반 ${signedInt(chain.pelvis)} ms → 몸통 ${signedInt(chain.torso)} ms → 팔 ${signedInt(chain.arm)} ms → 손 0 ms (${inOrder ? "순서대로" : "순서 어긋남"})` +
    (outs.length ? `. ${outs.join(", ")}` : "");
  // 화살표 꼭짓점: 끝 쪽(side), 같은 끝에 여럿이면 순번(arrow)만큼 한 칸씩 안쪽으로
  const arrow = (side: "low" | "high", k: number) => {
    const tip = side === "high" ? width - 1 - k * 6 : 1 + k * 6;
    const back = side === "high" ? tip - 5 : tip + 5;
    return `${tip},${l.mid} ${back},${l.mid - 4.5} ${back},${l.mid + 4.5}`;
  };
  // 겹쳐 합친 점(같은 group)은 툴팁에 묶음 전체 시점
  const tip = (d: ChainDot) =>
    l.dots
      .filter((o) => o.group === d.group)
      .map((o) => `${CHAIN4_LABEL[o.key]} ${o.key === "hand" ? "0" : signedInt(o.t)} ms`)
      .join(" · ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="block shrink-0">
      <line x1={6} y1={l.mid} x2={width - 6} y2={l.mid} stroke="#232332" strokeWidth={2} strokeLinecap="round" />
      <line x1={l.x0} y1={3} x2={l.x0} y2={height - 3} stroke="#44445a" strokeWidth={1} strokeDasharray="2 2" />
      <line x1={l.spanX1} y1={l.mid} x2={l.spanX2} y2={l.mid} stroke={inOrder ? "#52526a" : "rgba(255,122,107,0.45)"} strokeWidth={2} />
      {l.reversals.map(([a, b]) => (
        <line key={a.key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#ff7a6b" strokeWidth={2.5} strokeDasharray="2.5 1.5" />
      ))}
      {l.dots.map((d) => (
        <circle key={d.key} cx={d.x} cy={d.y} r={4.3} fill={CHAIN4[d.key]} stroke="#0e0e14" strokeWidth={1.5}>
          <title>{`${tip(d)}${d.clamped ? ` · ${out(d.t)}` : ""}`}</title>
        </circle>
      ))}
      {l.dots.map((d) =>
        d.clamped ? (
          <polygon key={`out-${d.key}`} data-clamped={d.clamped} points={arrow(d.clamped, d.arrow)} fill={CHAIN4[d.key]}>
            <title>{`${CHAIN4_LABEL[d.key]} ${out(d.t)}`}</title>
          </polygon>
        ) : null,
      )}
    </svg>
  );
}

const KEYS = Object.keys(CHAIN4) as Chain4Key[];

// 범례: 점 색 = 부위
export function ChainLegend({ hint = true }: { hint?: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sup text-ink-3">
      {KEYS.map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className="dot" style={{ background: CHAIN4[k] }} aria-hidden="true" />
          {k === "hand" ? "손 (0 ms)" : CHAIN4_LABEL[k]}
        </span>
      ))}
      {hint && <span className="hide-mobile">· 점에 마우스를 올리면 정확한 시점(ms)이 보여요</span>}
    </p>
  );
}
