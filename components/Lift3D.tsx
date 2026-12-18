"use client";

// 3D 보정(실험) 카드입니다. 기본 결과는 바꾸지 않고, 보정한 3D로 다시 계산한 값을 옆에 보여 줍니다.
// 검증(렌더링한 프로 시행 영상 2개, 5회 분석)에서 몸통 45° 회전 시각은 기본 분석이 약 70 ms 일렀고,
// 3D 보정은 대부분 ±20 ms 안이었습니다. 스윙의 골반 45° 회전은 기본 분석이 더 정확했습니다(±5 ms vs ±15 ms).

import { useEffect, useMemo, useState } from "react";
import { POST_EVENT_MS, computeChain, type ChainResult } from "@/lib/chain";
import { LIFT_MODEL_MB, liftErrorText, liftExtraction, loadLiftModel } from "@/lib/lift3d";
import { toChainInput, type Extraction, type MotionKind, type Side } from "@/lib/pose";
import { Badge, Button, Card, CardHeader, EvidenceBadge } from "./ui";

type State =
  | { kind: "idle" }
  | { kind: "loading"; pct: number }
  | { kind: "running" }
  | { kind: "done"; lifted: Extraction; ms: number }
  | { kind: "error"; message: string };

type Row = {
  label: string;
  unit: string;
  anchor?: boolean; // 손 최고 속도 기준 시각인지
  get: (r: ChainResult) => number | null;
  better: "3d" | "base" | "none";
  note: string;
};

function rows(motion: MotionKind): Row[] {
  return [
    {
      label: "골반 45° 회전 시각",
      unit: "ms",
      anchor: true,
      get: (r) => r.turn.pelvis,
      better: motion === "pitch" ? "3d" : "base",
      note: motion === "pitch" ? "검증: 기본 +51 ms, 3D −15 ms" : "검증: 기본 ±5 ms, 3D ±15 ms",
    },
    {
      label: "몸통 45° 회전 시각",
      unit: "ms",
      anchor: true,
      get: (r) => r.turn.torso,
      better: "3d",
      note: motion === "pitch" ? "검증: 기본 +18 ms, 3D −8 ms" : "검증: 기본 약 −70 ms, 3D 대부분 ±20 ms",
    },
    {
      label: "골반 → 몸통 회전 간격",
      unit: "ms",
      get: (r) => r.turn.torso - r.turn.pelvis,
      better: "3d",
      note: "몸통이 골반보다 얼마나 늦게 도는지",
    },
    {
      label: "최대 골반-어깨 분리각",
      unit: "°",
      get: (r) => r.sepMaxDeg,
      better: "none",
      note: "둘 다 실제보다 25~40° 작게 나옴. 참고만",
    },
  ];
}

