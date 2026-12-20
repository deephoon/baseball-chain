"use client";

// 내 진단 기록 목록입니다. 결과값(구속·타구 속도)을 적은 기록이 쌓이면
// 영상 지표와 결과의 관계를 점그림으로 보여 줍니다. 기록 수가 적으면 해석하지 말라고 안내합니다.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  recordsError,
  recordsServerSnapshot,
  recordsSnapshot,
  removeRecord,
  subscribeRecords,
  syncCloud,
  toCsv,
  type SessionRecord,
} from "@/lib/session";
import { zoneName } from "./ZonePad";
import { Badge, Button, Card, CardHeader, EvidenceBadge, Segmented } from "./ui";

type XKey = "pelvisTurn" | "gapTorsoPelvis" | "gapArmTorso" | "footMs" | "sepMaxDeg" | "kneeEventDeg";
const X_OPTS: { value: XKey; label: string; unit: string; get: (r: SessionRecord) => number | null }[] = [
  { value: "gapTorsoPelvis", label: "골반→몸통 간격", unit: "ms", get: (r) => r.metrics?.gapsMs.torsoPelvis ?? null },
  { value: "gapArmTorso", label: "몸통→팔 간격", unit: "ms", get: (r) => r.metrics?.gapsMs.armTorso ?? null },
  { value: "pelvisTurn", label: "골반 45° 회전(이벤트 전)", unit: "ms", get: (r) => (r.metrics?.turnMs ? -r.metrics.turnMs.pelvis : null) },
  { value: "footMs", label: "착지→이벤트", unit: "ms", get: (r) => (r.metrics?.footMs == null ? null : -r.metrics.footMs) },
  { value: "sepMaxDeg", label: "최대 분리각", unit: "°", get: (r) => r.metrics?.sepMaxDeg ?? null },
  { value: "kneeEventDeg", label: "이벤트 때 앞무릎", unit: "°", get: (r) => r.metrics?.kneeEventDeg ?? null },
];

