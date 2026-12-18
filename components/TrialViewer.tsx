"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BodyModel, ColorMode } from "./TrialScene";
import { THERMAL_CSS } from "@/lib/flow";
import {
  EVENT_LABELS,
  SEGMENT_LABELS,
  chainPeaks,
  frameAtTime,
  loadTrial,
  series,
  type Trial,
} from "@/lib/trial";

const TrialScene = dynamic(() => import("./TrialScene"), { ssr: false });
const EnergyChart = dynamic(() => import("./EnergyChart"), { ssr: false });

const SPEEDS = [0.1, 0.25, 0.5, 1];
const UI_HZ = 30;

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; trial: Trial };

export default function TrialViewer({ id }: { id: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let alive = true;
    loadTrial(id)
      .then((trial) => alive && setState({ kind: "ready", trial }))
      .catch((e: Error) => alive && setState({ kind: "error", message: e.message }));
    return () => {
      alive = false;
    };
  }, [id]);

  if (state.kind === "loading") {
    return <div className="flex h-[60vh] items-center justify-center text-zinc-400">시행 데이터를 읽는 중입니다…</div>;
  }
  if (state.kind === "error") {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center gap-2 text-zinc-300">
        <p>데이터를 읽지 못했습니다.</p>
        <p className="text-sm text-zinc-500">{state.message}</p>
      </div>
    );
  }
  return <Player trial={state.trial} />;
}