export default function Lift3D({
  ex,
  motion,
  side,
  base,
  onResult,
}: {
  ex: Extraction;
  motion: MotionKind;
  side: Side;
  base: ChainResult;
  onResult: (r: ChainResult | null) => void;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });

  const lifted = state.kind === "done" ? state.lifted : null;
  const res = useMemo(() => {
    if (!lifted) return null;
    // 기준 시점(손 최고 속도)과 앞발 착지는 기본 분석 값을 그대로 씁니다. 두 값은 검증에서 이미 잘 맞았습니다.
    // 그래서 두 열의 차이는 회전 추정의 차이만 보여 줍니다.
    return computeChain(toChainInput(lifted, motion, side), {
      eventHintIdx: base.eventIdx,
      footHintIdx: base.footIdx,
      postEventMs: POST_EVENT_MS[motion],
    });
  }, [lifted, motion, side, base.eventIdx, base.footIdx]);

  useEffect(() => {
    onResult(res);
  }, [res, onResult]);

  const run = async () => {
    try {
      setState({ kind: "loading", pct: 0 });
      const model = await loadLiftModel((l, t) => setState({ kind: "loading", pct: Math.min(99, Math.round((l / t) * 100)) }));
      setState({ kind: "running" });
      await new Promise((r) => setTimeout(r, 30)); // 화면 갱신
      const t0 = performance.now();
      const out = await liftExtraction(ex, model);
      setState({ kind: "done", lifted: out, ms: performance.now() - t0 });
    } catch (e) {
      console.error("[3D 보정]", e);
      setState({ kind: "error", message: liftErrorText(e) });
    }
  };

  const fmt = (v: number | null, unit: string) =>
    v === null || !Number.isFinite(v) ? "—" : unit === "ms" ? `${v > 0 ? "+" : ""}${Math.round(v)}` : `${Math.round(v)}`;

  return (
    <Card as="section">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            3D 보정 <Badge tone="violet">실험</Badge>
          </span>
        }
        hint="관절 화면 좌표를 시간 흐름까지 보는 3D 모델(MotionBERT)로 다시 계산합니다. 몸통 회전 시각은 기본 분석보다 모션캡처에 가까웠습니다. 위의 판정은 바꾸지 않습니다."
      />
      <div className="px-4 pb-4 pt-4 md:px-5 md:pb-5">
        {state.kind === "idle" && (
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="primary" onClick={run}>
              3D 보정 실행
            </Button>
            <span className="text-xs text-ink-3">처음 한 번 모델 {LIFT_MODEL_MB} MB를 받습니다(Wi‑Fi 권장). 영상은 기기 밖으로 나가지 않습니다.</span>
          </div>
        )}
        {(state.kind === "loading" || state.kind === "running") && (
          <div className="flex flex-col gap-2" role="status" aria-live="polite">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
              <div
                className="h-full rounded-full bg-violet-400 transition-[width]"
                style={{ width: state.kind === "loading" ? `${state.pct}%` : "100%" }}
              />
            </div>
            <span className="text-xs text-ink-3">
              {state.kind === "loading" ? `모델을 받습니다 ${state.pct}%` : "3D 좌표를 계산합니다. 몇 초 걸립니다."}
            </span>
          </div>
        )}
        {state.kind === "error" && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-rose-300">{state.message}</span>
            <Button size="sm" onClick={run}>다시 시도</Button>
          </div>
        )}
        {state.kind === "done" && res && (
          <div className="flex flex-col gap-3">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead className="text-xs text-ink-3">
                  <tr>
                    <th className="py-2 pr-3 font-medium">지표</th>
                    <th className="py-2 pr-3 text-right font-medium">기본</th>
                    <th className="py-2 pr-3 text-right font-medium">3D 보정</th>
                    <th className="py-2 font-medium">검증 결과</th>
                  </tr>
                </thead>
                <tbody>
                  {rows(motion).map((r) => (
                    <tr key={r.label} className="border-t border-line text-ink-2">
                      <td className="py-2 pr-3 text-ink">
                        {r.label} <span className="text-xs text-ink-3">({r.anchor ? "손 최고 속도 기준 ms" : r.unit})</span>
                      </td>
                      <td className={`py-2 pr-3 text-right tabular-nums ${r.better === "base" ? "font-semibold text-ink" : ""}`}>{fmt(r.get(base), r.unit)}</td>
                      <td className={`py-2 pr-3 text-right tabular-nums ${r.better === "3d" ? "font-semibold text-violet-300" : ""}`}>{fmt(r.get(res), r.unit)}</td>
                      <td className="py-2 text-xs text-ink-3">{r.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] leading-relaxed text-ink-3">
              모든 값은 <EvidenceBadge kind="추정" /> 굵은 값이 검증에서 더 정확했던 쪽입니다. 검증은 렌더링한 프로 시행 2개뿐이라 확정이 아닙니다.
              계산 {(state.ms / 1000).toFixed(1)}초. 모델: MotionBERT(Apache-2.0), Human3.6M 학습 가중치(비상업 연구용).
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}
