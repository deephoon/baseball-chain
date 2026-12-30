// 부위별 최고 속도 시점 트랙. 왼쪽 제목 · 부제, 오른쪽 동작별 시간 축(lib/viz.ts CHAIN_AXIS) 위 네 점(속 빈 점 = 비교군 중앙값)
// 표시 범위 밖은 끝에 고정하고 바깥쪽 화살표 · "표시 범위 밖(실제 N ms)"(RangeBar와 같은 방식)
// 좌표는 lib/viz.ts(680 기준 폭)를 %로 바꿔 HTML로 그림. 폭이 줄어도 숫자 글자는 줄지 않음
// 축 눈금도 실제 시각 위치에 둠(시안은 균등 배치라 위치가 어긋남)

import type { CSSProperties, ReactNode } from "react";
import { signedInt } from "@/lib/obp";
import { CHAIN4, CHAIN4_LABEL, timingLayout, timingTicks, timingX, TIMING_W, type ChainMotion, type ChainTimes } from "@/lib/viz";

type Times = Omit<ChainTimes, "tp" | "at">;

const pct = (x: number) => `${(x / TIMING_W) * 100}%`;

export function TimingRow({
  title,
  sub,
  chain,
  motion,
  hollow = false,
}: {
  title: string;
  sub?: ReactNode;
  chain: Times;
  motion: ChainMotion;
  hollow?: boolean;
}) {
  const l = timingLayout(chain, motion);
  const out = (t: number) => `표시 범위 밖(실제 ${signedInt(t)} ms)`;
  const outs = l.dots.filter((d) => d.clamped).map((d) => `${CHAIN4_LABEL[d.key]} ${out(d.t)}`);
  const label =
    `${title} 부위별 최고 속도 시점: 골반 ${signedInt(chain.pelvis)} ms, 몸통 ${signedInt(chain.torso)} ms, 팔 ${signedInt(chain.arm)} ms, 손 0 ms` +
    (outs.length ? `. ${outs.join(", ")}` : "");
  const r = hollow ? 5.5 : 6.2;
  return (
    <div className="timing-row">
      <div>
        <p className="text-h4 text-ink">{title}</p>
        {sub && <p className="mt-0.5 text-sup text-ink-3">{sub}</p>}
      </div>
      <div className="relative h-12" role="img" aria-label={label}>
        <span className="absolute top-[23px] h-0.5 bg-[#262636]" style={{ left: pct(22), right: pct(22) }} />
        <span className="absolute top-1.5 h-9 border-l border-dashed border-[#484862]" style={{ left: pct(l.xZero) }} />
        <span
          className="absolute top-[23px] h-[2.2px]"
          style={{ left: pct(l.spanX1), width: pct(l.spanX2 - l.spanX1), background: hollow ? "#5b5b75" : "#8d8da2" }}
        />
        {l.dots.map((d) => {
          const dot: CSSProperties = {
            left: pct(d.x),
            top: d.y,
            width: r * 2,
            height: r * 2,
            background: hollow ? "#0e0e14" : CHAIN4[d.key],
            borderColor: CHAIN4[d.key],
          };
          return (
            <span key={d.key}>
              <span className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.2px]" style={dot} title={d.clamped ? `${CHAIN4_LABEL[d.key]} ${out(d.t)}` : undefined} />
              {/* 같은 끝에 여럿이면 끝에서 안쪽으로 9px씩(ChainStrip과 같은 방식) */}
              {d.clamped && (
                <span
                  data-clamped={d.clamped}
                  className="absolute top-[24px] -translate-y-1/2 font-mono text-[11px] leading-none"
                  style={{ [d.clamped === "high" ? "right" : "left"]: d.arrow * 9, color: CHAIN4[d.key] }}
                  title={`${CHAIN4_LABEL[d.key]} ${out(d.t)}`}
                  aria-hidden="true"
                >
                  {d.clamped === "high" ? "▶" : "◀"}
                </span>
              )}
            </span>
          );
        })}
        {/* 숫자 라벨: 겹치면 줄을 바꾸고, 줄이 모자라면 한 라벨로 합침(lib/viz.ts timingLayout) */}
        {l.labels.map((lb) => (
          <span
            key={lb.keys.join("-")}
            className="absolute -translate-x-1/2 -translate-y-[80%] font-mono text-[10.5px] leading-none whitespace-nowrap tabular-nums text-ink-2"
            style={{ left: pct(lb.x), top: lb.y }}
            aria-hidden="true"
          >
            {lb.text}
          </span>
        ))}
      </div>
    </div>
  );
}

// 축 눈금 행: 축 왼끝부터 60 ms 간격 3개(투구 -150 · -90 · -30, 타격 -200 · -140 · -80)와 0 ms(손 최고 속도, 골드)
// 축 기준: chain-ref 값(손 최고 속도 = 0 ms). 기록 시각(릴리스 · 임팩트 = 0 ms)과 다름
export function TimingAxis({ motion }: { motion: ChainMotion }) {
  const ticks = timingTicks(motion);
  return (
    <div className="timing-row" aria-hidden="true">
      <span className="hide-mobile" />
      <div className="relative h-4 font-mono text-sup tabular-nums text-ink-3">
        {/* 760px 아래: 가운데 눈금 숨김(좁은 폭에서 눈금끼리 · "0 ms" 라벨과 겹침). 첫 눈금 · 0 ms만 남김 */}
        {ticks.map((t, i) => (
          <span key={t} className={i === 0 ? "absolute" : "absolute -translate-x-1/2 max-tablet:hidden"} style={{ left: pct(timingX(t, motion)) }}>
            {t} ms
          </span>
        ))}
        <span className="absolute -translate-x-1/2 whitespace-nowrap text-gold" style={{ left: pct(timingX(0, motion)) }}>
          0 ms (손 최고 속도)
        </span>
      </div>
    </div>
  );
}
