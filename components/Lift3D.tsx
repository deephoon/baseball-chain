"use client";

// 3D 보정(실험) 카드. 기본 결과는 바꾸지 않고, 보정한 3D로 다시 계산한 값을 옆에 보여 줌
// 검증(렌더링한 측정 선수 영상 2개, 5회 분석): 몸통 45° 회전 시각은 기본 분석이 약 70 ms 이름, 3D 보정은 대부분 ±20 ms 안
// 스윙 골반 45° 회전은 기본 분석이 더 정확(±5 ms vs ±15 ms)

import { useEffect, useMemo, useState } from "react";
import { POST_EVENT_MS, computeChain, type ChainResult } from "@/lib/chain";
import { LIFT_MODEL_MB, liftErrorText, liftExtraction, loadLiftModel } from "@/lib/lift3d";
import { toChainInput, type Extraction, type MotionKind, type Side } from "@/lib/pose";
import { Badge, Button, Card, ErrorState, EvidenceBadge, Spinner, TableRegion, cx } from "./ui";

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
      note: "몸통이 골반보다 늦게 도는 시간",
    },
    {
      label: "골반–어깨 최대 분리각",
      unit: "°",
      get: (r) => r.sepMaxDeg,
      better: "none",
      note: "둘 다 실제보다 25~40° 작게 나와요. 참고만 해 주세요.",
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
    // 기준 시점(손 최고 속도)과 앞발 착지는 기본 분석 값 그대로 씀(두 값은 검증에서 이미 잘 맞음)
    // 그래서 두 열의 차이 = 회전 추정의 차이만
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
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="lift-title">
      <div>
        <h2 id="lift-title" className="flex items-center gap-2 text-h3 text-ink">
          3D 보정 <Badge>실험</Badge>
        </h2>
        <p className="mt-1 text-sup text-ink-3">
          화면 속 관절 좌표를 시간 흐름까지 함께 보는 3D 모델(MotionBERT)로 다시 계산해요. 몸통 회전 시각은 기본 분석보다 모션캡처에 가까웠어요. 위 판정은 바뀌지 않아요.
        </p>
      </div>
      {state.kind === "idle" && (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="md" onClick={run}>
            3D 보정 실행
          </Button>
          <span className="text-sup text-ink-3">처음 한 번 모델 {LIFT_MODEL_MB} MB를 받아요(Wi‑Fi 권장). 영상은 기기 밖으로 나가지 않아요.</span>
        </div>
      )}
      {(state.kind === "loading" || state.kind === "running") && (
        <div className="card-inset flex flex-col gap-2.5 p-3.5" role="status" aria-live="polite">
          <span className="flex items-center gap-2 text-h4 text-ink">
            <Spinner />
            {state.kind === "loading" ? `모델을 받는 중이에요 ${state.pct}%` : "3D 좌표를 계산하는 중이에요. 몇 초 걸려요."}
          </span>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
            <div
              className="h-full rounded-full bg-[linear-gradient(90deg,var(--brand-primary),var(--brand-gold))] transition-[width] duration-[180ms] ease-out"
              style={{ width: state.kind === "loading" ? `${state.pct}%` : "100%" }}
            />
          </div>
        </div>
      )}
      {state.kind === "error" && (
        <ErrorState
          title="3D 보정을 하지 못했어요"
          detail={state.message}
          action={
            <Button size="sm" onClick={run}>
              다시 시도
            </Button>
          }
        />
      )}
      {state.kind === "done" && res && (
        <div className="flex flex-col gap-3">
          <TableRegion label="기본 분석과 3D 보정 비교 표" className="rounded-el border border-line">
            <table className="tbl tbl-responsive">
              <caption className="sr-only">기본 분석과 3D 보정 비교. 굵은 값이 검증에서 더 정확했던 쪽</caption>
              <thead>
                <tr>
                  <th scope="col">지표</th>
                  <th scope="col" className="ra">
                    기본
                  </th>
                  <th scope="col" className="ra">
                    3D 보정
                  </th>
                  <th scope="col">검증 결과</th>
                </tr>
              </thead>
              <tbody>
                {rows(motion).map((r) => (
                  <tr key={r.label}>
                    <td className="h-auto! py-3! whitespace-normal!">
                      <span className="text-h4 text-ink">{r.label}</span> <span className="text-sup text-ink-3">({r.anchor ? "손 최고 속도 기준 ms" : r.unit})</span>
                    </td>
                    <td data-label="기본" className={cx("ra", r.better === "base" ? "font-bold text-ink" : "text-ink-2")}>
                      <span className="font-mono tabular-nums">{fmt(r.get(base), r.unit)}</span>
                      {r.better === "base" && <span className="sr-only"> (검증에서 더 정확)</span>}
                    </td>
                    <td data-label="3D 보정" className={cx("ra", r.better === "3d" ? "font-bold text-ink" : "text-ink-2")}>
                      <span className="font-mono tabular-nums">{fmt(r.get(res), r.unit)}</span>
                      {r.better === "3d" && <span className="sr-only"> (검증에서 더 정확)</span>}
                    </td>
                    <td data-label="검증 결과" className="text-sup text-ink-3">
                      {r.note}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableRegion>
          <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
            <EvidenceBadge kind="추정" /> 모든 값은 영상 추정이에요. 굵은 값이 검증에서 더 정확했던 쪽이고, 검증은 측정 선수 기록을 3D로 만든 영상 2건뿐이라 단정하기 어려워요. 계산{" "}
            {(state.ms / 1000).toFixed(1)}초. 모델: MotionBERT(Apache-2.0), Human3.6M 학습 가중치(비상업 연구용).
          </p>
        </div>
      )}
    </Card>
  );
}