function Player({ trial }: { trial: Trial }) {
  const t = useMemo(() => series(trial, "t_ms") ?? new Float32Array([0]), [trial]);
  const last = trial.header.frames - 1;
  const zeroFrame = useMemo(() => frameAtTime(trial, 0), [trial]);

  const frameRef = useRef<number>(zeroFrame);
  const [frame, setFrame] = useState(zeroFrame);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(0.25);
  const [mode, setMode] = useState<ColorMode>("energy");
  const [model, setModel] = useState<BodyModel>("human");

  // 재생: 실제 시간 × 배속만큼 프레임을 넘깁니다. 화면 표시는 30 Hz로 갱신합니다.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    let lastUi = 0;
    const tick = (now: number) => {
      const dt = (now - prev) / 1000;
      prev = now;
      let f = frameRef.current + dt * speed * trial.header.sample_hz;
      if (f > last) f = 0;
      frameRef.current = f;
      if (now - lastUi > 1000 / UI_HZ) {
        lastUi = now;
        setFrame(Math.round(f));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, last, trial]);

  const seekFrame = useCallback((f: number) => {
    const c = Math.max(0, Math.min(last, Math.round(f)));
    frameRef.current = c;
    setFrame(c);
  }, [last]);
  const seekMs = useCallback((ms: number) => seekFrame(frameAtTime(trial, ms)), [seekFrame, trial]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type !== "range") return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.code === "ArrowRight") {
        setPlaying(false);
        seekFrame(frameRef.current + (e.shiftKey ? 10 : 1));
      } else if (e.code === "ArrowLeft") {
        setPlaying(false);
        seekFrame(frameRef.current - (e.shiftKey ? 10 : 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [seekFrame]);

  const peaks = useMemo(() => chainPeaks(trial), [trial]);
  const inOrder = peaks.every((p, i) => i === 0 || p.tMs >= peaks[i - 1].tMs);
  const events = Object.entries(trial.header.events_ms).sort((a, b) => a[1] - b[1]);
  const h = trial.header;
  const isPitch = trial.motionType === "pitch";

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <section className="flex flex-col gap-3">
        <div className="relative h-[56vh] min-h-[380px] overflow-hidden rounded-xl border border-zinc-800">
          <TrialScene trial={trial} frameRef={frameRef} mode={mode} model={model} />
          {mode === "energy" && <Legend hasForce={trial.col("lead_force_z_bw") >= 0} />}
          {mode === "flow" && <FlowLegend isPitch={isPitch} />}
          <div className="absolute left-3 top-3 flex gap-1 rounded-lg bg-zinc-900/80 p-1 text-xs" role="group" aria-label="표시 방식">
            {(["energy", "flow", "plain"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`rounded px-2 py-1 ${m === mode ? "bg-zinc-200 text-zinc-900" : "text-zinc-300 hover:bg-zinc-800"}`}
              >
                {m === "energy" ? "에너지 색" : m === "flow" ? "힘 전달" : "기본 모습"}
              </button>
            ))}
            <span className="mx-1 w-px bg-zinc-700" />
            {(["human", "mannequin"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setModel(m)}
                className={`rounded px-2 py-1 ${m === model ? "bg-zinc-200 text-zinc-900" : "text-zinc-300 hover:bg-zinc-800"}`}
              >
                {m === "human" ? "사람" : "관절 인형"}
              </button>
            ))}
          </div>
          {trial.source === "sample" && (
            <span className="absolute right-3 top-3 rounded bg-zinc-800/80 px-2 py-1 text-xs text-zinc-300">앱 내장 샘플</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-800 p-3">
          <button
            onClick={() => setPlaying((p) => !p)}
            className="w-20 rounded-lg bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-900 hover:bg-white"
            aria-label={playing ? "일시 정지" : "재생"}
          >
            {playing ? "일시 정지" : "재생"}
          </button>
          <div className="flex gap-1" role="group" aria-label="재생 속도">
            {SPEEDS.map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                className={`rounded px-2 py-1 text-xs ${s === speed ? "bg-zinc-200 text-zinc-900" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"}`}
              >
                {s}×
              </button>
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={last}
            value={frame}
            onChange={(e) => {
              setPlaying(false);
              seekFrame(Number(e.target.value));
            }}
            className="min-w-[200px] flex-1 accent-zinc-200"
            aria-label="시간 이동"
          />
          <span className="w-20 text-right font-mono text-sm tabular-nums text-zinc-300">
            {t[frame]?.toFixed(0)} ms
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {events.map(([k, v]) => (
            <button
              key={k}
              onClick={() => {
                setPlaying(false);
                seekMs(v);
              }}
              className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:border-zinc-400"
            >
              {EVENT_LABELS[k] ?? k} · {v.toFixed(0)} ms
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-zinc-800 p-3">
          <h2 className="mb-1 text-sm font-semibold text-zinc-200">힘 전달 사슬</h2>
          <p className="mb-2 text-xs text-zinc-500">
            분절별 운동 에너지를 각 분절의 최고값으로 나눈 값입니다. 그래프를 누르면 그 시점으로 이동합니다.
          </p>
          <EnergyChart trial={trial} currentMs={t[frame] ?? 0} onSeek={(ms) => { setPlaying(false); seekMs(ms); }} />
        </div>
      </section>

      <aside className="flex flex-col gap-3">
        <div className="rounded-xl border border-zinc-800 p-4">
          <p className="text-xs text-zinc-500">{isPitch ? "투구" : "타격"} · {h.source_id} · {h.handedness === "R" ? "오른손" : "왼손"}</p>
          <p className="mt-1 text-sm text-zinc-300">체중 {h.body_mass_kg.toFixed(1)} kg · {h.sample_hz.toFixed(0)} Hz · {h.frames} 프레임</p>
        </div>

        <div className="rounded-xl border border-zinc-800 p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-200">에너지 최고점 순서</h2>
            <span className={`rounded px-2 py-0.5 text-xs ${inOrder ? "bg-emerald-900/60 text-emerald-300" : "bg-amber-900/60 text-amber-300"}`}>
              {inOrder ? "순서 정상" : "순서 역전 있음"}
            </span>
          </div>
          <ol className="flex flex-col gap-1.5">
            {peaks.map((p, i) => {
              const late = i > 0 && p.tMs < peaks[i - 1].tMs;
              return (
                <li key={p.segment}>
                  <button
                    onClick={() => {
                      setPlaying(false);
                      seekMs(p.tMs);
                    }}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-sm hover:bg-zinc-800"
                  >
                    <span className={late ? "text-amber-300" : "text-zinc-200"}>
                      {i + 1}. {SEGMENT_LABELS[p.segment] ?? p.segment}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-zinc-400">{p.tMs.toFixed(0)} ms</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="mt-2 text-xs leading-relaxed text-zinc-500">
            몸 중심(골반)에서 끝(손)으로 최고점이 차례로 오면 힘이 잘 넘어간 것입니다. 앞 순서보다 먼저 온 분절은 노란색으로 표시합니다.
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 p-4 text-xs leading-relaxed text-zinc-400">
          <h2 className="mb-1 text-sm font-semibold text-zinc-200">데이터 근거</h2>
          <ul className="flex flex-col gap-1">
            <li><Badge kind="실측" /> 관절 위치, 지면 반력</li>
            <li><Badge kind="추정" /> 분절 운동 에너지 (관절 위치와 표준 질량 비율로 계산, 회전 에너지 제외)</li>
            {(h.markers?.length ?? 0) > 0 ? (
              <>
                <li><Badge kind="실측" /> 머리·가슴·골반·손·발의 위치와 방향 (원시 마커 {h.markers!.length}개)</li>
                <li><Badge kind="추정" /> 몸 표면 모양, 손가락·발가락 끝 (표준 신체 비율)</li>
              </>
            ) : (
              <li><Badge kind="추정" /> 척추 마디, 쇄골, 목, 머리, 발 위치 (측정값 없음, 표준 신체 비율로 배치)</li>
            )}
            {h.evidence.energy_flow && <li><Badge kind="계산" /> 관절 에너지 전달량 (원본 데이터 제공, 힘 전달 화면의 관절 빛)</li>}
            <li><Badge kind="추정" /> 힘 전달 열지도 (분절 운동 에너지가 늘어나는 속도, 분절별 최고값 기준)</li>
          </ul>
          <p className="mt-2 text-zinc-600">{h.license}</p>
        </div>
      </aside>
    </div>
  );
}

function Badge({ kind }: { kind: "실측" | "계산" | "추정" }) {
  const c = kind === "실측" ? "bg-sky-900/60 text-sky-300" : kind === "계산" ? "bg-violet-900/60 text-violet-300" : "bg-amber-900/60 text-amber-300";
  return <span className={`mr-1 rounded px-1.5 py-0.5 ${c}`}>{kind}</span>;
}

function FlowLegend({ isPitch }: { isPitch: boolean }) {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[300px] flex-col gap-1 rounded-lg bg-zinc-900/85 px-3 py-2 text-xs text-zinc-300">
      <div className="flex items-center gap-2">
        <span className="h-2 w-24 shrink-0 rounded" style={{ background: THERMAL_CSS }} />
        <span>에너지 유입 (낮음 → 최고)</span>
      </div>
      <p className="leading-relaxed text-zinc-400">
        밝은 부위로 에너지가 지금 들어옵니다. 몸 안의 점은 땅 → 골반 → 몸통 → 팔 → 손 방향으로 흐릅니다.
        {isPitch ? " 관절 빛은 관절 에너지 전달량(계산)입니다." : " 관절 빛은 다음 분절의 에너지 유입(추정)입니다."}
      </p>
    </div>
  );
}

function Legend({ hasForce }: { hasForce: boolean }) {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 flex flex-col gap-1 rounded-lg bg-zinc-900/80 px-3 py-2 text-xs text-zinc-300">
      <div className="flex items-center gap-2">
        <span className="h-2 w-24 rounded" style={{ background: "linear-gradient(90deg,#3b82f6,#facc15,#ef4444)" }} />
        <span>분절 에너지 (낮음 → 최고)</span>
      </div>
      {hasForce && (
        <div className="flex items-center gap-2">
          <span className="h-2 w-6 rounded bg-green-500" />
          <span>지면 반력 (1 BW = 35 cm)</span>
        </div>
      )}
    </div>
  );
}
