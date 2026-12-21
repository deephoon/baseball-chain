// 현장 화면(영상 진단 /analyze · 빠른 기록 /report) 표시용 순수 함수와 문구
// - 판정은 평가 대신 기준: 측정 선수 기록 10~90%(judgeRange) 안팎만 말함
// - 문구는 해요체, 인과 · 처방 낱말 금지(lib/coach.ts BANNED_WORDS). scripts/field.test.ts가 모든 분기를 검사
// - 기록 저장 · 약점 판정 규칙은 바꾸지 않음(lib/session.ts · lib/weakness.ts 그대로). 여기는 보여 주는 값만 계산

import { hasBatchim } from "./coach";
import { judgeRange, type RangeStatus, type Stats } from "./obp";
import type { RecordSource, SessionRecord } from "./session";
import { commandMap, whiffMap, type CommandCell, type MapCell, type MapDim } from "./weakness";

export type FieldMotion = "pitch" | "swing";

// ---------- 타이밍 판정(영상) ----------

// 검증된 두 시간: 앞발 착지 → 손 최고 속도, 앞발 착지 → 골반 45° 회전(타격만 판정에 씀)
export type TempoInput = {
  motion: FieldMotion;
  footToHand: number | null;
  footToPelvis: number | null;
  hand: Stats | null;
  pelvis: Stats | null;
};

export type TempoVerdict = {
  // missing = 앞발 착지를 못 찾아 계산 불가
  status: RangeStatus | "missing";
  // 제목(마침표 없음) · 사실 문장 · 확인 권유(사실과 분리)
  title: string;
  detail: string;
  guide: string | null;
};

const ms = (v: number) => `${Math.round(v)} ms`;
// 10~90% 구간. 단위는 끝에 한 번(사양서 1.6)
const band = (s: Stats) => `${Math.round(s.p10)}~${Math.round(s.p90)} ms`;
const RANK: Record<RangeStatus, number> = { in: 0, edge: 1, out: 2 };
const worst = (a: RangeStatus, b: RangeStatus | null) => (b !== null && RANK[b] > RANK[a] ? b : a);

// ---------- 영상 지표 신뢰 기준(판정 · 코칭 공용) ----------

// 검증 영상에서 모션캡처와 오차가 작았던 영상 지표만(components/Lift3D.tsx 검증 값)
// - 앞발 착지 → 손 최고 속도: 투구 · 타격 모두 약 20 ms 안
// - 앞발 착지 → 골반 45°: 타격만 약 10 ms 안. 투구는 던지는 팔에 가려 +51 ms 어긋나 측정 선수 분포 SD(36.6 ms)보다 큼
// 코드는 코칭 자료 video.metrics 코드와 같음
const VIDEO_RELIABLE: Record<"pitch" | "swing", readonly string[]> = {
  pitch: ["foot_to_hand_ms"],
  swing: ["foot_to_hand_ms", "foot_to_pelvis45_ms"],
};

export const videoReliable = (code: string, motion: "pitch" | "swing") => VIDEO_RELIABLE[motion].includes(code);

// 영상 코칭에 쓸 지표: 연관 검사 통과 + 신뢰 기준 통과
export function coachableVideoMetrics<M extends { code: string; assoc: { pass: boolean } }>(
  data: { video: { metrics: readonly M[] } },
  motion: "pitch" | "swing",
): M[] {
  return data.video.metrics.filter((m) => m.assoc.pass && videoReliable(m.code, motion));
}

