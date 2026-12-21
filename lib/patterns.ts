// 연쇄 패턴 분석(/patterns) 집계(순수 함수). 서버 · 브라우저 · 시험 공용
// - 퍼널: lib/obp.ts chainFunnel(1단계 전체 → 2단계 골반 먼저 → 3단계 몸통 먼저)
// - 열지도: 리그 4 × 속도 구간 5 칸마다 지표값. 표본 5건 미만 칸은 값을 숨김(MIN_HEAT_SAMPLE)
// - CSV: 엑셀 수식 주입 방어(=, +, -, @, 탭, CR로 시작하는 글자 앞에 ' 붙임)

import { LEVEL_ORDER } from "./levels";
import { bucketOf, chainFunnel, SPEED_BUCKETS, type Mode, type ObpData, type ObpRow } from "./obp";
import { quantile } from "./chain";
import { MIN_HEAT_SAMPLE } from "./viz";

// ---------- 열지도 지표 ----------

export type HeatMetric = "inOrder" | "tp" | "sepMax" | "attack";

// label = 지표 전환 버튼, name = 제목 속 지표 이름, unit = 값 뒤 단위
export const HEAT_METRICS: Record<HeatMetric, { label: string; name: string; unit: string }> = {
  inOrder: { label: "정상 연쇄 비율", name: "정상 연쇄 비율", unit: "%" },
  tp: { label: "골반 → 몸통 간격", name: "골반 → 몸통 간격 중앙값", unit: " ms" },
  sepMax: { label: "최대 분리각", name: "최대 분리각 중앙값", unit: "°" },
  attack: { label: "어택 앵글", name: "어택 앵글 중앙값", unit: "°" },
};

// 어택 앵글은 타격만
export const metricsFor = (mode: Mode): HeatMetric[] => (mode === "pitch" ? ["inOrder", "tp", "sepMax"] : ["inOrder", "tp", "sepMax", "attack"]);

export function parseMetric(v: string | null, mode: Mode): HeatMetric {
  return v && (metricsFor(mode) as string[]).includes(v) ? (v as HeatMetric) : "inOrder";
}

// 투구 정상 연쇄 비율이 이 값(%) 미만이면 주의 칸(코랄 테두리)
export const WARN_IN_ORDER_PCT = 70;

const round1 = (v: number) => Math.round(v * 10) / 10;

// 칸 하나의 값. inOrder = 정수 %, tp = 정수 ms 중앙값, sepMax · attack = 소수 1자리 ° 중앙값
// n = 그 지표 값이 있는 기록 수. 5건 미만이면 value = null
function metricValue(rows: readonly ObpRow[], metric: HeatMetric): { n: number; value: number | null } {
  if (metric === "inOrder") {
    const n = rows.length;
    return { n, value: n >= MIN_HEAT_SAMPLE ? Math.round((rows.filter((r) => r.inOrder).length / n) * 100) : null };
  }
  const pick = metric === "tp" ? (r: ObpRow) => r.tp : metric === "sepMax" ? (r: ObpRow) => r.sepMax : (r: ObpRow) => r.attackDeg;
  const xs = rows.map(pick).filter((v): v is number => v != null && Number.isFinite(v));
  if (xs.length < MIN_HEAT_SAMPLE) return { n: xs.length, value: null };
  const med = quantile(xs, 0.5);
  return { n: xs.length, value: metric === "tp" ? Math.round(med) : round1(med) };
}

export type HeatCellData = { level: string; bucket: string; n: number; value: number | null; warn: boolean };
export type HeatGrid = { rows: { level: string; cells: HeatCellData[] }[]; min: number | null; max: number | null };

// 리그(행) × 속도 구간(열). 색 단계의 최소 · 최대는 값이 있는 칸만으로 정함
export function heatGrid(rows: readonly ObpRow[], mode: Mode, metric: HeatMetric): HeatGrid {
  let min: number | null = null;
  let max: number | null = null;
  const grid = LEVEL_ORDER.map((level) => ({
    level,
    cells: SPEED_BUCKETS[mode].map((b) => {
      const sub = rows.filter((r) => r.mode === mode && r.level === level && bucketOf(r.kmh, mode)?.id === b.id);
      const { n, value } = metricValue(sub, metric);
      if (value != null) {
        min = min == null ? value : Math.min(min, value);
        max = max == null ? value : Math.max(max, value);
      }
      return { level, bucket: b.id, n, value, warn: mode === "pitch" && metric === "inOrder" && value != null && value < WARN_IN_ORDER_PCT };
    }),
  }));
  return { rows: grid, min, max };
}

// 정상 연쇄 비율이 가장 낮은 칸(표본 5건 이상). 같으면 표본이 많은 칸
export function lowestCell(grid: HeatGrid): HeatCellData | null {
  let low: HeatCellData | null = null;
  for (const row of grid.rows) {
    for (const c of row.cells) {
      if (c.value == null) continue;
      if (!low || c.value < low.value! || (c.value === low.value && c.n > low.n)) low = c;
    }
  }
  return low;
}

