"use client";

// 트랙맨식 존 리포트: 타자는 칸·구종별 헛스윙 약점/강점 지도, 투수는 칸별 제구 지도
// 약점·강점 규칙과 문턱은 lib/weakness.ts(검증: pipeline/statcast/REPORT.md). 남과 비교하지 않음

import { useMemo, useState, useSyncExternalStore } from "react";
import { prefsServerSnapshot, prefsSnapshot, subscribePrefs } from "@/lib/prefs";
import { recordsServerSnapshot, recordsSnapshot, subscribeRecords } from "@/lib/session";
import { commandMap, whiffMap, type MapCell, type MapDim, type WhiffMap } from "@/lib/weakness";
import { ZONE_GRID, zoneName } from "./ZonePad";
import { Badge, Card, CardHeader, EvidenceBadge, Segmented, cx } from "./ui";

const PITCH_LABEL: Record<string, string> = { fastball: "직구", breaking: "변화구", offspeed: "체인지업·포크" };
const pct = (v: number) => `${Math.round(v * 100)}%`;

export default function ZoneReport() {
  const prefs = useSyncExternalStore(subscribePrefs, prefsSnapshot, prefsServerSnapshot);
  const records = useSyncExternalStore(subscribeRecords, recordsSnapshot, recordsServerSnapshot);
  const [dim, setDim] = useState<MapDim>("zone");
  const batter = prefs.role === "batter";

  const map = useMemo(() => {
    const rows = records
      .filter((r) => r.motion === "swing" && r.context)
      .map((r) => ({ zone: r.context!.zone, pitchType: r.context!.pitchType, swingResult: r.context!.swingResult }));
    return whiffMap(rows, dim);
  }, [records, dim]);

  const command = useMemo(
    () => commandMap(records.filter((r) => r.motion === "pitch" && r.context?.intendedZone).map((r) => ({ intendedZone: r.context!.intendedZone ?? null, zone: r.context!.zone }))),
    [records],
  );

  return (
    <Card as="section">
      <CardHeader
        title={batter ? "내 약점·강점 지도" : "내 제구 지도"}
        hint={
          batter
            ? "내 기록에서 헛스윙이 많은 칸과 적은 칸입니다. 다른 선수와 비교한 값이 아닙니다. 칸마다 기록이 적으면 내 평균 쪽으로 당겨서 계산합니다."
            : "노린 칸별로 같은 칸에 들어간 비율과 평균 빗나간 거리(칸)입니다."
        }
        right={batter ? <Segmented label="지도 종류" value={dim} onChange={setDim} options={[{ value: "zone", label: "코스" }, { value: "pitch", label: "구종" }]} /> : <EvidenceBadge kind="계산" />}
      />
      <div className="px-4 pb-4 pt-4 md:px-5 md:pb-5">{batter ? <WhiffView map={map} /> : <CommandView cells={command} />}</div>
    </Card>
  );
}