export function tempoVerdict(t: TempoInput): TempoVerdict {
  // 신뢰 기준을 못 넘는 골반 값(투구)은 판정에서 뺌
  const usePelvis = videoReliable("foot_to_pelvis45_ms", t.motion);
  if (t.footToHand === null || (usePelvis && t.footToPelvis === null)) {
    return {
      status: "missing",
      title: "앞발이 닿은 순간을 찾지 못해 타이밍을 계산하지 못했어요",
      detail: "앞발 착지 시점이 있어야 측정 선수 기록과 같은 기준으로 비교할 수 있어요.",
      guide: "아래 장면 확인에서 앞발이 땅에 닿는 장면을 직접 지정해 주세요.",
    };
  }
  const hs = judgeRange(t.footToHand, t.hand) ?? "in";
  const ps = usePelvis ? (judgeRange(t.footToPelvis, t.pelvis) ?? "in") : null;
  const status = worst(hs, ps);
  const handName = t.motion === "pitch" ? "릴리스(추정)" : "손 최고 속도";

  // 1. 골반 45° 회전이 측정 선수 80% 범위 밖(타격)
  if (usePelvis && ps === "out" && t.pelvis && t.footToPelvis !== null) {
    const v = t.footToPelvis;
    const early = v < t.pelvis.p10;
    return {
      status,
      title: early
        ? v < 0
          ? `골반이 앞발 착지 ${ms(-v)} 전에 이미 45° 돌았어요`
          : `골반이 앞발 착지 뒤 ${ms(v)} 만에 45° 돌았어요`
        : `골반이 앞발 착지 뒤 ${ms(v)}에 45° 돌았어요`,
      detail: `측정 선수 기록 80%는 앞발 착지 뒤 ${band(t.pelvis)}에 골반이 45° 돌았어요. 이 영상은 그보다 ${early ? "일러요" : "늦어요"}.`,
      guide: early
        ? "앞발이 땅을 잡은 뒤에 골반이 도는지 장면 확인에서 확인해 보세요."
        : "앞발이 닿은 뒤 골반이 바로 이어서 도는지 장면 확인에서 확인해 보세요.",
    };
  }
  // 2. 앞발 착지 → 손 최고 속도(릴리스)가 80% 범위 밖
  if (hs === "out" && t.hand) {
    const longer = t.footToHand > t.hand.p90;
    return {
      status,
      title: `앞발 착지에서 ${handName}까지 ${ms(t.footToHand)}`,
      detail: `측정 선수 기록 80%는 ${band(t.hand)}예요. 이 영상은 그보다 ${longer ? "길어요" : "짧아요"}.`,
      guide: "앞발 착지 뒤 손이 가장 빨라지는 장면까지 이어지는 흐름을 장면 확인에서 살펴보세요.",
    };
  }
  // 3. 범위 안(경계 구간 포함)
  const edge = status === "edge" ? " 가운데 50%에서는 벗어난 경계 구간이에요." : "";
  if (usePelvis && t.footToPelvis !== null) {
    return {
      status,
      title: `앞발 착지 → 골반 45° ${ms(t.footToPelvis)} → 손 최고 속도 ${ms(t.footToHand)}`,
      detail:
        `두 시간 모두 측정 선수 기록 80% 범위 안이에요` +
        (t.pelvis && t.hand ? ` (골반 ${band(t.pelvis)}, 손 ${band(t.hand)}).` : ".") +
        edge,
      guide: null,
    };
  }
  return {
    status,
    title: `앞발 착지에서 ${handName}까지 ${ms(t.footToHand)}`,
    detail:
      (t.hand ? `측정 선수 기록 80%는 ${band(t.hand)}이고, 이 영상은 그 안이에요.` : "이 영상의 시간이에요.") +
      edge +
      " 투구의 골반 · 몸통 타이밍은 영상 1개로 정확히 재지 못해 참고로만 보여 줘요.",
    guide: null,
  };
}

// ---------- 영상 코칭 카드 문구 ----------

export const COACH_COPY = {
  title: "영상 코칭 포인트",
  hint: "영상으로 잴 수 있는 지표 가운데, 측정 선수 기록에서 결과와 함께 움직인다는 검사를 통과한 지표만 보여 줘요.",
  // 통과 지표는 있는데 이 영상에서 값을 못 구함(앞발 착지 · 골반 회전 없음)
  missingTitle: "앞발 착지를 찾지 못해 코칭 지표를 계산하지 못했어요",
  missingDetail: "장면 확인에서 앞발 착지를 지정하면 바로 다시 계산해요.",
  noneTitle: "영상으로 확인된 코칭 지표가 아직 없어요",
  exploreHint: "모션캡처로 잰 측정 선수 기록에서는 더 많은 지표를 비교할 수 있어요.",
  phoneLimit: "실제 휴대폰 촬영 영상의 오차는 아직 검증 전이에요.",
  jumpGuide: "장면 확인에서 앞발 착지와 골반 45° 장면을 넘겨 보며 확인해 보세요.",
} as const;