function outcomeOf(r: SessionRecord): { v: number; label: string } | null {
  if (r.motion === "pitch" && r.pitchSpeedKmh !== null) return { v: r.pitchSpeedKmh, label: "구속" };
  if (r.motion === "swing" && r.exitVeloKmh !== null) return { v: r.exitVeloKmh, label: "타구 속도" };
  if (r.motion === "swing" && r.batSpeedKmh !== null) return { v: r.batSpeedKmh, label: "배트 속도" };
  return null;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

const MOTION_LABEL = { swing: "타격", pitch: "투구" } as const;
const KIND_LABEL = { ball: "실제 타격", tee: "티 배팅", empty: "빈 스윙" } as const;
const SWING_LABEL = { take: "지켜봄", whiff: "헛스윙", foul: "파울", in_play: "인플레이" } as const;
const QUALITY_LABEL = { weak: "약한 타구", medium: "보통 타구", hard: "강한 타구" } as const;

// 칸 · 결과 한 줄. 투수는 "노림 칸 → 들어간 칸"
function zoneOf(r: SessionRecord): string {
  const c = r.context;
  if (!c?.zone) return "—";
  const where = c.intendedZone ? `노림 ${zoneName(c.intendedZone)} → ${zoneName(c.zone)}` : zoneName(c.zone);
  const what = c.contactQuality ? QUALITY_LABEL[c.contactQuality] : c.swingResult ? SWING_LABEL[c.swingResult] : null;
  return what ? `${where} · ${what}` : where;
}

export default function SessionHistory() {
  const list = useSyncExternalStore(subscribeRecords, recordsSnapshot, recordsServerSnapshot);
  const storeError = useSyncExternalStore(subscribeRecords, recordsError, () => null);
  const [motion, setMotion] = useState<"swing" | "pitch">("swing");
  const [xKey, setXKey] = useState<XKey>("pelvisTurn");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  // 표는 영상 기록 · 손 기록 모두(보고 지울 수 있게). 점그림은 영상 지표가 있는 기록만
  const rows = useMemo(() => list.filter((r) => r.motion === motion), [list, motion]);
  const videoRows = useMemo(() => rows.filter((r) => r.metrics !== null), [rows]);

  // 화면을 열 때 한 번 클라우드와 맞춤(못 올린 기록 올리기 + 같은 기기 계정의 기록 받아 오기)
  useEffect(() => {
    let alive = true;
    void syncCloud().then((s) => {
      if (alive && !s.ok) setSyncNote(s.reason);
    });
    return () => {
      alive = false;
    };
  }, []);

  const syncLine = syncNote && <p className="mx-4 mt-3 text-xs text-ink-3 md:mx-5">클라우드와 맞추지 못함 · {syncNote} 기기 기록은 그대로 남아 있습니다.</p>;

  // 기록이 없어도 동기화 실패 사유는 보임(받아 오기 실패로 비어 보이는 경우 구분)
  if (list.length === 0) {
    return (
      <Card as="section">
        <CardHeader title="내 기록" hint="진단 결과를 저장하면 여기에 쌓입니다. 영상은 저장하지 않고, 추정 지표와 입력한 결과값만 저장합니다." />
        {syncLine}
        <p className="px-4 pb-4 pt-3 text-sm text-ink-3 md:px-5">{storeError ?? "아직 저장한 기록이 없습니다."}</p>
      </Card>
    );
  }

  const download = () => {
    const blob = new Blob([toCsv(list)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `baseball-chain-records-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // 기기에서 먼저 지움. 클라우드는 뒤에서 지우고, 실패하면 다음 동기화 때 다시 지움
  const remove = async (r: SessionRecord) => {
    setDeleteError(null);
    await removeRecord(r.id).catch(() => setDeleteError(`${r.recordedOn} 기록을 이 기기에서 지우지 못했습니다. 다시 시도하세요.`));
  };

  return (
    <Card as="section">
      <CardHeader
        title="내 기록"
        hint="이 기기에 저장한 진단 기록과 빠른 기록(손 기록)입니다. 점그림은 영상 기록만 씁니다. CSV로 내려받아 다른 기록과 합칠 수 있습니다."
        right={
          <div className="flex items-center gap-2">
            <Segmented label="동작" value={motion} onChange={setMotion} options={[{ value: "swing", label: "타격" }, { value: "pitch", label: "투구" }]} />
            <Button size="sm" onClick={download}>CSV</Button>
          </div>
        }
      />
      {deleteError && (
        <p role="alert" className="mx-4 mt-3 rounded-lg border border-ink-3 bg-raised px-3 py-2 text-xs text-ink md:mx-5">
          {deleteError}
        </p>
      )}
      {syncLine}
      <div className="grid gap-5 px-4 pb-4 pt-4 md:px-5 md:pb-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Relation rows={videoRows} xKey={xKey} setXKey={setXKey} />
        <div className="max-h-80 overflow-auto rounded-lg ring-1 ring-inset ring-line">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-surface text-ink-3">
              <tr>
                <th className="px-3 py-2 font-medium">날짜</th>
                <th className="px-3 py-2 font-medium">이름</th>
                <th className="px-3 py-2 font-medium">칸 · 결과</th>
                <th className="px-3 py-2 text-right font-medium">착지→손</th>
                <th className="px-3 py-2 text-right font-medium">결과(km/h)</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-ink-3">{MOTION_LABEL[motion]} 기록이 없습니다.</td>
                </tr>
              )}
              {rows.map((r) => {
                const o = outcomeOf(r);
                return (
                  <tr key={r.id} className="border-t border-line text-ink-2">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{r.recordedOn}</td>
                    <td className="px-3 py-2">
                      {r.source === "manual" ? <span className="text-ink-3">손 기록</span> : (r.label ?? "—")}
                      {r.source !== "manual" && r.swingKind && <span className="ml-1 text-ink-3">· {KIND_LABEL[r.swingKind]}</span>}
                      {r.poseModel?.includes("motionbert") && <Badge tone="neutral" className="ml-1">3D 보정</Badge>}
                    </td>
                    <td className="px-3 py-2">{zoneOf(r)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.metrics?.footMs == null ? "—" : `${Math.round(-r.metrics.footMs)} ms`}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{o ? `${o.label} ${o.v}` : "—"}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        className="text-ink-3 hover:text-ink hover:underline"
                        aria-label={`${r.recordedOn} 기록 지우기`}
                        onClick={() => remove(r)}
                      >
                        지우기
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}

function Relation({ rows, xKey, setXKey }: { rows: SessionRecord[]; xKey: XKey; setXKey: (k: XKey) => void }) {
  const opt = X_OPTS.find((o) => o.value === xKey)!;
  // 같은 결과 종류끼리만 비교합니다(구속 / 타구 속도 / 배트 속도).
  const pts = useMemo(() => {
    const all = rows
      .map((r) => ({ x: opt.get(r), o: outcomeOf(r) }))
      .filter((p): p is { x: number; o: { v: number; label: string } } => p.x !== null && Number.isFinite(p.x) && p.o !== null);
    const label = all[0]?.o.label;
    return all.filter((p) => p.o.label === label).map((p) => ({ x: p.x, y: p.o.v, label: p.o.label }));
  }, [rows, opt]);

  const W = 560, H = 240, P = 36;
  const n = pts.length;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const [x0, x1] = n ? [Math.min(...xs), Math.max(...xs)] : [0, 1];
  const [y0, y1] = n ? [Math.min(...ys), Math.max(...ys)] : [0, 1];
  const sx = (v: number) => P + ((v - x0) / (x1 - x0 || 1)) * (W - 2 * P);
  const sy = (v: number) => H - P - ((v - y0) / (y1 - y0 || 1)) * (H - 2 * P);
  const r = n >= 3 ? pearson(xs, ys) : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
        <span>가로축</span>
        <select
          className="h-7 rounded-md bg-canvas/70 px-2 text-xs text-ink ring-1 ring-inset ring-line"
          value={xKey}
          onChange={(e) => setXKey(e.target.value as XKey)}
        >
          {X_OPTS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <span>세로축 {pts[0]?.label ?? "결과값"}</span>
        <EvidenceBadge kind="추정" />
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-lg bg-canvas/50 ring-1 ring-inset ring-line" role="img" aria-label={`${opt.label}와 결과값의 관계`}>
        <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="currentColor" className="text-line-strong" />
        <line x1={P} y1={P} x2={P} y2={H - P} stroke="currentColor" className="text-line-strong" />
        {n >= 3 && (
          <>
            <text x={P} y={H - 8} className="fill-ink-3 text-[11px]">{x0.toFixed(0)}{opt.unit}</text>
            <text x={W - P} y={H - 8} textAnchor="end" className="fill-ink-3 text-[11px]">{x1.toFixed(0)}{opt.unit}</text>
            <text x={4} y={P} className="fill-ink-3 text-[11px]">{y1.toFixed(0)}</text>
            <text x={4} y={H - P} className="fill-ink-3 text-[11px]">{y0.toFixed(0)}</text>
          </>
        )}
        {n >= 3 && pts.map((p, i) => (
          <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={5} className="fill-ink/80" />
        ))}
        {n < 3 && (
          <text x={W / 2} y={H / 2} textAnchor="middle" className="fill-ink-3 text-[13px]">
            결과값을 적은 기록이 3개 이상이면 점그림이 나타납니다.
          </text>
        )}
      </svg>
      <p className="text-[11px] leading-relaxed text-ink-3">
        {n < 10
          ? `결과값이 있는 기록 ${n}개. 10개 이상 쌓이기 전에는 관계를 해석하지 마세요.`
          : `결과값이 있는 기록 ${n}개, 상관계수 r = ${r!.toFixed(2)}. 상관은 원인이 아닙니다. 같은 날·같은 조건 기록끼리 비교하면 더 정확합니다.`}
      </p>
    </div>
  );
}
