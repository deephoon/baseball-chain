"use client";

// 첫 화면 무대: 실제 측정한 투구 하나. 아래로 내린 만큼 동작이 진행되고, 최고 속도에 이른 부위 이름이 차례로 밝아짐
// 저절로 움직이지 않음. "움직임 줄이기" 기기는 긴 스크롤 없이 릴리스 장면 하나만 보여 줌
// 3D는 보기 전용(pointer-events 없음)이라 스크롤을 가로채지 않음. 직접 돌려 보기는 /trial/[id]

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { computeAxis } from "@/lib/axis";
import { computeChain, inputFromTrial, POST_EVENT_MS } from "@/lib/chain";
import { createClock, nearestIndex } from "@/lib/clock";
import { footEvent, KEYS4 } from "@/lib/compare";
import { loadedFor, startLoad, type Loaded } from "@/lib/load";
import { signedInt } from "@/lib/obp";
import { throwTime, type ThrowMarks } from "@/lib/throwScroll";
import { loadTrial, series, type Trial } from "@/lib/trial";
import { CHAIN4, CHAIN4_LABEL } from "@/lib/viz";
import { Speed } from "./Speed";
import { ButtonLink, EvidenceBadge, cx } from "./ui";

const TrialScene = dynamic(() => import("./TrialScene"), { ssr: false });
const noop = () => {};
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function HomeStage({ id, kmh, total }: { id: string; kmh: number | null; total: string }) {
  const [loaded, setLoaded] = useState<Loaded<string, Trial> | null>(null);
  useEffect(() => startLoad(id, loadTrial, setLoaded), [id]);
  const state = loadedFor(loaded, id);
  const trial = state?.ok ? state.value : null;
  const failed = state?.ok === false;

  const wrap = useRef<HTMLElement>(null);
  const [clock] = useState(() => createClock(0));
  // 지금까지 최고 속도에 이른 부위 수(0~4) · 글 표시 단계. 바뀔 때만 다시 그림
  const [passed, setPassed] = useState(0);
  const [phase, setPhase] = useState<"intro" | "motion" | "end">("intro");
  const [active, setActive] = useState(true);
  // 좁은 화면은 선수가 걸어 나가면 잘려서 카메라가 따라감
  const [narrow, setNarrow] = useState(false);

  const info = useMemo(() => {
    if (!trial) return null;
    const t = series(trial, "t_ms") ?? new Float32Array([0]);
    const h = trial.header;
    const chain = computeChain(inputFromTrial(h, trial.data, "pitch"), { postEventMs: POST_EVENT_MS.pitch, curveHz: h.sample_hz });
    const offset = t[chain.eventIdx] ?? 0;
    // 정해진 순서가 아니라 이 투구에서 실제로 먼저 이른 순서
    const peaks = KEYS4.map((k) => ({ k, ms: chain.peaks[k].ms + offset })).sort((a, b) => a.ms - b.ms);
    const armHand = Math.abs(Math.round(chain.peaks.arm.ms - chain.peaks.hand.ms));
    const kick = Object.values(h.events_ms).filter(Number.isFinite);
    const marks: ThrowMarks = { start: Math.min(...kick), foot: footEvent(h.events_ms) ?? -160, zero: 0, end: t[t.length - 1] };
    return { t, peaks, armHand, marks, axis: computeAxis(trial) };
  }, [trial]);

  useEffect(() => {
    const el = wrap.current;
    if (!el || !info) return;
    const sync = () => {
      const r = el.getBoundingClientRect();
      const still = reduced();
      const span = r.height - window.innerHeight;
      const p = still || span <= 0 ? 0.86 : Math.min(1, Math.max(0, -r.top / span));
      const ms = throwTime(p, info.marks);
      clock.set(nearestIndex(info.t, ms));
      setPassed(info.peaks.filter((x) => ms >= x.ms - 1).length);
      setPhase(still || p < 0.06 ? "intro" : p > 0.84 ? "end" : "motion");
      setActive(r.bottom > 0);
      setNarrow(window.innerWidth <= 760);
    };
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, [info, clock]);

  return (
    <section ref={wrap} className={cx("home-throw", failed && "is-failed")} aria-labelledby="home-title">
      <div className="home-view">
        <div className="home-canvas">
          {trial && info && (
            <TrialScene trial={trial} frameRef={clock.ref} mode="plain" model="human" view="side" axis={info.axis} follow={narrow} hipLine={false} headPath={false} onPick={noop} night active={active} />
          )}
        </div>

        <div className={cx("home-copy", phase !== "intro" && "is-away")}>
          <h1 id="home-title" className="text-d1 text-ink">
            공 하나를 던지는 동안
            <br />
            몸에서 일어나는 일
          </h1>
          <p className="mt-5 max-w-[24em] text-[16px] leading-[1.75] text-ink-2 [@media(max-height:500px)]:mt-3 [@media(max-height:500px)]:text-[14px]">
            실험실에서 측정한 투구와 스윙 {total}건을 3D로 돌려 보고, 힘이 전해지는 순서를 비교해요.
          </p>
          <p className="home-hint mt-10 flex [@media(max-height:500px)]:mt-4 flex-wrap gap-x-6 gap-y-2 text-[14px] text-ink-3">
            {failed ? "3D 동작을 불러오지 못했어요. 아래 메뉴는 그대로 쓸 수 있어요." : <span className="motion-reduce:hidden">천천히 내리면 공을 던져요</span>}
            <Link href={`/trial/${id}`} className="text-ink underline underline-offset-[6px]">
              바로 3D로 보기
            </Link>
          </p>
        </div>

        {info && (
          <div className="home-order">
            <p className="flex items-center gap-3 text-[13px] whitespace-nowrap text-ink-3">
              최고 속도에 이른 순서 <EvidenceBadge kind="계산" />
            </p>
            <p className="mt-1 text-[13px] text-ink-3">릴리스 = 0 ms</p>
            <ol className="mt-4 flex flex-col">
              {info.peaks.map(({ k, ms }, i) => (
                <li key={k} className={cx("home-part", i < passed && "is-on")} style={{ color: i < passed ? undefined : "var(--text-tertiary)" }}>
                  <span className="home-tick" style={{ background: CHAIN4[k] }} aria-hidden="true" />
                  <span>{CHAIN4_LABEL[k]}</span>
                  <span className="font-mono text-[13px] text-ink-3">{signedInt(ms)} ms</span>
                </li>
              ))}
            </ol>
            {info.armHand <= 10 && <p className="mt-3 text-[13px] text-ink-3">팔과 손은 {info.armHand} ms 차이로 거의 동시예요</p>}
          </div>
        )}

        <div className={cx("home-end", phase === "end" && "is-here")}>
          <p className="flex items-baseline gap-3 text-[clamp(44px,7vw,104px)] leading-none font-light tracking-[-0.04em] text-ink">
            <Speed kmh={kmh} />
          </p>
          <p className="mt-4 flex items-center gap-3 text-[13px] text-ink-3">
            이 투구의 구속 <EvidenceBadge kind="실측" />
          </p>
          <ButtonLink href={`/trial/${id}`} variant="primary" className="mt-8">
            이 투구 살펴보기
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}
