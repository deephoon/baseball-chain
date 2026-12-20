// 체인 스트립: 골반 · 몸통 · 팔 · 손(0 ms) 최고 속도 시점을 한 줄에 찍음
// 가까운 점은 위아래로 갈라 겹침 해소, 순서가 뒤집힌 구간은 코랄 점선. 점마다 정확한 시점을 <title>로 보여 줌

import { signedInt } from "@/lib/obp";
import { CHAIN4, CHAIN4_LABEL, chainStripLayout, type Chain4Key, type ChainTimes } from "@/lib/viz";

export default function ChainStrip({
  chain,
  inOrder,
  width = 168,
  height = 24,
}: {
  chain: ChainTimes;
  inOrder: boolean;
  width?: number;
  height?: number;
}) {
  const l = chainStripLayout(chain, width, height);
  const label = `골반 ${signedInt(chain.pelvis)}ms → 몸통 ${signedInt(chain.torso)}ms → 팔 ${signedInt(chain.arm)}ms → 손 0ms (${inOrder ? "순서 정상" : "순서 역전"})`;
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
          <title>{`${CHAIN4_LABEL[d.key]} ${d.key === "hand" ? "0" : signedInt(d.t)} ms`}</title>
        </circle>
      ))}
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
