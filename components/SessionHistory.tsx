"use client";

// 내 기록 목록(/analyze#records). 영상 분석 기록과 빠른 기록(손 기록)을 보고 지우고 CSV로 내려받음
// 결과값(구속 · 타구 속도)을 적은 영상 기록이 쌓이면 영상 지표와 결과를 점그림으로 나란히 보여 줌. 기록이 적으면 해석하지 말라고 안내

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { cloudLines, politeReason } from "@/lib/field";
import { recordsError, recordsServerSnapshot, recordsSnapshot, removeRecord, subscribeRecords, syncCloud, toCsv, type SessionRecord } from "@/lib/session";
import { zoneName } from "./ZonePad";
import { Badge, Button, ButtonLink, Card, EmptyState, ErrorState, EvidenceBadge, Segmented, TableRegion } from "./ui";

type XKey = "pelvisTurn" | "gapTorsoPelvis" | "gapArmTorso" | "footMs" | "sepMaxDeg" | "kneeEventDeg";
const X_OPTS: { value: XKey; label: string; unit: string; get: (r: SessionRecord) => number | null }[] = [
  { value: "gapTorsoPelvis", label: "골반 → 몸통 간격", unit: "ms", get: (r) => r.metrics?.gapsMs.torsoPelvis ?? null },
  { value: "gapArmTorso", label: "몸통 → 팔 간격", unit: "ms", get: (r) => r.metrics?.gapsMs.armTorso ?? null },
  { value: "pelvisTurn", label: "골반 45° 회전(기준 시점 전)", unit: "ms", get: (r) => (r.metrics?.turnMs ? -r.metrics.turnMs.pelvis : null) },
  { value: "footMs", label: "앞발 착지 → 기준 시점", unit: "ms", get: (r) => (r.metrics?.footMs == null ? null : -r.metrics.footMs) },
  { value: "sepMaxDeg", label: "최대 분리각", unit: "°", get: (r) => r.metrics?.sepMaxDeg ?? null },
  { value: "kneeEventDeg", label: "기준 시점 앞무릎 각도", unit: "°", get: (r) => r.metrics?.kneeEventDeg ?? null },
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
  let sxy = 0,
    sxx = 0,
    syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

const MOTION_LABEL = { swing: "타격", pitch: "투구" } as const;
const KIND_LABEL = { ball: "실제 타격", tee: "티배팅", empty: "빈 스윙" } as const;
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
    void syncCloud()
      .then((s) => {
        if (alive && !s.ok) setSyncNote(s.reason);
      })
      .catch(() => {
        if (alive) setSyncNote("클라우드 작업 중 오류가 생겼어요.");
      });
    return () => {
      alive = false;
    };
  }, []);

  const lines = cloudLines(syncNote, null);
  const syncLine = lines.length > 0 && (
    <p role="status" className="flex items-start gap-2 text-sup text-ink-3">
      <span className="dot mt-[5px] bg-range-edge" aria-hidden="true" />
      {lines[0]}
    </p>
  );
  const head = (right?: ReactNode) => (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-[260px]">
        <h2 id="records-title" className="text-h3 text-ink">
          내 기록
        </h2>
        <p className="mt-1 text-sup text-ink-3">
          이 기기에 저장한 영상 분석 기록과 빠른 기록이에요. 점 그래프는 영상 기록만 쓰고, CSV로 내려받아 다른 기록과 합칠 수 있어요. 영상은 저장하지 않아요.
        </p>
      </div>
      {right}
    </div>
  );

  // 기록이 없어도 동기화 실패 사유는 보임(받아 오기 실패로 비어 보이는 경우 구분)
  if (list.length === 0) {
    return (
      <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="records-title">
        {head()}
        {syncLine}
        {storeError ? (
          <ErrorState title="이 기기 기록을 읽지 못했어요" detail={politeReason(storeError)} />
        ) : (
          <EmptyState
            title="아직 저장한 기록이 없어요"
            detail="영상 분석 결과를 저장하거나, 빠른 기록에서 공 하나마다 칸을 누르면 여기에 쌓여요."
            action={
              <ButtonLink href="/report" size="sm">
                빠른 기록 남기기 →
              </ButtonLink>
            }
          />
        )}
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
    await removeRecord(r.id).catch(() => setDeleteError(`${r.recordedOn} 기록을 이 기기에서 지우지 못했어요. 다시 시도해 주세요.`));
  };

  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="records-title">
      {head(
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="동작"
            value={motion}
            onChange={setMotion}
            options={[
              { value: "swing", label: "타격" },
              { value: "pitch", label: "투구" },
            ]}
          />
          <Button size="sm" onClick={download}>
            CSV 내보내기
          </Button>
        </div>,
      )}
      {deleteError && <ErrorState title={deleteError} />}
      {storeError && <ErrorState title="이 기기 기록을 읽지 못했어요" detail={politeReason(storeError)} />}
      {syncLine}
      {/* 표(기록 보기 · 지우기)를 넓게 먼저, 점그림은 그 아래 */}
      <div className="flex flex-col gap-5">
        <TableRegion label={`${MOTION_LABEL[motion]} 기록 표`} className="max-h-[420px] overflow-y-auto rounded-el border border-line">
          <table className="tbl tbl-responsive">
            <caption className="sr-only">
              {MOTION_LABEL[motion]} 기록 {rows.length}건
            </caption>
            <thead>
              <tr>
                <th scope="col">날짜</th>
                <th scope="col">이름</th>
                <th scope="col">칸 · 결과</th>
                <th scope="col" className="ra">
                  착지 → 손
                </th>
                <th scope="col" className="ra">
                  결과 (km/h)
                </th>
                <th scope="col">
                  <span className="sr-only">지우기</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-ink-3">
                    {MOTION_LABEL[motion]} 기록이 없어요.
                  </td>
                </tr>
              )}
              {rows.map((r) => {
                const o = outcomeOf(r);
                return (
                  <tr key={r.id}>
                    <td data-label="날짜" className="text-ink-2">
                      <span className="font-mono tabular-nums">{r.recordedOn}</span>
                    </td>
                    <td data-label="이름" className="text-ink-2">
                      {r.source === "manual" ? <span className="text-ink-3">빠른 기록</span> : (r.label ?? "—")}
                      {r.source !== "manual" && r.swingKind && <span className="ml-1 text-ink-3">· {KIND_LABEL[r.swingKind]}</span>}
                      {r.poseModel?.includes("motionbert") && (
                        <Badge tone="neutral" className="ml-1">
                          3D 보정
                        </Badge>
                      )}
                    </td>
                    <td data-label="칸 · 결과" className="text-ink-2">
                      {zoneOf(r)}
                    </td>
                    <td data-label="착지 → 손" className="ra text-ink-2">
                      <span className="font-mono tabular-nums">{r.metrics?.footMs == null ? "—" : `${Math.round(-r.metrics.footMs)} ms`}</span>
                    </td>
                    <td data-label="결과 (km/h)" className="ra text-ink-2">
                      {o ? (
                        <span>
                          {o.label} <span className="font-mono tabular-nums">{o.v}</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="ra">
                      <Button size="sm" variant="ghost" aria-label={`${r.recordedOn} ${zoneOf(r)} 기록 지우기`} onClick={() => remove(r)}>
                        지우기
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableRegion>
        <div className="w-full max-w-[720px]">
          <Relation rows={videoRows} xKey={xKey} setXKey={setXKey} />
        </div>
      </div>
    </Card>
  );
}

function Relation({ rows, xKey, setXKey }: { rows: SessionRecord[]; xKey: XKey; setXKey: (k: XKey) => void }) {
  const opt = X_OPTS.find((o) => o.value === xKey)!;
  // 같은 결과 종류끼리만 비교(구속 / 타구 속도 / 배트 속도)
  const pts = useMemo(() => {
    const all = rows
      .map((r) => ({ x: opt.get(r), o: outcomeOf(r) }))
      .filter((p): p is { x: number; o: { v: number; label: string } } => p.x !== null && Number.isFinite(p.x) && p.o !== null);
    const label = all[0]?.o.label;
    return all.filter((p) => p.o.label === label).map((p) => ({ x: p.x, y: p.o.v, label: p.o.label }));
  }, [rows, opt]);

  const W = 560,
    H = 240,
    P = 36;
  const n = pts.length;
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y);
  const [x0, x1] = n ? [Math.min(...xs), Math.max(...xs)] : [0, 1];
  const [y0, y1] = n ? [Math.min(...ys), Math.max(...ys)] : [0, 1];
  const sx = (v: number) => P + ((v - x0) / (x1 - x0 || 1)) * (W - 2 * P);
  const sy = (v: number) => H - P - ((v - y0) / (y1 - y0 || 1)) * (H - 2 * P);
  const r = n >= 3 ? pearson(xs, ys) : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sup text-ink-3">
        <label className="flex items-center gap-2">
          가로축
          <select className="select h-7 text-[12px]" value={xKey} onChange={(e) => setXKey(e.target.value as XKey)}>
            {X_OPTS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <span>세로축 {pts[0]?.label ?? "결과값"}</span>
        <EvidenceBadge kind="추정" />
      </div>
      {n >= 3 ? (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-el border border-line bg-inset" role="img" aria-label={`${opt.label} · 결과값 관계, 기록 ${n}건`}>
          <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke="#343445" />
          <line x1={P} y1={P} x2={P} y2={H - P} stroke="#343445" />
          <text x={P} y={H - 8} fill="#8d8da2" fontSize="11">
            {x0.toFixed(0)}
            {opt.unit}
          </text>
          <text x={W - P} y={H - 8} textAnchor="end" fill="#8d8da2" fontSize="11">
            {x1.toFixed(0)}
            {opt.unit}
          </text>
          <text x={4} y={P} fill="#8d8da2" fontSize="11">
            {y1.toFixed(0)}
          </text>
          <text x={4} y={H - P} fill="#8d8da2" fontSize="11">
            {y0.toFixed(0)}
          </text>
          {pts.map((p, i) => (
            <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={5} fill="#f0f0f5" fillOpacity={0.85} stroke="#0a0a0f" strokeWidth={2} />
          ))}
        </svg>
      ) : (
        <p className="card-inset px-4 py-6 text-center text-sup text-ink-3">결과값을 적은 영상 기록이 3건 이상이면 점 그래프가 보여요.</p>
      )}
      <p className="text-[11px] leading-relaxed text-ink-3">
        {n < 10
          ? `결과값이 있는 기록이 ${n}건이에요. 10건이 쌓이기 전에는 관계를 읽지 않는 게 좋아요.`
          : `결과값이 있는 기록 ${n}건, 상관계수 r = ${r!.toFixed(2)}. 함께 움직여도 한쪽이 다른 쪽을 바꾼다는 뜻은 아니에요. 같은 날 · 같은 조건의 기록끼리 비교하면 더 정확해요.`}
      </p>
    </div>
  );
}
