"use client";

// 진단 결과를 기록으로 남기는 카드. 구속 · 타구 속도 같은 결과값을 함께 적으면
// 나중에 "동작 지표 ↔ 결과"를 개인 단위로 나란히 볼 수 있음
// 영상은 저장하지 않음. 추정 지표와 입력값만 저장(R-02)

import { useRef, useState } from "react";
import type { ChainResult } from "@/lib/chain";
import { politeReason } from "@/lib/field";
import type { MotionKind, Side } from "@/lib/pose";
import {
  CHAIN_ALGO_VERSION,
  OUTCOME_RANGE,
  metricsFromResult,
  newId,
  saveCloud,
  toKmh,
  today,
  upsertLocal,
  type OutcomeSource,
  type PitchContext,
  type PoseModel,
  type SessionRecord as Rec,
  type SwingKind,
  type Zone,
} from "@/lib/session";
import { useSpeedUnit } from "./Speed";
import ZonePad from "./ZonePad";
import { Badge, Button, Card, ErrorState, EvidenceBadge, Segmented, cx } from "./ui";

// 영상 스윙의 공 결과(선택). 존 지도와 "약점 칸에서 내 동작 차이" 비교에 씀
type SwingOutcome = "none" | "take" | "whiff" | "foul" | "in_play";
const OUTCOME_OPTS: { value: SwingOutcome; label: string }[] = [
  { value: "none", label: "안 적음" },
  { value: "take", label: "지켜봄" },
  { value: "whiff", label: "헛스윙" },
  { value: "foul", label: "파울" },
  { value: "in_play", label: "인플레이" },
];

type Unit = "kmh" | "mph";
// saving = 기기 저장 중(버튼 잠금은 이때만). saved = 기기 저장 끝, cloud는 클라우드 단계
// cloud: pending 올리는 중 · done 완료 · failed 실패(reason) · deleted 저장 대기 중 '내 기록'에서 지워 업로드 건너뜀(다시 누르면 같은 id로 다시 만듦)
type Status = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; cloud: "pending" | "done" | "failed" | "deleted"; reason?: string } | { kind: "failed" };

const SOURCE_LABEL: Record<OutcomeSource, string> = {
  radar: "스피드건",
  app: "폰 앱",
  sensor: "배트 센서",
  other: "기타",
};

// 저장 버튼 문구: 처음 · 저장 중 · 지운 뒤(다시 저장) · 저장 뒤(고친 내용 저장)
function saveLabel(s: Status): string {
  if (s.kind === "saving") return "저장 중…";
  if (s.kind === "saved") return s.cloud === "deleted" ? "다시 저장" : "고친 내용 저장";
  return "기록 저장";
}

