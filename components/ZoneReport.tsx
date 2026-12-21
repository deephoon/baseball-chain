"use client";

// 존 리포트: 타자는 칸 · 구종별 헛스윙 약점 · 강점 지도, 투수는 노린 칸별 제구 지도
// 약점 · 강점 규칙과 문턱은 lib/weakness.ts(검증: pipeline/statcast/REPORT.md). 남과 비교하지 않음
// 표시 규칙(R-05): 지도가 열리기 전(스윙 수 미달 · 헛스윙이나 맞힌 스윙 MIN_EACH개 미만)에는 칸 비율 · 색 · 배지 없이 스윙 수만
// 열린 뒤: 지도 머리에 근거 라벨(계산) 하나(R-01). 스윙 0칸은 비율 대신 "—" · 표시 없음(lib/field.ts whiffCellView)
// 화면 구성(시안 9분할 존 요약 패널): 지도 | 누적 기록 · 판정 표본 진행 · 헛스윙이 많은/적은 칸
// 누적 기록 배지: 지도에 든 기록의 출처(직접 · 장비 · 영상)와 출처별 개수(lib/field.ts swingSourceCounts · pitchSourceCounts)

import { Fragment, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { COMMAND_MIN, commandRows, commandSummary, pitchSourceCounts, politeReason, sourceBadge, swingRows, swingSourceCounts, whiffCellView } from "@/lib/field";
import { prefsServerSnapshot, prefsSnapshot, subscribePrefs } from "@/lib/prefs";
import { recordsError, recordsServerSnapshot, recordsSnapshot, subscribeRecords } from "@/lib/session";
import { HM_RAMP, heatRampIndex } from "@/lib/viz";
import { MIN_EACH, commandMap, progressOf, whiffMap, type CommandCell, type MapCell, type MapDim, type WhiffMap } from "@/lib/weakness";
import { COLS, ROWS, ZONE_GRID, zoneName } from "./ZonePad";
import { Badge, Button, Card, EmptyState, ErrorState, EvidenceBadge, Segmented, cx } from "./ui";

const PITCH_LABEL: Record<string, string> = { fastball: "직구", breaking: "변화구", offspeed: "체인지업 · 포크" };
const pct = (v: number) => `${Math.round(v * 100)}%`;

// 판정 칸 색(색 + 테두리 + 글자 3중 표기). 많음 = 브랜드 빨강 면 + 코랄 테두리, 적음 = 초록 면 + 초록 테두리
const FLAG_STYLE: Record<"weak" | "strong", CSSProperties> = {
  weak: { background: "rgba(215, 25, 47, 0.30)", boxShadow: "inset 0 0 0 2px var(--range-out)" },
  strong: { background: "rgba(34, 197, 94, 0.16)", boxShadow: "inset 0 0 0 2px rgba(134, 239, 172, 0.55)" },
};
// 표본 부족 칸(열지도 .hm-low-sample과 같은 빗금)
const LOW_SAMPLE: CSSProperties = { background: "repeating-linear-gradient(135deg, #101018 0 6px, #161621 6px 12px)" };
const CELL = "flex flex-col items-center justify-center gap-0.5 rounded-el border border-white/[0.06] px-1 text-center";

export default function ZoneReport() {
  const prefs = useSyncExternalStore(subscribePrefs, prefsSnapshot, prefsServerSnapshot);
  const records = useSyncExternalStore(subscribeRecords, recordsSnapshot, recordsServerSnapshot);
  const storeError = useSyncExternalStore(subscribeRecords, recordsError, () => null);
  const [dim, setDim] = useState<MapDim>("zone");
  const batter = prefs.role === "batter";

  const map = useMemo(() => whiffMap(swingRows(records), dim), [records, dim]);
  const command = useMemo(() => commandMap(commandRows(records)), [records]);
  // 개수 카드 배지: 지도와 같은 거르기로 출처마다 셈(직접 · 장비 · 영상)
  const swingSource = useMemo(() => sourceBadge(swingSourceCounts(records, dim)), [records, dim]);
  const pitchSource = useMemo(() => sourceBadge(pitchSourceCounts(records)), [records]);
  // 노린 칸이 존 밖인 예전 기록(지금은 고를 수 없음). 제구 지도에서 빠지므로 개수만 알림
  const aimedOut = useMemo(() => records.filter((r) => r.motion === "pitch" && r.context?.intendedZone === "out").length, [records]);

  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="zone-report-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[240px]">
          <h2 id="zone-report-title" className="text-h3 text-ink">
            {batter ? "내 약점 · 강점 지도" : "내 제구 지도"}
          </h2>
          <p className="mt-1 text-sup text-ink-3">
            {batter
              ? "내 기록에서 헛스윙이 많은 칸과 적은 칸이에요. 다른 선수와 비교한 값이 아니고, 기록이 적은 칸은 내 평균 쪽으로 당겨서 계산해요."
              : "노린 칸마다 그 칸에 그대로 들어간 비율과 빗나간 거리(칸)를 보여 줘요."}
          </p>
        </div>
        {batter ? (
          <Segmented
            label="지도 종류"
            value={dim}
            onChange={setDim}
            options={[
              { value: "zone", label: "코스" },
              { value: "pitch", label: "구종" },
            ]}
          />
        ) : (
          <EvidenceBadge kind="계산" />
        )}
      </div>
      {storeError && <ErrorState title="이 기기 기록을 읽지 못했어요" detail={politeReason(storeError)} />}
      {batter ? <WhiffView map={map} source={swingSource} /> : <CommandView cells={command} aimedOut={aimedOut} source={pitchSource} />}
    </Card>
  );
}