// 코칭 지표가 없는 동작의 설명. 검사한 지표 이름과 결과 이름은 코칭 자료(video.metrics, outcome)에서 가져옴
// unreliable: 연관 검사는 통과했지만 영상 신뢰 기준을 못 넘은 지표 이름
export function noCueDetail(outcomeName: string, metricNames: readonly string[], athletes: number, unreliable: readonly string[] = []): string {
  const head = `측정 선수 ${athletes}명 기록에서 영상 지표 ${metricNames.length}개(${metricNames.join(", ")})가 ${outcomeName}${hasBatchim(outcomeName) ? "과" : "와"} 함께 움직이는지 검사했어요.`;
  if (!unreliable.length) return `${head.replace(/했어요\.$/, "했지만")}, 통과한 지표가 없어요.`;
  return `${head} ${unreliable.join(", ")}만 통과했지만, 영상으로 잰 값의 오차가 측정 선수 사이 차이보다 커서 코칭에 쓰지 않아요.`;
}

// ---------- 빠른 기록 패드 ----------

// 칸별 기록 수. 타자 = 공이 들어온 칸(타격 기록), 투수 = 노린 칸(투구 기록). 존 밖은 "out"
export function padCounts(records: readonly SessionRecord[], role: "batter" | "pitcher"): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of records) {
    const c = r.context;
    if (!c) continue;
    const key = role === "batter" ? (r.motion === "swing" ? c.zone : null) : r.motion === "pitch" ? (c.intendedZone ?? null) : null;
    if (key) out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

// ---------- 타자 헛스윙 지도 ----------

// 칸 표시값. 지도가 열렸고 스윙이 있는 칸만 당긴 헛스윙률(rate) · 많음/적음 표시(flag)
// 스윙 0칸은 내 평균 쪽으로 당긴 값만 남아 기록처럼 보이므로 rate null(화면 "—"), 표시 없음
export function whiffCellView(c: MapCell, ready: boolean): { rate: number | null; flag: MapCell["flag"] } {
  if (!ready || c.swings === 0) return { rate: null, flag: null };
  return { rate: c.shrunk, flag: c.flag };
}

// ---------- 기록 출처 ----------

const SOURCE_ORDER: readonly RecordSource[] = ["manual", "device", "video"];
const SOURCE_NAME: Record<RecordSource, { full: string; short: string }> = {
  manual: { full: "직접 기록", short: "직접" },
  device: { full: "장비 기록", short: "장비" },
  video: { full: "영상 기록", short: "영상" },
};

// 출처마다 그 출처 기록만으로 센 값(count). 0인 출처는 뺌. 순서: 직접 · 장비 · 영상
export function countBySource(records: readonly SessionRecord[], count: (list: SessionRecord[]) => number): { source: RecordSource; n: number }[] {
  return SOURCE_ORDER.map((source) => ({ source, n: count(records.filter((r) => r.source === source)) })).filter((c) => c.n > 0);
}

// 지도 재료 행(존 · 구종 · 결과)과 제구 재료 행(노린 칸 · 들어간 칸). components/ZoneReport.tsx 지도와 배지가 같이 씀
export const swingRows = (list: readonly SessionRecord[]) =>
  list.filter((r) => r.motion === "swing" && r.context).map((r) => ({ zone: r.context!.zone, pitchType: r.context!.pitchType, swingResult: r.context!.swingResult }));
export const commandRows = (list: readonly SessionRecord[]) =>
  list.filter((r) => r.motion === "pitch" && r.context?.intendedZone).map((r) => ({ intendedZone: r.context!.intendedZone ?? null, zone: r.context!.zone }));

// 지도에 든 스윙 수 · 노린 칸이 있는 투구 수를 출처별로(지도와 같은 거르기)
export const swingSourceCounts = (records: readonly SessionRecord[], dim: MapDim) => countBySource(records, (list) => whiffMap(swingRows(list), dim).swings);
export const pitchSourceCounts = (records: readonly SessionRecord[]) => countBySource(records, (list) => commandSummary(commandMap(commandRows(list))).total);

// 개수 카드 배지 글자. 출처 하나면 그 이름, 여럿이면 "직접 12 · 장비 40", 없으면 null(배지 숨김)
export function sourceBadge(counts: readonly { source: RecordSource; n: number }[]): string | null {
  if (counts.length === 0) return null;
  if (counts.length === 1) return SOURCE_NAME[counts[0].source].full;
  return counts.map((c) => `${SOURCE_NAME[c.source].short} ${c.n}`).join(" · ");
}

// ---------- 투수 제구 지도 ----------

// 칸 비교 최소 투구 수. 이보다 적은 칸은 색 없이 빗금(열지도 표본 부족 칸과 같은 모양)
export const COMMAND_MIN = 10;

export type CommandSummary = {
  total: number;
  hits: number;
  outs: number;
  hitRate: number | null;
  // COMMAND_MIN 이상인 칸의 적중률 범위(색 단계용). 그런 칸이 없으면 null
  range: { min: number; max: number } | null;
  // COMMAND_MIN 이상인 칸 중 적중률이 가장 낮은 칸(같으면 투구가 많은 칸)
  lowest: CommandCell | null;
};

export function commandSummary(cells: readonly CommandCell[]): CommandSummary {
  const total = cells.reduce((s, c) => s + c.pitches, 0);
  const hits = cells.reduce((s, c) => s + c.hits, 0);
  const outs = cells.reduce((s, c) => s + c.outs, 0);
  const ok = cells.filter((c) => c.pitches >= COMMAND_MIN);
  const rate = (c: CommandCell) => c.hits / c.pitches;
  const rates = ok.map(rate);
  const lowest = ok.reduce<CommandCell | null>((best, c) => {
    if (!best) return c;
    const d = rate(c) - rate(best);
    return d < 0 || (d === 0 && c.pitches > best.pitches) ? c : best;
  }, null);
  return {
    total,
    hits,
    outs,
    hitRate: total ? hits / total : null,
    range: rates.length ? { min: Math.min(...rates), max: Math.max(...rates) } : null,
    lowest,
  };
}

// ---------- 저장 · 동기화 사유 ----------

// lib/session.ts 사유 문구(합니다체)를 화면 말투(해요체)로. 사유 원문은 그대로 두고 표시만 바꿈
export function politeReason(s: string): string {
  return s
    .replace(/았습니다/g, "았어요")
    .replace(/었습니다/g, "었어요")
    .replace(/였습니다/g, "였어요")
    .replace(/겠습니다/g, "겠어요")
    .replace(/했습니다/g, "했어요")
    .replace(/없습니다/g, "없어요")
    .replace(/있습니다/g, "있어요")
    .replace(/아닙니다/g, "아니에요")
    .replace(/됩니다/g, "돼요")
    .replace(/합니다/g, "해요");
}

// 클라우드 결과(lib/session.ts saveCloud · syncCloud와 같은 모양)
type CloudOutcome = { ok: true; skipped?: string } | { ok: false; reason: string };

// 빠른 기록의 마지막 클라우드 저장 안내. 건너뜀(저장 중 지운 기록)은 앞 안내를 그대로 둠,
// 실제 업로드 성공일 때만 지우고, 실패면 그 사유로 바꿈(뒤 기록 되돌리기가 앞 기록 실패 안내를 지우지 않게)
export function nextCloudNote(prev: string | null, r: CloudOutcome): string | null {
  if (!r.ok) return r.reason;
  return r.skipped ? prev : null;
}

// 저장 · 동기화 안내 줄. 클라우드 설정이 아예 없으면 실패 대신 "이 기기에만 저장" 한 줄(같은 줄은 한 번만)
export function cloudLines(syncNote: string | null, saveNote: string | null): string[] {
  // 값 거부(lib/session.ts cloudReason "값 확인 필요")는 다시 올려도 같은 결과라 다시 올림 안내 대신 사실만
  const valueRejected = (reason: string) => /값 확인 필요/.test(reason);
  const head = (kind: "sync" | "save") => (kind === "sync" ? "클라우드와 맞추지 못했어요" : "클라우드에 올리지 못했어요");
  const line = (reason: string, kind: "sync" | "save") =>
    /설정이 없/.test(reason)
      ? "클라우드 설정이 없어 이 기기에만 저장해요."
      : valueRejected(reason)
        ? `${head(kind)} · ${politeReason(reason)} 이 기록은 값을 고치지 않으면 클라우드에 올라가지 않아요. 기기에는 남아 있어요.`
        : kind === "sync"
          ? `${head(kind)} · ${politeReason(reason)} 기기 기록은 그대로 있어요.`
          : `${head(kind)} · ${politeReason(reason)} 기기 기록은 그대로 있고, 다음 동기화 때 다시 올려요.`;
  const out: string[] = [];
  if (syncNote) out.push(line(syncNote, "sync"));
  if (saveNote) out.push(line(saveNote, "save"));
  return [...new Set(out)];
}