export default function SessionRecord({
  res,
  motion,
  side,
  realHz,
  fileFps,
  frameCount,
  detectRate,
  poseModel,
  manualEvents,
  liftedRes,
}: {
  res: ChainResult;
  motion: MotionKind;
  side: Side;
  realHz: number;
  fileFps: number | null;
  frameCount: number;
  detectRate: number;
  poseModel: PoseModel;
  manualEvents: boolean;
  liftedRes: ChainResult | null;
}) {
  // 같은 결과를 고쳐 저장하면 같은 기록을 덮어씀
  const [id] = useState(newId);
  const [recordedOn, setRecordedOn] = useState(today);
  const [label, setLabel] = useState("");
  const [swingKind, setSwingKind] = useState<SwingKind>("ball");
  // 입력 단위 첫값은 전역 속도 단위(헤더 스위치)
  const globalUnit = useSpeedUnit();
  const [unit, setUnit] = useState<Unit>(globalUnit);
  const [pitchSpeed, setPitchSpeed] = useState("");
  const [exitVelo, setExitVelo] = useState("");
  const [batSpeed, setBatSpeed] = useState("");
  const [source, setSource] = useState<OutcomeSource>("radar");
  const [note, setNote] = useState("");
  const [zone, setZone] = useState<Zone | null>(null);
  const [outcome, setOutcome] = useState<SwingOutcome>("none");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  // 마지막 저장 번호. 앞 저장의 클라우드 결과가 늦게 와도 뒤 저장 상태를 덮지 않게 함
  const saveSeq = useRef(0);

  const parse = (s: string, key: keyof typeof OUTCOME_RANGE): { v: number | null; bad: boolean } => {
    if (!s.trim()) return { v: null, bad: false };
    const n = Number(s.replace(",", "."));
    if (!Number.isFinite(n)) return { v: null, bad: true };
    const kmh = toKmh(n, unit);
    const [lo, hi] = OUTCOME_RANGE[key];
    return { v: Math.round(kmh * 10) / 10, bad: kmh < lo || kmh > hi };
  };
  const ps = parse(pitchSpeed, "pitchSpeedKmh");
  const ev = parse(exitVelo, "exitVeloKmh");
  const bs = parse(batSpeed, "batSpeedKmh");
  const showPitch = motion === "pitch";
  const showExit = motion === "swing" && swingKind !== "empty";
  const showBat = motion === "swing";
  const anyBad = (showPitch && ps.bad) || (showExit && ev.bad) || (showBat && bs.bad);
  const hasOutcome = (showPitch && ps.v !== null) || (showExit && ev.v !== null) || (showBat && bs.v !== null);

  // 실제 공을 친 스윙에서 칸을 고른 경우만 상황을 남김
  const showContext = motion === "swing" && swingKind === "ball";
  const context: PitchContext | undefined =
    showContext && zone ? { setting: null, zone, pitchType: null, swingResult: outcome === "none" ? null : outcome, contactQuality: null, intendedZone: null } : undefined;

  const save = async () => {
    const seq = ++saveSeq.current;
    setStatus({ kind: "saving" });
    const rec: Rec = {
      id,
      createdAt: new Date().toISOString(),
      recordedOn,
      label: label.trim().slice(0, 40) || null,
      source: "video",
      captureId: null,
      repIndex: null,
      motion,
      side,
      swingKind: motion === "swing" ? swingKind : null,
      realHz,
      fileFps,
      frameCount,
      detectRate: Math.round(detectRate * 1000) / 1000,
      poseModel,
      algoVersion: CHAIN_ALGO_VERSION,
      metrics: metricsFromResult(res, manualEvents, liftedRes),
      pitchSpeedKmh: showPitch ? ps.v : null,
      exitVeloKmh: showExit ? ev.v : null,
      batSpeedKmh: showBat ? bs.v : null,
      outcomeSource: hasOutcome ? source : null,
      context,
      note: note.trim().slice(0, 500) || null,
      cloud: "local",
    };
    // 기기 저장이 실패하면 클라우드로만 보내지 않음(기기 기록이 기준)
    let stored: Rec;
    try {
      stored = await upsertLocal(rec);
    } catch {
      setStatus({ kind: "failed" });
      return;
    }
    // 기기 저장이 끝나면 바로 알리고 버튼을 풂. 클라우드 결과는 뒤에 덧붙임(앞선 클라우드 작업 대기 · 시간 제한까지 걸릴 수 있음)
    if (seq === saveSeq.current) setStatus({ kind: "saved", cloud: "pending" });
    // 완료 표시(saved)는 saveCloud가 기기 기록이 그대로일 때만 함. 저장 중 '내 기록'에서 지우면 되살리지 않고 건너뜀(skipped)
    // 클라우드 호출이 예외로 끝나도 기기 기록은 저장됨 → 기기에만 저장으로 안내
    let next: Status;
    try {
      const c = await saveCloud(stored);
      next = !c.ok ? { kind: "saved", cloud: "failed", reason: c.reason } : c.skipped ? { kind: "saved", cloud: "deleted" } : { kind: "saved", cloud: "done" };
    } catch {
      next = { kind: "saved", cloud: "failed", reason: "클라우드 작업 중 오류가 생겼어요." };
    }
    if (seq === saveSeq.current) setStatus(next);
  };

  const unitLabel = unit === "kmh" ? "km/h" : "mph";

  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="record-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[260px]">
          <h2 id="record-title" className="flex items-center gap-2 text-h3 text-ink">
            이 결과 기록하기 <Badge>선택</Badge>
          </h2>
          <p className="mt-1 text-sup text-ink-3">
            구속이나 타구 속도를 함께 적으면, 기록이 쌓일수록 내 동작과 결과를 나란히 볼 수 있어요. 영상은 저장하지 않아요.
          </p>
        </div>
      </div>
      <div className="grid gap-5 tablet:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sup text-ink-3">
              촬영한 날
              <input type="date" className="input w-full" value={recordedOn} max={today()} onChange={(e) => setRecordedOn(e.target.value || today())} />
            </label>
            <label className="flex flex-col gap-1.5 text-sup text-ink-3">
              이름(선택)
              <input className="input w-full" value={label} maxLength={40} placeholder="예: 김민수, 나" onChange={(e) => setLabel(e.target.value)} />
            </label>
          </div>
          {motion === "swing" && (
            <div className="flex flex-col gap-1.5 text-sup text-ink-3">
              스윙 종류
              <Segmented
                label="스윙 종류"
                value={swingKind}
                onChange={setSwingKind}
                options={[
                  { value: "ball", label: "실제 타격" },
                  { value: "tee", label: "티배팅" },
                  { value: "empty", label: "빈 스윙" },
                ]}
              />
            </div>
          )}
          {showContext && (
            <div className="flex flex-col gap-2 text-sup text-ink-3">
              공이 들어온 칸과 결과(선택) · 빠른 기록의 존 지도에 함께 쌓여요
              <ZonePad label="공이 들어온 칸" size="sm" value={zone} onPick={(z) => setZone(zone === z ? null : z)} />
              {zone && <Segmented label="결과" value={outcome} onChange={setOutcome} options={OUTCOME_OPTS} className="flex-wrap" />}
            </div>
          )}
          <label className="flex flex-col gap-1.5 text-sup text-ink-3">
            메모(선택)
            <textarea
              className="input h-16 w-full resize-none py-2"
              value={note}
              maxLength={500}
              placeholder="예: 앞발 늦게 딛기 연습 후"
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sup text-ink-3">결과값(선택) · 직접 잰 값</span>
            <Segmented
              label="입력 단위"
              value={unit}
              onChange={setUnit}
              options={[
                { value: "kmh", label: "km/h" },
                { value: "mph", label: "mph" },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {showPitch && <OutcomeInput label="구속" unit={unitLabel} value={pitchSpeed} onChange={setPitchSpeed} bad={ps.bad} />}
            {showExit && <OutcomeInput label="타구 속도" unit={unitLabel} value={exitVelo} onChange={setExitVelo} bad={ev.bad} />}
            {showBat && <OutcomeInput label="배트 속도" unit={unitLabel} value={batSpeed} onChange={setBatSpeed} bad={bs.bad} />}
          </div>
          {hasOutcome && (
            <div className="flex flex-col gap-1.5 text-sup text-ink-3">
              잰 방법
              <Segmented
                label="잰 방법"
                value={source}
                onChange={setSource}
                options={(Object.keys(SOURCE_LABEL) as OutcomeSource[]).map((k) => ({ value: k, label: SOURCE_LABEL[k] }))}
                className="flex-wrap"
              />
            </div>
          )}
          {anyBad && <ErrorState title="값이 입력 범위를 벗어났어요" detail="단위(km/h, mph)를 확인해 주세요." />}
          <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
            함께 저장하는 영상 지표: 앞발 착지 → 손 시각, 골반 · 몸통 회전 시각(ms), 분리각, 앞무릎 각도. 모두 <EvidenceBadge kind="추정" /> 값이에요.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <Button variant="primary" size="md" disabled={anyBad || status.kind === "saving"} onClick={save}>
          {saveLabel(status)}
        </Button>
        <span role="status" aria-live="polite" className="text-sup text-ink-3">
          {status.kind === "saved" &&
            (status.cloud === "pending" ? (
              <span>
                <span className="font-semibold text-ink">이 기기에 저장했어요</span> · 클라우드에 올리는 중…
              </span>
            ) : status.cloud === "done" ? (
              <span className="text-ink">저장했어요 · 이 기기와 클라우드</span>
            ) : status.cloud === "deleted" ? (
              <span>저장하는 동안 지운 기록이라 클라우드에 올리지 않았어요.</span>
            ) : (
              <span>
                <span className="font-semibold text-ink">이 기기에만 저장했어요</span> · {politeReason(status.reason ?? "")}
              </span>
            ))}
          {status.kind === "idle" && "저장한 기록은 아래 ‘내 기록’에서 보고 CSV로 내려받을 수 있어요."}
          {status.kind === "failed" && <span className="font-semibold text-range-out">이 기기에 저장하지 못했어요. 브라우저 저장 공간과 사생활 보호 모드를 확인해 주세요.</span>}
        </span>
      </div>
    </Card>
  );
}

function OutcomeInput({ label, unit, value, onChange, bad }: { label: string; unit: string; value: string; onChange: (v: string) => void; bad: boolean }) {
  return (
    <label className="flex flex-col gap-1.5 text-sup text-ink-3">
      {label}
      <span className="relative">
        <input
          inputMode="decimal"
          className={cx("input w-full pr-14 tabular-nums", bad && "border-range-out")}
          value={value}
          placeholder="비워 두기 가능"
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={bad}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sup text-ink-3">{unit}</span>
      </span>
    </label>
  );
}