// ---------- 타자: 헛스윙 지도 ----------

function WhiffView({ map, source }: { map: WhiffMap; source: string | null }) {
  const weak = map.cells.filter((c) => whiffCellView(c, map.ready).flag === "weak");
  const strong = map.cells.filter((c) => whiffCellView(c, map.ready).flag === "strong");
  const zone = map.dim === "zone";
  const name = (c: MapCell) => (zone ? zoneName(c.key as (typeof ZONE_GRID)[number]) : PITCH_LABEL[c.key]);
  const contacts = map.swings - map.whiffs;
  return (
    <div className="grid gap-5 tablet:grid-cols-2 tablet:items-start">
      <div className="flex flex-col gap-2">
        {map.ready && (
          <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
            <EvidenceBadge kind="계산" /> 칸 숫자는 모두 내 평균 쪽으로 당겨 계산한 헛스윙률이에요.
          </p>
        )}
        {zone ? (
          <Axes label="코스별 헛스윙 지도">
            {map.cells.map((c) => (
              <WhiffCell key={c.key} c={c} ready={map.ready} name={name(c)} />
            ))}
          </Axes>
        ) : (
          <div role="group" aria-label="구종별 헛스윙 지도" className="grid grid-cols-3 gap-1.5">
            {map.cells.map((c) => (
              <WhiffCell key={c.key} c={c} ready={map.ready} name={name(c)} showName />
            ))}
          </div>
        )}
        {map.ready ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-3">
            <span className="inline-flex items-center gap-1.5">
              <Swatch style={FLAG_STYLE.weak} /> 헛스윙이 많은 칸
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Swatch style={FLAG_STYLE.strong} /> 헛스윙이 적은 칸
            </span>
            {map.cells.some((c) => c.swings === 0) && <span>— = 스윙 기록 없음</span>}
          </p>
        ) : (
          <p className="text-[11px] text-ink-3">지도가 열리기 전에는 칸마다 스윙 수만 보여 줘요.</p>
        )}
        {!zone && (
          <p className="text-[11px] leading-relaxed text-ink-3">
            존 안 공에 휘두른 스윙만 세요. 구종을 ‘모름’으로 적은 공과 영상 진단 기록은 구종 지도에서 빠져서, 코스 지도보다 스윙 수가 적을 수 있어요.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <div className="card-inset flex flex-col gap-1.5 px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sup text-ink-3">{zone ? "존 안 스윙" : "구종을 적은 존 안 스윙"}</span>
            {source && <Badge>{source}</Badge>}
          </div>
          <p className="font-mono text-h2 tabular-nums text-ink">
            {map.swings}
            <span className="ml-1 font-sans text-[13px] font-normal text-ink-3">스윙</span>
          </p>
          <p className="text-sup text-ink-3">
            헛스윙 <span className="font-mono text-ink-2">{map.whiffs}</span> · 맞힌 스윙(파울 · 인플레이) <span className="font-mono text-ink-2">{contacts}</span>
          </p>
          {map.ready && map.mean !== null && (
            <p className="flex items-center gap-2 text-sup text-ink-2">
              내 평균 헛스윙률 <span className="font-mono font-semibold text-ink">{pct(map.mean)}</span>
              <EvidenceBadge kind="계산" />
            </p>
          )}
        </div>

        <Progress map={map} />

        {map.ready && (
          <div className="card-inset flex flex-col gap-2.5 px-3.5 py-3">
            <Flags label="헛스윙이 많은 칸" tone="out" cells={weak} name={name} empty="뚜렷하게 많은 칸 없음" />
            <Flags label="헛스윙이 적은 칸" tone="ok" cells={strong} name={name} empty="뚜렷하게 적은 칸 없음" />
            <p className="text-[11px] leading-relaxed text-ink-3">
              표시 기준: 그 칸 헛스윙률이 내 평균보다 높을(낮을) 확률 80% 이상. MLB 기록으로 검증한 규칙이고, 표시한 칸이 다음 기록에서도 같은 방향일 비율은 칸을 정확히 누르면 약 80%, 기록의 20%를 잘못된 칸으로 누르면 약 75~80%예요(코스 50스윙 기준).
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function WhiffCell({ c, ready, name, showName = false }: { c: MapCell; ready: boolean; name: string; showName?: boolean }) {
  const { rate, flag } = whiffCellView(c, ready);
  const label = `${name}: 스윙 ${c.swings}개${rate !== null ? `, 헛스윙률 ${pct(rate)}` : ready ? ", 스윙 기록 없음" : ""}${flag === "weak" ? ", 헛스윙이 많은 칸" : flag === "strong" ? ", 헛스윙이 적은 칸" : ""}`;
  return (
    <div role="img" aria-label={label} className={cx(CELL, "min-h-[64px] py-2", !flag && "bg-card")} style={flag ? FLAG_STYLE[flag] : undefined}>
      {showName && <span className="text-[11px] text-ink-2">{name}</span>}
      {ready ? (
        <>
          <span className={cx("font-mono text-[16px] font-bold tabular-nums leading-tight", rate === null ? "text-ink-3" : "text-ink")}>{rate === null ? "—" : pct(rate)}</span>
          <span className="text-[11px] text-ink-3">
            <span className="font-mono tabular-nums">{c.swings}</span>스윙
          </span>
          {flag && <span className="text-[11px] font-semibold text-ink">{flag === "weak" ? "많음" : "적음"}</span>}
        </>
      ) : (
        <>
          <span className="font-mono text-[16px] font-bold tabular-nums leading-tight text-ink-2">{c.swings}</span>
          <span className="text-[11px] text-ink-3">스윙</span>
        </>
      )}
    </div>
  );
}

function Flags({ label, tone, cells, name, empty }: { label: string; tone: "out" | "ok"; cells: MapCell[]; name: (c: MapCell) => string; empty: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-sup text-ink-2">{label}</span>
      {cells.length === 0 ? (
        <span className="text-sup text-ink-3">· {empty}</span>
      ) : (
        cells.map((c) => (
          <Badge key={c.key} tone={tone}>
            {name(c)}
          </Badge>
        ))
      )}
    </div>
  );
}

// 판정 표본 진행. 막대 값은 늘 0 ~ max. 스윙 수는 넘었지만 헛스윙이나 맞힌 스윙이 MIN_EACH개 미만이면(tooFew) 모자란 쪽 개수 / MIN_EACH
function Progress({ map }: { map: WhiffMap }) {
  const { now, max, tooFew } = progressOf(map);
  const contacts = map.swings - map.whiffs;
  const zone = map.dim === "zone";
  const valueText = map.ready ? "지도 열림" : tooFew ? `${map.whiffs < MIN_EACH ? "헛스윙" : "맞힌 스윙"} ${now}/${max}개` : `존 안 스윙 ${now}/${max}개`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-sup text-ink-3">
        <span>약점 판정 표본 ({zone ? "코스" : "구종"} {map.need}스윙 기준)</span>
        <span className="font-mono tabular-nums text-ink-2">
          {map.ready ? `${map.swings}/${map.need}` : `${now}/${max}`}
          {tooFew && !map.ready ? "개" : "스윙"}
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-raised"
        role="progressbar"
        aria-label="약점 판정 표본"
        aria-valuemin={0}
        aria-valuemax={map.ready ? 1 : max}
        aria-valuenow={map.ready ? 1 : now}
        aria-valuetext={valueText}
      >
        <div
          className={cx("h-full rounded-full transition-[width] duration-[180ms] ease-out", map.ready ? "bg-grf" : "bg-gold")}
          style={{ width: map.ready ? "100%" : `${(now / max) * 100}%` }}
        />
      </div>
      <p className="text-sup text-ink-2">
        {map.ready
          ? "기록이 충분해 약점 판정을 시작했어요."
          : tooFew
            ? `${map.whiffs < MIN_EACH ? `헛스윙이 ${map.whiffs}개` : `맞힌 스윙(파울 · 인플레이)이 ${contacts}개`}라서 칸 사이 차이를 말할 수 없어요. 헛스윙과 맞힌 스윙이 각각 ${MIN_EACH}개 이상 쌓이면 지도가 열려요.`
            : `앞으로 존 안 스윙 ${map.need - map.swings}개를 더 기록하면 지도가 열려요.`}
      </p>
      {!map.ready && (
        <p className="text-[11px] leading-relaxed text-ink-3">
          {zone
            ? `코스 지도는 존 안 스윙 ${map.need}개부터 열려요. 그보다 적으면 우연과 구분되지 않아요.`
            : `구종 지도는 존 안 스윙 ${map.need}개부터 열려요.`}
        </p>
      )}
    </div>
  );
}

// ---------- 투수: 제구 지도 ----------

// 같은 화면(app/report/page.tsx)의 빠른 기록 카드로 이동. #quicklog 링크는 카드가 이미 보이면(넓은 화면 옆 칸) 바뀌는 게 없고 초점도 그대로라 버튼으로 처리
// 카드 머리로 스크롤 + 첫 단계(노린 칸) 패드 첫 칸에 초점(초점 이동으로 생기는 두 번째 스크롤은 막음)
function goQuickLog() {
  const box = document.getElementById("quicklog");
  if (!box) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  box.querySelector<HTMLElement>('[role="group"][aria-label="노린 칸"] button:not(:disabled)')?.focus({ preventScroll: true });
}

function CommandView({ cells, aimedOut, source }: { cells: CommandCell[]; aimedOut: number; source: string | null }) {
  const s = commandSummary(cells);
  const aimedOutNote = aimedOut > 0 && <p className="text-[11px] text-ink-3">노린 칸을 존 밖으로 적은 예전 기록 {aimedOut}개는 이 지도에서 뺐어요.</p>;
  // 기록이 모두 예전 '존 밖 노림'이면 "기록 없음" 대신 그 사실만 알림
  if (s.total === 0)
    return (
      <EmptyState
        title="아직 투구 기록이 없어요"
        detail={
          aimedOut > 0
            ? `노린 칸이 존 밖인 예전 기록 ${aimedOut}개만 있어 지도가 비어 있어요. 빠른 기록에서 노린 칸과 들어간 칸을 새로 남겨 주세요.`
            : "빠른 기록에서 노린 칸과 실제로 들어간 칸을 남기면 칸별 제구 지도가 쌓여요."
        }
        action={
          <Button size="sm" onClick={goQuickLog}>
            빠른 기록으로 가기
          </Button>
        }
      />
    );
  return (
    <div className="grid gap-5 tablet:grid-cols-2 tablet:items-start">
      <div className="flex flex-col gap-2">
        {/* 축 이름: 열 = 몸쪽 · 가운데 · 바깥쪽, 행 = 높음 · 중간 · 낮음(타자 기준, ZonePad와 같음) */}
        <Axes label="노린 칸별 제구 지도">
          {cells.map((c) => (
            <CommandCellView key={c.key} c={c} range={s.range} />
          ))}
        </Axes>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-3">
          {s.range && (
            <>
              <span className="font-mono">{pct(s.range.min)}</span>
              <span className="inline-flex gap-0.5" aria-hidden="true">
                {HM_RAMP.map((r) => (
                  <span key={r.bg} className="inline-block h-2.5 w-5 rounded-[3px] border border-white/[0.08]" style={{ background: r.bg }} />
                ))}
              </span>
              <span className="font-mono">{pct(s.range.max)}</span>
              <span>적중률 ·</span>
            </>
          )}
          <span className="inline-flex items-center gap-1.5">
            <Swatch style={LOW_SAMPLE} /> {COMMAND_MIN}구 미만 칸
          </span>
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <div className="card-inset flex flex-col gap-1.5 px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sup text-ink-3">노린 칸이 있는 투구</span>
            {source && <Badge>{source}</Badge>}
          </div>
          <p className="font-mono text-h2 tabular-nums text-ink">
            {s.total}
            <span className="ml-1 font-sans text-[13px] font-normal text-ink-3">구</span>
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sup text-ink-2">
            <span>
              노린 칸 적중 <span className="font-mono text-ink">{s.hits}/{s.total}</span>
              {s.hitRate !== null && <span className="font-mono font-semibold text-ink"> ({pct(s.hitRate)})</span>} · 존 밖{" "}
              <span className="font-mono text-ink">{s.outs}</span>개
            </span>
            <EvidenceBadge kind="계산" />
          </p>
        </div>

        <div className="card-inset flex flex-col gap-1.5 px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sup text-ink-3">적중률이 가장 낮은 칸</span>
            <Badge>{COMMAND_MIN}구 이상 칸 중</Badge>
          </div>
          {s.lowest ? (
            <>
              <p className="text-h4 text-ink">
                {zoneName(s.lowest.key as (typeof ZONE_GRID)[number])} (적중 {s.lowest.hits}/{s.lowest.pitches}, {pct(s.lowest.hits / s.lowest.pitches)})
              </p>
              <p className="text-sup text-ink-3">노린 칸에서 벗어난 비율이 가장 높은 칸이에요. 불펜에서 이 칸을 노린 공을 몇 개 더 남겨 확인해 보세요.</p>
            </>
          ) : (
            <p className="text-sup text-ink-3">한 칸에 {COMMAND_MIN}구 이상 쌓이면 칸끼리 비교할 수 있어요.</p>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-ink-3">
          적중률은 노린 칸에 그대로 들어간 비율이에요. 빗나감은 존 안에 들어간 공만 평균한 거리라서, 존 밖 공은 칸마다 개수로 따로 봐요.
        </p>
        {aimedOutNote}
      </div>
    </div>
  );
}

function CommandCellView({ c, range }: { c: CommandCell; range: { min: number; max: number } | null }) {
  const name = zoneName(c.key as (typeof ZONE_GRID)[number]);
  const enough = c.pitches >= COMMAND_MIN && range !== null;
  const rate = c.pitches ? c.hits / c.pitches : null;
  const ramp = enough && rate !== null ? HM_RAMP[heatRampIndex(rate, range.min, range.max)] : null;
  const label =
    `${name} 노림 ${c.pitches}구` +
    (c.pitches ? `, 적중 ${c.hits}구${rate !== null ? `(${pct(rate)})` : ""}, 존 밖 ${c.outs}구` : "") +
    (c.meanMiss !== null ? `, 평균 빗나감 ${c.meanMiss.toFixed(1)}칸` : "") +
    (c.pitches > 0 && !enough ? `, ${COMMAND_MIN}구 미만` : "");
  return (
    <div
      role="img"
      aria-label={label}
      className={cx(CELL, "min-h-[84px] py-2 text-[11px] tabular-nums", !ramp && c.pitches === 0 && "bg-card text-ink-3", !ramp && c.pitches > 0 && "text-ink-3")}
      style={ramp ? { background: ramp.bg, color: ramp.fg } : c.pitches > 0 ? LOW_SAMPLE : undefined}
    >
      {c.pitches === 0 ? (
        <span>—</span>
      ) : (
        <>
          {ramp && rate !== null && <span className="font-mono text-[16px] font-bold leading-tight">{pct(rate)}</span>}
          <span>
            <span className="font-mono">
              {c.hits}/{c.pitches}
            </span>{" "}
            적중
          </span>
          {c.meanMiss !== null && (
            <span className="opacity-[0.84]">
              빗나감 <span className="font-mono">{c.meanMiss.toFixed(1)}</span>칸
            </span>
          )}
          <span className="opacity-[0.84]">
            존 밖 <span className="font-mono">{c.outs}</span>
          </span>
        </>
      )}
    </div>
  );
}

// ---------- 공용 ----------

// 3×3 칸 + 축 이름(열 = 몸쪽 · 가운데 · 바깥쪽, 행 = 높음 · 중간 · 낮음. 타자 기준)
function Axes({ label, children }: { label: string; children: ReactNode[] }) {
  return (
    <div role="group" aria-label={label} className="grid w-full max-w-[420px] grid-cols-[30px_repeat(3,minmax(0,1fr))] gap-1.5">
      <span />
      {COLS.map((c) => (
        <span key={c} className="text-center text-[11px] text-ink-3">
          {c}
        </span>
      ))}
      {children.map((cell, i) => (
        <Fragment key={i}>
          {i % 3 === 0 && <span className="flex items-center text-[11px] text-ink-3">{ROWS[i / 3]}</span>}
          {cell}
        </Fragment>
      ))}
    </div>
  );
}

function Swatch({ style }: { style: CSSProperties }) {
  return <span className="inline-block h-3 w-5 rounded-[3px] border border-white/[0.12]" style={style} aria-hidden="true" />;
}