function WhiffView({ map }: { map: WhiffMap }) {
  const weak = map.cells.filter((c) => c.flag === "weak");
  const strong = map.cells.filter((c) => c.flag === "strong");
  const name = (c: MapCell) => (map.dim === "zone" ? zoneName(c.key as (typeof ZONE_GRID)[number]) : PITCH_LABEL[c.key]);
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-3 gap-1.5">
          {map.cells.map((c) => (
            <Cell key={c.key} c={c} ready={map.ready} title={name(c)} showTitle={map.dim === "pitch"} />
          ))}
        </div>
        <p className="text-[11px] text-ink-3">
          {map.dim === "zone" ? "열: 몸쪽 · 가운데 · 바깥쪽, 행: 높음 · 중간 · 낮음 (타자 기준)" : "존 안 공에 휘두른 스윙만 셉니다."}
        </p>
      </div>
      <div className="flex flex-col gap-3 text-sm text-ink-2">
        {!map.ready ? (
          <Progress map={map} />
        ) : (
          <>
            <p>
              내 평균 헛스윙률 <span className="font-semibold tabular-nums text-ink">{pct(map.mean ?? 0)}</span> · 스윙 {map.swings}개 <EvidenceBadge kind="계산" />
            </p>
            <Flags label="헛스윙이 많은 칸" tone="rose" cells={weak} name={name} empty="뚜렷하게 많은 칸 없음" />
            <Flags label="헛스윙이 적은 칸" tone="emerald" cells={strong} name={name} empty="뚜렷하게 적은 칸 없음" />
            <p className="text-[11px] leading-relaxed text-ink-3">
              표시 기준: 그 칸 헛스윙률이 내 평균보다 높을(낮을) 확률 80% 이상. MLB 기록으로 검증한 규칙이며, 표시한 칸이 다음 기록에서도 같은 방향일 비율은 약 80%입니다.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function Cell({ c, ready, title, showTitle = false }: { c: MapCell; ready: boolean; title: string; showTitle?: boolean }) {
  const tone = !ready || c.flag === null ? "bg-raised/60 ring-line" : c.flag === "weak" ? "bg-rose-500/15 ring-rose-500/40" : "bg-emerald-500/15 ring-emerald-500/40";
  return (
    <div className={cx("flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-2 text-center ring-1 ring-inset", tone)} aria-label={`${title}: 스윙 ${c.swings}개${ready ? `, 헛스윙률 ${pct(c.shrunk)}` : ""}${c.flag === "weak" ? ", 헛스윙 많음" : c.flag === "strong" ? ", 헛스윙 적음" : ""}`}>
      {showTitle && <span className="text-[11px] text-ink-3">{title}</span>}
      {ready && <span className="text-base font-semibold tabular-nums text-ink">{pct(c.shrunk)}</span>}
      <span className="text-[11px] tabular-nums text-ink-3">{c.swings}스윙</span>
      {ready && c.flag && <span className="text-[11px] font-medium text-ink">{c.flag === "weak" ? "많음" : "적음"}</span>}
    </div>
  );
}

function Flags({ label, tone, cells, name, empty }: { label: string; tone: "rose" | "emerald"; cells: MapCell[]; name: (c: MapCell) => string; empty: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-ink-3">{label}</span>
      {cells.length === 0 ? <span className="text-xs text-ink-3">· {empty}</span> : cells.map((c) => <Badge key={c.key} tone={tone}>{name(c)}</Badge>)}
    </div>
  );
}

function Progress({ map }: { map: WhiffMap }) {
  const done = Math.min(1, map.swings / map.need);
  const allSame = map.swings >= map.need && (map.whiffs === 0 || map.whiffs === map.swings);
  return (
    <div className="flex flex-col gap-2">
      <p>
        {allSame
          ? "헛스윙이 전혀 없거나 전부라서 칸 사이 차이를 말할 수 없습니다."
          : <>기록 모으는 중 · 존 안 스윙 <span className="font-semibold tabular-nums text-ink">{map.swings}</span>/{map.need}</>}
      </p>
      <div className="h-2 overflow-hidden rounded-full bg-raised ring-1 ring-inset ring-line" role="progressbar" aria-valuemin={0} aria-valuemax={map.need} aria-valuenow={map.swings}>
        <div className="h-full bg-ink" style={{ width: `${done * 100}%` }} />
      </div>
      <p className="text-[11px] leading-relaxed text-ink-3">
        {map.dim === "zone"
          ? "코스 지도는 존 안 스윙 50개부터 엽니다. 그보다 적으면 우연과 구분이 안 됩니다."
          : "구종 지도는 존 안 스윙 100개부터 엽니다."}
      </p>
    </div>
  );
}

function CommandView({ cells }: { cells: ReturnType<typeof commandMap> }) {
  const total = cells.reduce((s, c) => s + c.pitches, 0);
  if (total === 0) return <p className="text-sm text-ink-3">아직 투구 기록이 없습니다. 위 빠른 기록에서 노린 칸과 들어간 칸을 남기세요.</p>;
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="grid grid-cols-3 gap-1.5">
        {cells.map((c) => (
          <div key={c.key} className="flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-lg bg-raised/60 px-1 py-2 text-center ring-1 ring-inset ring-line" aria-label={`${zoneName(c.key as (typeof ZONE_GRID)[number])} 노림 ${c.pitches}개`}>
            {c.pitches > 0 ? (
              <>
                <span className="text-base font-semibold tabular-nums text-ink">{pct(c.hits / c.pitches)}</span>
                <span className="text-[11px] tabular-nums text-ink-3">{c.hits}/{c.pitches} 적중</span>
                {c.meanMiss !== null && <span className="text-[11px] tabular-nums text-ink-3">빗나감 {c.meanMiss.toFixed(1)}칸</span>}
              </>
            ) : (
              <span className="text-[11px] text-ink-3">—</span>
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2 text-sm text-ink-2">
        <p>투구 {total}개 · 존 밖 {cells.reduce((s, c) => s + c.outs, 0)}개</p>
        <p className="text-[11px] leading-relaxed text-ink-3">칸마다 10개 이상 쌓이면 비교할 만합니다. 적중률은 노린 칸에 그대로 들어간 비율입니다.</p>
      </div>
    </div>
  );
}