// ---------- 화면 요약(서버에서 한 번 계산해 넘김) ----------

export type LevelPass = { level: string; n: number; pass: number }; // pass = 3단계 통과(정상 연쇄)
export type ModeSummary = {
  funnel: ReturnType<typeof chainFunnel>;
  levels: LevelPass[];
  grids: Partial<Record<HeatMetric, HeatGrid>>;
};
export type PatternsSummary = { built: string; pitch: ModeSummary; swing: ModeSummary };

export function patternsSummary(data: ObpData): PatternsSummary {
  const one = (mode: Mode): ModeSummary => {
    const rows = data[mode];
    return {
      funnel: chainFunnel(rows),
      levels: LEVEL_ORDER.map((level) => {
        const sub = rows.filter((r) => r.level === level);
        return { level, n: sub.length, pass: chainFunnel(sub).stage3 };
      }),
      grids: Object.fromEntries(metricsFor(mode).map((m) => [m, heatGrid(rows, mode, m)])),
    };
  };
  return { built: data.built, pitch: one("pitch"), swing: one("swing") };
}

// 비율(%) 정수. 분모 0이면 0
export const pct = (k: number, n: number) => (n ? Math.round((k / n) * 100) : 0);

// 리그 순서(고교 → 마이너)대로 통과율이 줄곧 낮아지는지. 기록 없는 리그는 건너뜀
export function fallsWithLevel(levels: readonly LevelPass[]): boolean {
  const rates = levels.filter((l) => l.n > 0).map((l) => l.pass / l.n);
  return rates.length >= 2 && rates.every((r, i) => i === 0 || r < rates[i - 1]);
}

// 통과율이 가장 낮은 리그(기록이 있는 리그 중)
export function lowestLevel(levels: readonly LevelPass[]): LevelPass | null {
  return levels.filter((l) => l.n > 0).reduce<LevelPass | null>((lo, l) => (!lo || l.pass / l.n < lo.pass / lo.n ? l : lo), null);
}

// ---------- CSV ----------

// 쉼표 없이 씀(따옴표로 감싸이면 # 주석으로 읽히지 않음)
export const CSV_LICENSE = "OpenBiomechanics Project (Driveline Baseball) · CC BY-NC-SA 4.0";

// 칸 하나. 글자가 수식 시작 문자(= + - @ 탭 CR)로 시작하면 ' 를 붙여 엑셀이 식으로 읽지 않게 함
// 숫자는 그대로(음수 -83.3은 숫자로 읽힘). 쉼표 · 따옴표 · 줄바꿈이 있으면 따옴표로 감쌈
export function csvCell(v: string | number | boolean | null | undefined): string {
  if (v == null || (typeof v === "number" && !Number.isFinite(v))) return "";
  const s = String(v);
  const safe = typeof v === "string" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const COLS: [string, (r: ObpRow) => string | number | boolean | null][] = [
  ["id", (r) => r.id],
  ["mode", (r) => r.mode],
  ["level", (r) => r.level],
  ["hand", (r) => r.hand],
  ["speed_kmh", (r) => (r.kmh != null ? round1(r.kmh) : null)],
  ["pelvis_ms", (r) => r.pelvis],
  ["torso_ms", (r) => r.torso],
  ["arm_ms", (r) => r.arm],
  ["tp_ms", (r) => r.tp],
  ["at_ms", (r) => r.at],
  ["in_order", (r) => r.inOrder],
  ["sep_max_deg", (r) => r.sepMax],
  ["knee_foot_deg", (r) => r.kneeFoot],
];
// 타격만: 배트 속도(Blast 센서 실측) · 어택 앵글(계산)
const SWING_COLS: typeof COLS = [
  ["bat_speed_kmh", (r) => (r.batSpeedKmh != null ? round1(r.batSpeedKmh) : null)],
  ["attack_deg", (r) => r.attackDeg],
];

export const csvFileName = (mode: Mode, n: number) => `baseball-chain-${mode}-${n}.csv`;

// UTF-8 BOM(엑셀 한글 깨짐 방지) + 머리 줄 + 기록 줄 + 마지막 줄 출처 · 라이선스(# 시작, 분석 도구에서 주석으로 건너뛸 수 있음)
export function obpCsv(rows: readonly ObpRow[], mode: Mode): string {
  const cols = mode === "swing" ? [...COLS, ...SWING_COLS] : COLS;
  const head = cols.map(([k]) => k).join(",");
  const body = rows.filter((r) => r.mode === mode).map((r) => cols.map(([, f]) => csvCell(f(r))).join(","));
  return "\uFEFF" + [head, ...body, `# source: ${CSV_LICENSE}`].join("\n");
}
