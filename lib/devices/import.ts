// 장비 CSV → 동작 기록(SessionRecord, source "device"). 순수 함수만(저장은 화면이 lib/session.ts로)
// 근거 문서: docs/DEVICE_FORMATS.md(헤더 · 단위 · 부호 · 값 목록 · 대응표)
// 지원 수준
// - 정식: TrackMan, Yakkertech(실제 파일로 헤더 · 단위 · 부호 · 값 목록 확인)
// - 실험: Rapsodo Pitching, Blast(제3자 코드에서 추론한 헤더. "형식 확인 중" 경고 + 저장 전 사용자 확인)
// - 그 밖: 판별 실패 → UNSUPPORTED 안내
// 공통 규칙
// - 칸은 이름으로 찾음(파일마다 순서 다름). 헤더 줄 = 앞 30줄 중 알려진 칸 이름이 가장 많은 줄(머리말 건너뛰기)
// - 앱 plate_x = 포수 시점 오른쪽(1루 쪽) +. TrackMan · Yakkertech · Rapsodo는 3루 쪽 +라서 부호를 뒤집음
// - 앱 칸 범위(0002 · 0003 check) 밖 값은 그 칸만 비우고 개수를 경고로 알림(행은 버리지 않음)
// - 기록 id = 결정적 UUID(v5, 이름 = 이 기기 설치 고유값 + 장비 + 동작 + 장비 고유 키)
//   → 같은 기기에서 같은 파일을 다시 올려도 같은 id(upsert로 중복 없음), 다른 기기 · 다른 익명 계정과는 기본 키가 겹치지 않음
//   → 다른 기기 사이 같은 계정 중복은 0004의 (owner, device, external_id) 유일 제약으로 해결(기기 전용 externalId에 원문 보관)
// - 파일 속 선수 이름은 화면 선택에만 쓰고 label에 넣지 않음(label은 클라우드로 감)

import type { MotionKind, Side } from "../pose";
import type { OutcomeSource, PitchContext, SessionRecord, Zone } from "../session";
import { parseCsv } from "./csv";

export type DeviceId = "trackman" | "yakkertech" | "rapsodo-pitching" | "blast";
export type Support = "official" | "experimental";

export const DEVICES: Record<DeviceId, { name: string; support: Support; outcomeSource: OutcomeSource }> = {
  trackman: { name: "TrackMan", support: "official", outcomeSource: "radar" },
  // 광학 카메라 장비(문서 3.4절, 추론)
  yakkertech: { name: "Yakkertech", support: "official", outcomeSource: "other" },
  // 측정 방식 미확인. 문서 4.4절 임시값
  "rapsodo-pitching": { name: "Rapsodo Pitching", support: "experimental", outcomeSource: "radar" },
  blast: { name: "Blast Motion", support: "experimental", outcomeSource: "sensor" },
};

export const UNSUPPORTED = "아직 지원하지 않는 형식이에요. 내보낸 파일을 보내 주시면 맞출게요.";
export const EXPERIMENTAL_WARNING = "형식 확인 중인 장비예요. 칸 이름을 다른 사람의 코드에서 확인했을 뿐이라 단위나 부호가 틀릴 수 있어요. 저장 전에 미리보기 값을 확인해 주세요.";

// ---------- 단위 · 범위 ----------

export const MPH_TO_KMH = 1.609344;
export const FT_TO_M = 0.3048;
export const IN_TO_M = 0.0254;
const MS_TO_KMH = 3.6;

// DB check와 같은 범위(0002_video_sessions.sql:26-28, 0003_reps.sql:13-15)
const RANGE = {
  pitchSpeedKmh: [30, 180],
  exitVeloKmh: [20, 220],
  batSpeedKmh: [20, 180],
  plateX: [-1.5, 1.5],
  plateZ: [-0.5, 2.5],
  launchAngleDeg: [-90, 90],
} as const;
type RangeKey = keyof typeof RANGE;

// ---------- 존 칸 ----------

// 존 위 · 아래 높이(m). 장비 파일 대부분에 없음
// ponytail: 고정값 0.46~1.07 m(1.5~3.5 ft, 성인 평균 근처). 키가 작은 선수는 높은 칸이 실제보다 낮게 잡힘, 선수 키나 FrontStrikeZoneTop/Bottom이 생기면 그 값으로 교체
export const SZ_BOT_M = 0.46;
export const SZ_TOP_M = 1.07;
// 열 경계(ft, 바깥 +)와 행 경계(존 높이로 정규화). pipeline/statcast/model.py XB · ZB와 같은 값
const XB_FT = [-1.1, -0.277, 0.277, 1.1];
const ZB = [-0.3, 1 / 3, 2 / 3, 1.3];

// plate 위치 → 타자 기준 3×3 칸(in-1 = 높은 몸쪽 … in-9 = 낮은 바깥쪽) 또는 out
// 우타자는 3루 쪽(포수 왼쪽 = plate_x 음수)에 서므로 바깥 = plate_x +. 좌타자는 반대
export function zoneOf(plateX: number | null, plateZ: number | null, batter: Side | null): Zone | null {
  if (plateX === null || plateZ === null || batter === null) return null;
  const away = (batter === "R" ? plateX : -plateX) / FT_TO_M;
  const z = (plateZ - SZ_BOT_M) / (SZ_TOP_M - SZ_BOT_M);
  if (away < XB_FT[0] || away > XB_FT[3] || z < ZB[0] || z > ZB[3]) return "out";
  // 경계값은 안쪽 칸(polars cut 기본: 오른쪽 닫힘)
  const col = away <= XB_FT[1] ? 0 : away <= XB_FT[2] ? 1 : 2;
  const row = z > ZB[2] ? 0 : z > ZB[1] ? 1 : 2;
  return `in-${row * 3 + col + 1}` as Zone;
}

// ---------- 값 대응 ----------

type PitchType = NonNullable<PitchContext["pitchType"]>;
type SwingResult = PitchContext["swingResult"];

// TrackMan · Yakkertech 구종(대소문자 무시). 커터는 직구계(pipeline/statcast/prep.py:23-25와 같음)
const PITCH_TYPE: Record<string, PitchType> = {
  fastball: "fastball",
  fourseamfastball: "fastball",
  "four-seam": "fastball",
  twoseamfastball: "fastball",
  sinker: "fastball",
  cutter: "fastball",
  slider: "breaking",
  sweeper: "breaking",
  curveball: "breaking",
  changeup: "offspeed",
  splitter: "offspeed",
};

// 태그 구종이 없거나 Undefined면 자동 분류 값. 둘 다 없으면 unknown
export function trackmanPitchType(tagged: string, auto: string): PitchType {
  const t = tagged.trim().toLowerCase();
  const key = t && t !== "undefined" ? t : auto.trim().toLowerCase();
  return PITCH_TYPE[key] ?? "unknown";
}

// PitchCall → 스윙 결과. HitByPitch · 빈 값 · 모르는 값은 null(결정 필요 항목, 문서 2.8절)
const PITCH_CALL: Record<string, Exclude<SwingResult, null>> = {
  strikeswinging: "whiff",
  foulball: "foul",
  foulballnotfieldable: "foul",
  foulballfieldable: "foul",
  // Yakkertech
  foul: "foul",
  foultip: "foul",
  inplay: "in_play",
  ballcalled: "take",
  strikecalled: "take",
  ballindirt: "take",
  ballintentional: "take",
};

export function trackmanSwingResult(call: string): SwingResult {
  return PITCH_CALL[call.trim().toLowerCase()] ?? null;
}

// Rapsodo 구종 이름(값 목록 미확인). 이름 안 낱말로 판단
export function rapsodoPitchType(v: string): PitchType {
  const s = v.trim().toLowerCase();
  if (/fast|sinker|cutter|seam/.test(s)) return "fastball";
  if (/slider|sweeper|curve/.test(s)) return "breaking";
  if (/change|split/.test(s)) return "offspeed";
  return "unknown";
}

const sideOf = (v: string): Side | null => {
  const s = v.trim().toLowerCase();
  return s === "right" || s === "r" ? "R" : s === "left" || s === "l" ? "L" : null;
};
// 스위치 타자 표기(Yakkertech 공개 파일 "Switch")
const isSwitch = (v: string) => /^(switch|s|both|b)$/i.test(v.trim());

// ---------- 날짜 · 시각 ----------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

// 날짜(+ 시각) 글자 → 날짜 YYYY-MM-DD와 정렬용 시각(현지 시각을 UTC 숫자로 본 ms, 시각 없으면 0시)
// 받는 형식: YYYY-MM-DD, YYYY/M/D, M/D/YYYY · M/D/YY(미국식 월/일), 영어 월 이름(Sep 30 2026, July 1, 2026),
// YYYY. M. D.(한국어 표기), 한국어 · 일본어 · 중국어 월(9월 30 2026, 9月 30 2026).
// 시각: H:MM[:SS[.ss]], 앞이나 뒤에 AM/PM · 오전/오후 · 午前/午後 · 上午/下午
// 일/월 순서(30/09/2026)는 월/일과 구별할 수 없어 읽지 않음(null → 화면에서 날짜 입력)
export function parseDateTime(raw: string): { date: string; ms: number } | null {
  const s = raw.trim();
  let y = 0,
    m = 0,
    d = 0,
    rest = "";
  let r: RegExpMatchArray | null;
  if ((r = s.match(/^(\d{4})(?:[-/]|\.\s*)(\d{1,2})(?:[-/]|\.\s*)(\d{1,2})\.?(.*)$/))) [y, m, d, rest] = [+r[1], +r[2], +r[3], r[4]];
  else if ((r = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)(.*)$/))) [m, d, y, rest] = [+r[1], +r[2], r[3].length === 2 ? 2000 + +r[3] : +r[3], r[4]];
  else if ((r = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(.*)$/)) && MONTHS.includes(r[1].slice(0, 3).toLowerCase()))
    [m, d, y, rest] = [MONTHS.indexOf(r[1].slice(0, 3).toLowerCase()) + 1, +r[2], +r[3], r[4]];
  else if ((r = s.match(/(\d{1,2})\s*[월月]\s*(\d{1,2})\s+(\d{4})(.*)$/))) [m, d, y, rest] = [+r[1], +r[2], +r[3], r[4]];
  else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const date = `${y}-${pad(m)}-${pad(d)}`;
  // 없는 날짜(2월 30일 등) 거르기
  if (new Date(`${date}T00:00:00Z`).getUTCDate() !== d) return null;
  let ms = Date.UTC(y, m - 1, d);
  const t = rest.match(/(?:(AM|PM|am|pm|오전|오후|午前|午後|上午|下午)\s*)?(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(AM|PM|am|pm|오전|오후|午前|午後|上午|下午)?/);
  if (t) {
    let h = +t[2];
    const mer = t[1] ?? t[6];
    const pm = mer && /pm|오후|午後|下午/i.test(mer);
    const am = mer && !pm;
    if (pm && h < 12) h += 12;
    if (am && h === 12) h = 0;
    ms += ((h * 60 + +t[3]) * 60 + +(t[4] ?? 0)) * 1000 + Math.round(+`0.${t[5] ?? "0"}` * 1000);
  }
  return { date, ms };
}

// ---------- 결정적 UUID(v5, RFC 4122 4.3) ----------

// 이 앱 장비 가져오기 전용 이름 공간(고정값. 바꾸면 이미 저장한 기록과 id가 달라져 중복이 생김)
// 기기 사이 구별은 이름 앞머리의 설치 고유값으로 함(toRecords)
export const DEVICE_NS = "5b0c9e5e-3f0a-4d3e-9c3a-6f1d2b7e8a41";

const hexBytes = (u: string) => Uint8Array.from(u.replace(/-/g, "").match(/../g)!.map((h) => parseInt(h, 16)));

// SHA-1(이름 공간 16바이트 + 이름 UTF-8) 앞 16바이트에 버전 5 · 변형 비트
export async function uuidV5(name: string, ns: string = DEVICE_NS): Promise<string> {
  const nb = new TextEncoder().encode(name);
  const data = new Uint8Array(16 + nb.length);
  data.set(hexBytes(ns));
  data.set(nb, 16);
  const b = new Uint8Array(await crypto.subtle.digest("SHA-1", data)).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ---------- 파일 읽기 · 장비 판별 ----------

// 헤더 이름 비교 키: 소문자, 괄호 단위 · 공백 제거("Bat Speed (mph)" → "batspeed")
const norm = (h: string) => h.replace(/\(.*?\)/g, "").replace(/\s+/g, "").trim().toLowerCase();

// 판별에 쓰는 필수 칸(문서 2.2 · 3.2 · 4.2 · 5.2절 헤더)
const TM_REQUIRED = ["PitchNo", "Date", "Pitcher", "PitcherThrows", "Batter", "BatterSide", "PitchCall", "RelSpeed", "PlateLocSide", "PlateLocHeight"];
const RAPSODO_REQUIRED = ["Date", "Pitch Type", "Velocity", "Strike Zone Side", "Strike Zone Height", "Release Side"];
const BLAST_REQUIRED = ["Date", "Handedness", "Bat Speed", "Attack Angle", "Plane Score"];
const KNOWN = new Set(
  [...TM_REQUIRED, "PitchUID", "PitchUUID", "Time", "TaggedPitchType", "AutoPitchType", "ExitSpeed", "Angle", "RelHeight", "GameID", "UTCDateTime"]
    .concat(RAPSODO_REQUIRED, ["No", "Pitch ID", "Unique ID", "Total Spin"])
    .concat(BLAST_REQUIRED, ["Equipment", "Swing Details", "Exit Velocity", "Launch Angle"])
    .map(norm),
);

export type DeviceRow = { get: (name: string) => string; line: number };

// 사용자가 "나"로 고를 사람(TrackMan · Yakkertech는 한 행에 투수와 타자가 함께 있음)
export type Person = { key: string; role: MotionKind; name: string | null; count: number };

export type Units = { length: "ft" | "m"; speed: "mph" | "kmh"; guessed: boolean };

export type DeviceFile =
  | { ok: false; reason: string }
  | {
      ok: true;
      device: DeviceId;
      rows: DeviceRow[];
      // 원래 헤더 글자(괄호 단위 포함)
      header: string[];
      people: Person[];
      units: Units;
      // 단위 판정 근거 한 줄(TrackMan · Yakkertech. 그 밖은 빈 글자)
      unitWhy: string;
      // 파일 수준 경고(형식 확인 중, 단위 추정 등)
      warnings: string[];
      // 머리말에서 읽은 선수 이름(Rapsodo)
      headName: string | null;
    };

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}

// 숫자 칸. 빈 값 · "-"(Rapsodo 빈 값) · 숫자 아님은 null. 세미콜론 파일의 소수점 쉼표(1,5)도 받음
const num = (v: string): number | null => {
  const s = v.trim().replace(/^(-?\d+),(\d+)$/, "$1.$2");
  if (s === "" || s === "-") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

// TrackMan 계열 단위 판정(문서 2.7절, 14절). 길이(ft · m)와 속도(mph · km/h)를 칸 여러 개로 각각 봄
// 길이 신호: 칸별 중앙값이 ft · m 범위가 안 겹치는 구간에 있을 때만 씀(우선순위 순)
// - PlateLocHeight: ft 약 1.5~3.5 · m 약 0.45~1.07 → 1.5 초과 ft, 1.2 미만 m
// - Extension: ft 약 4.5~7.5 · m 약 1.4~2.3 → 3.5 초과 ft, 2.6 미만 m
// - RelHeight: ft 약 1.5(언더핸드)~7 · m 약 0.5~2.1 → 3 초과 ft, 1.2 미만 m. 1.2~3은 언더핸드 ft와 오버핸드 m이 겹쳐 안 씀
const LENGTH_SIGNALS: [name: string, ftAbove: number, mBelow: number][] = [
  ["PlateLocHeight", 1.5, 1.2],
  ["Extension", 3.5, 2.6],
  ["RelHeight", 3, 1.2],
];
// 속도 신호: RelSpeed 중앙값 110 초과면 km/h(mph로는 나오지 않는 값). 그 아래는 유소년 km/h와 성인 mph가 겹쳐 안 씀
const KMH_ABOVE = 110;

// 신호가 한쪽으로 모이면 확정(속도는 같은 설정 쌍: ft ↔ mph, m ↔ km/h). 엇갈리거나 없으면 guessed + 근거
export function trackmanUnits(rows: DeviceRow[]): Units & { why: string } {
  const med = (name: string) => median(rows.map((r) => num(r.get(name))).filter((v): v is number => v !== null));
  const votes = LENGTH_SIGNALS.flatMap(([name, ftAbove, mBelow]): { name: string; unit: Units["length"] }[] => {
    const v = med(name);
    return v === null ? [] : v > ftAbove ? [{ name, unit: "ft" }] : v < mBelow ? [{ name, unit: "m" }] : [];
  });
  const speed = med("RelSpeed");
  const kmh = speed !== null && speed > KMH_ABOVE;
  const list = votes.map((v) => `${v.name} → ${v.unit}`).join(", ");
  const lengths = new Set(votes.map((v) => v.unit));
  if (lengths.size === 1) {
    const length = votes[0].unit;
    if (kmh && length === "ft") return { length, speed: "kmh", guessed: true, why: `높이 칸은 ft(${list})인데 구속 중앙값(${speed})은 km/h로 보여요` };
    return { length, speed: length === "ft" ? "mph" : "kmh", guessed: false, why: `${list}. 구속은 같은 설정의 단위` };
  }
  // 엇갈림: 우선순위가 가장 높은 칸을 따름
  if (lengths.size === 2) return { length: votes[0].unit, speed: kmh || votes[0].unit === "m" ? "kmh" : "mph", guessed: true, why: `칸마다 판단이 엇갈려요(${list})` };
  if (kmh) return { length: "m", speed: "kmh", guessed: true, why: `높이 칸으로 판단하지 못해 구속 중앙값 ${speed}(km/h로 보임)에 맞췄어요` };
  return { length: "ft", speed: "mph", guessed: true, why: "높이 · 구속 값으로 판단하지 못해 ft · mph로 뒀어요" };
}

// 앞 30줄 중 알려진 칸 이름이 가장 많은 줄(3개 이상)을 헤더로
function findHeader(table: string[][]): number {
  let best = -1,
    score = 2;
  for (let i = 0; i < Math.min(table.length, 30); i++) {
    const s = new Set(table[i].map(norm).filter((h) => KNOWN.has(h))).size;
    if (s > score) [best, score] = [i, s];
  }
  return best;
}

export function readDeviceFile(text: string): DeviceFile {
  const table = parseCsv(text);
  const hi = findHeader(table);
  if (hi < 0) return { ok: false, reason: UNSUPPORTED };
  const header = table[hi].map(norm);
  const has = (names: string[]) => names.every((n) => header.includes(norm(n)));
  const index = new Map<string, number>();
  // 같은 이름이 두 번 나오면 앞 칸
  header.forEach((h, i) => {
    if (!index.has(h)) index.set(h, i);
  });
  const rows: DeviceRow[] = table
    .slice(hi + 1)
    .map((cells, k) => ({ cells, line: hi + 2 + k }))
    // 값이 하나도 없는 줄(빈 줄 · 끝 쉼표만 있는 줄)은 건너뜀
    .filter(({ cells }) => cells.some((c) => c.trim() !== ""))
    .map(({ cells, line }) => ({ line, get: (name: string) => (cells[index.get(norm(name)) ?? -1] ?? "").trim() }));

  let device: DeviceId;
  if (has(TM_REQUIRED)) device = header.includes(norm("PitchUUID")) || header.some((h) => h.startsWith("yt_")) ? "yakkertech" : "trackman";
  else if (has(RAPSODO_REQUIRED)) device = "rapsodo-pitching";
  else if (has(BLAST_REQUIRED)) device = "blast";
  else return { ok: false, reason: UNSUPPORTED };
  if (!rows.length) return { ok: false, reason: "헤더만 있고 기록 행이 없어요." };

  const warnings: string[] = [];
  if (DEVICES[device].support === "experimental") warnings.push(EXPERIMENTAL_WARNING);
  let units: Units = { length: "ft", speed: "mph", guessed: false };
  let unitWhy = "";
  let people: Person[];
  let headName: string | null = null;

  if (device === "trackman" || device === "yakkertech") {
    const u = trackmanUnits(rows);
    units = { length: u.length, speed: u.speed, guessed: u.guessed };
    unitWhy = u.why;
    if (units.guessed) warnings.push(`길이(ft · m) · 속도(mph · km/h) 단위를 확실히 판단하지 못했어요(${u.why}). 단위 선택에서 맞는 단위를 골라 주세요.`);
    const map = new Map<string, Person>();
    const add = (role: MotionKind, name: string, id: string) => {
      if (!name && !id) return;
      const key = `${role}:${id || name}`;
      const p = map.get(key) ?? { key, role, name: name || null, count: 0 };
      p.count++;
      map.set(key, p);
    };
    for (const r of rows) {
      add("pitch", r.get("Pitcher"), r.get("PitcherId"));
      add("swing", r.get("Batter"), r.get("BatterId"));
    }
    people = [...map.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  } else {
    // 머리말 "Player Name:",<이름>(Rapsodo). 파일 1개 = 선수 1명
    const nameRow = table.slice(0, hi).find((c) => /^player name/i.test(c[0]?.trim() ?? ""));
    headName = nameRow?.[1]?.trim() || null;
    const role: MotionKind = device === "blast" ? "swing" : "pitch";
    people = [{ key: `${role}:file`, role, name: headName, count: rows.length }];
  }
  return { ok: true, device, rows, header: table[hi].map((h) => h.trim()), people, units, unitWhy, warnings, headName };
}

// ---------- 행 → 기록 ----------

type OkFile = Extract<DeviceFile, { ok: true }>;

export type ImportChoice = {
  person: string;
  // Rapsodo: 던지는 손(사용자 선택이 추론을 이김). 그 밖: 파일에 손 · 타석이 없을 때 쓸 값
  side: Side;
  // 이 기기 설치 고유값(lib/devices/install.ts). 기록 id 이름 앞머리
  install: string;
  // 사용자가 고른 단위(TrackMan · Yakkertech). 없으면 파일 판정값
  units?: Pick<Units, "length" | "speed">;
  // 사용자가 고른 상황. 없으면 guessSetting 추정값
  setting?: PitchContext["setting"];
  // 날짜를 읽지 못한 행에 쓸 날짜(YYYY-MM-DD, 사용자 입력)
  fallbackDate?: string | null;
};

export type ImportResult = {
  records: SessionRecord[];
  warnings: string[];
  // 날짜를 읽지 못한 행 수. fallbackDate 없이 0보다 크면 화면이 저장을 막음
  undated: number;
  // 손 · 타석을 파일에서 못 읽어 choice.side를 쓴 행 수(Rapsodo 제외)
  fallbackSide: number;
};

// 변환 요청 키. 화면이 늦게 끝난 이전 요청 결과를 버릴 때 씀
export const choiceKey = (c: ImportChoice) =>
  JSON.stringify([c.person, c.side, c.install, c.units?.length ?? "", c.units?.speed ?? "", c.setting === undefined ? "auto" : c.setting, c.fallbackDate ?? ""]);

// 새 결과가 지금 원하는 요청(want)의 것일 때만 바꿈. 아니면 이전 결과 유지(선수 선택 경합 막기)
export function keepLatest<T extends { key: string }>(prev: T | null, next: T, want: string): T | null {
  return next.key === want ? next : prev;
}

// Rapsodo 던지는 손 추정: 릴리스 좌우 중앙값 + = 우투(추론, 문서 4.3절). 값 없음 · 0이면 null
export function rapsodoSide(file: OkFile): Side | null {
  if (file.device !== "rapsodo-pitching") return null;
  const rel = median(file.rows.map((r) => num(r.get("Release Side"))).filter((v): v is number => v !== null));
  return rel === null || rel === 0 ? null : rel > 0 ? "R" : "L";
}

// 상황(경기 · 연습) 추정 + 근거 한 줄(TrackMan · Yakkertech). 화면 선택칸의 기본값
// 연습은 null(기계 · 라이브 구분 정보 없음)
export function guessSetting(file: OkFile): { setting: PitchContext["setting"]; why: string } {
  if (file.device !== "trackman" && file.device !== "yakkertech") return { setting: null, why: "" };
  if (file.rows.some((r) => num(r.get("Inning")) !== null)) return { setting: "game", why: "Inning 칸에 값이 있어 경기로 추정했어요." };
  if (file.rows.some((r) => /^\d{8}-/.test(r.get("GameID")))) return { setting: "game", why: "GameID가 경기 번호 형식(날짜-구장-번호)이라 경기로 추정했어요." };
  return { setting: null, why: "Inning 칸에 값이 없어 연습으로 추정했어요." };
}

// 칸 범위 검사. 범위 밖이면 null로 바꾸고 칸별 개수를 셈
function within(key: RangeKey, v: number | null, dropped: Map<RangeKey, number>): number | null {
  if (v === null) return null;
  const [lo, hi] = RANGE[key];
  // || 0: 부호 뒤집기로 생긴 -0을 0으로
  if (v >= lo && v <= hi) return Math.round(v * 1000) / 1000 || 0;
  dropped.set(key, (dropped.get(key) ?? 0) + 1);
  return null;
}

const RANGE_LABEL: Record<RangeKey, string> = {
  pitchSpeedKmh: "구속",
  exitVeloKmh: "타구 속도",
  batSpeedKmh: "배트 속도",
  plateX: "홈 통과 좌우 위치",
  plateZ: "홈 통과 높이",
  launchAngleDeg: "발사각",
};

// 헤더 괄호 단위로 속도 변환(Blast). mph · km/h · m/s, 단위 없으면 mph
function speedByHeader(header: string, v: number | null): number | null {
  if (v === null) return null;
  const u = header.match(/\(([^)]*)\)/)?.[1]?.toLowerCase().replace(/\s/g, "") ?? "mph";
  return u === "km/h" || u === "kph" ? v : u === "m/s" ? v * MS_TO_KMH : v * MPH_TO_KMH;
}

type Draft = {
  key: string;
  sort: number;
  side: Side;
  dt: { date: string; ms: number } | null;
  pitchSpeed: number | null;
  exitVelo: number | null;
  batSpeed: number | null;
  launch: number | null;
  plateX: number | null;
  plateZ: number | null;
  batter: Side | null;
  pitchType: PitchType | null;
  swing: SwingResult;
};

// 기록 수 상한(rep_index check 0~9999)
const MAX_REPS = 10000;

const HAND: Record<Side, string> = { R: "우투", L: "좌투" };

export async function toRecords(file: OkFile, choice: ImportChoice, now: Date = new Date()): Promise<ImportResult> {
  const person = file.people.find((p) => p.key === choice.person);
  if (!person) return { records: [], warnings: ["고른 선수가 파일에 없어요."], undated: 0, fallbackSide: 0 };
  const { device } = file;
  const units = choice.units ?? file.units;
  const setting = choice.setting !== undefined ? choice.setting : guessSetting(file).setting;
  // 사용자 입력 날짜. 형식 · 실제 날짜 검사는 parseDateTime 재사용
  const fallback = choice.fallbackDate ? parseDateTime(choice.fallbackDate) : null;
  const warnings: string[] = [];
  const drafts: Draft[] = [];
  let undated = 0;
  let fallbackSide = 0;

  if (device === "trackman" || device === "yakkertech") {
    const len = units.length === "ft" ? FT_TO_M : 1;
    const spd = (v: number | null) => (v === null ? null : units.speed === "mph" ? v * MPH_TO_KMH : v);
    let switchRows = 0;
    let switchNoHand = 0;
    for (const r of file.rows) {
      const pid = person.role === "pitch" ? `${person.role}:${r.get("PitcherId") || r.get("Pitcher")}` : `${person.role}:${r.get("BatterId") || r.get("Batter")}`;
      if (pid !== person.key) continue;
      const throws = sideOf(r.get("PitcherThrows"));
      const batRaw = r.get("BatterSide");
      let batter = sideOf(batRaw);
      if (!batter && isSwitch(batRaw)) {
        // 스위치 타자: 투수 손 반대 타석(우투 상대 좌타, 좌투 상대 우타). 투수 손도 없으면 타석 모름 → 존 칸 null
        batter = throws === "R" ? "L" : throws === "L" ? "R" : null;
        if (batter) switchRows++;
        else switchNoHand++;
      }
      const own = person.role === "pitch" ? throws : batter;
      if (!own) fallbackSide++;
      const loc = num(r.get("PlateLocSide"));
      const h = num(r.get("PlateLocHeight"));
      const date = r.get("Date");
      const uid = r.get(device === "trackman" ? "PitchUID" : "PitchUUID");
      drafts.push({
        // 고유 키 없으면 날짜 · 시각 · 순번 조합
        key: uid || `${date}|${r.get("Time")}|${r.get("PitchNo")}`,
        sort: num(r.get("PitchNo")) ?? r.line,
        side: own ?? choice.side,
        dt: parseDateTime(`${date} ${r.get("Time")}`),
        pitchSpeed: spd(num(r.get("RelSpeed"))),
        exitVelo: spd(num(r.get("ExitSpeed"))),
        batSpeed: spd(num(r.get("BatSpeed"))),
        launch: num(r.get("Angle")),
        // + = 3루 쪽(포수 왼쪽) → 앱은 1루 쪽 +. 부호 뒤집기(문서 2.3절 검증)
        plateX: loc === null ? null : -loc * len,
        plateZ: h === null ? null : h * len,
        batter,
        pitchType: trackmanPitchType(r.get("TaggedPitchType"), r.get("AutoPitchType")),
        swing: trackmanSwingResult(r.get("PitchCall")),
      });
    }
    if (switchRows) warnings.push(`스위치 타자 ${switchRows}건은 투수 손 반대 타석으로 봤어요(우투 상대 좌타, 좌투 상대 우타).`);
    if (switchNoHand) warnings.push(`투수 손이 없는 스위치 타자 ${switchNoHand}건은 타석을 알 수 없어 존 칸을 비웠어요.`);
  } else if (device === "rapsodo-pitching") {
    // 던지는 손 = 사용자가 고른 손. 화면 기본값은 rapsodoSide 추정값, 다르면 경고만
    const inferred = rapsodoSide(file);
    if (inferred === null) warnings.push("파일에 릴리스 위치가 없어 던지는 손은 고른 값으로 저장해요.");
    else if (inferred !== choice.side) warnings.push(`던지는 손(${HAND[choice.side]})이 릴리스 위치로 추정한 손(${HAND[inferred]})과 달라요. 직접 고른 손으로 저장해요.`);
    for (const r of file.rows) {
      const zs = num(r.get("Strike Zone Side"));
      const zh = num(r.get("Strike Zone Height"));
      const no = num(r.get("No"));
      const v = num(r.get("Velocity"));
      drafts.push({
        key: r.get("Unique ID") || `${r.get("Date")}|${r.get("No")}`,
        // No는 최신 투구가 1번(역순). 시각이 없을 때만 씀
        sort: no === null ? r.line : -no,
        side: choice.side,
        dt: parseDateTime(r.get("Date")),
        pitchSpeed: v === null ? null : v * MPH_TO_KMH,
        exitVelo: null,
        batSpeed: null,
        launch: null,
        // 인치, + = 투수 오른쪽(3루 쪽) → 부호 뒤집기(추론, 문서 4.4절)
        plateX: zs === null ? null : -zs * IN_TO_M,
        plateZ: zh === null ? null : zh * IN_TO_M,
        // 상대 타자 정보 없음 → 존 칸 계산 안 함
        batter: null,
        pitchType: rapsodoPitchType(r.get("Pitch Type")),
        swing: null,
      });
    }
  } else {
    const batHeader = rawHeader(file, "Bat Speed");
    const evHeader = rawHeader(file, "Exit Velocity");
    for (const r of file.rows) {
      const side = sideOf(r.get("Handedness"));
      if (!side) fallbackSide++;
      drafts.push({
        // 고유 키 없음 → 날짜 · 시각 + 스윙 값 지문(줄 번호 제외: 새 스윙이 앞에 붙은 파일도 같은 키)
        // 한계: 같은 시각 · 같은 값 스윙 두 개는 한 건으로 합쳐짐(겹침 경고)
        key: ["Date", "Bat Speed", "Attack Angle", "Plane Score", "Rotational Acceleration", "Time to Contact"].map((n) => r.get(n)).join("|"),
        sort: r.line,
        side: side ?? choice.side,
        dt: parseDateTime(r.get("Date")),
        pitchSpeed: null,
        exitVelo: speedByHeader(evHeader, num(r.get("Exit Velocity"))),
        batSpeed: speedByHeader(batHeader, num(r.get("Bat Speed"))),
        launch: num(r.get("Launch Angle")),
        plateX: null,
        plateZ: null,
        batter: null,
        pitchType: null,
        swing: null,
      });
    }
  }
  if (fallbackSide) warnings.push(`손 · 타석 정보가 없는 ${fallbackSide}건은 직접 고른 값으로 저장해요.`);

  // 순서: 시각이 모두 있으면 시각 순, 아니면 파일 순번
  const allTimed = drafts.every((d) => d.dt);
  drafts.sort((a, b) => (allTimed ? a.dt!.ms - b.dt!.ms : 0) || a.sort - b.sort);
  if (drafts.length > MAX_REPS) {
    warnings.push(`한 파일에서 ${MAX_REPS}건까지만 가져와요. 나머지 ${drafts.length - MAX_REPS}건은 뺐어요.`);
    drafts.length = MAX_REPS;
  }

  const motion = person.role;
  const dropped = new Map<RangeKey, number>();
  // 이름 앞머리 = 이 기기 설치 고유값(다른 기기 · 다른 익명 계정과 기본 키가 겹치지 않게)
  const ns = `${choice.install}:${device}:${motion}`;
  // 묶음 id도 결정적(같은 기기 · 같은 파일 = 같은 묶음)
  const captureId = await uuidV5(`${ns}:capture:${person.key}:${drafts[0]?.key ?? ""}`);
  const ids = new Set<string>();
  const records: SessionRecord[] = [];
  for (const d of drafts) {
    // 동작 종류가 이름에 있어 같은 공을 투수 · 타자로 각각 가져와도 서로 덮지 않음
    const id = await uuidV5(`${ns}:${d.key}`);
    // 같은 키가 파일 안에 두 번이면 뒤 행은 건너뜀(같은 id 덮어쓰기 막기)
    if (ids.has(id)) continue;
    ids.add(id);
    if (!d.dt) undated++;
    const dt = d.dt ?? fallback;
    const plateX = within("plateX", d.plateX, dropped);
    const plateZ = within("plateZ", d.plateZ, dropped);
    records.push({
      id,
      // 측정 시각(파일의 현지 시각을 이 기기 시간대로 읽음). 날짜를 못 읽고 입력도 없으면 임시로 가져온 시각(화면이 저장을 막음)
      createdAt: dt ? localIso(dt.ms) : now.toISOString(),
      recordedOn: dt?.date ?? localDate(now),
      // 파일 속 선수 이름은 넣지 않음(label은 클라우드로 감)
      label: null,
      source: "device",
      device,
      externalId: d.key,
      captureId,
      repIndex: records.length,
      motion,
      side: d.side,
      swingKind: motion === "swing" && device !== "blast" ? "ball" : null,
      realHz: null,
      fileFps: null,
      frameCount: null,
      detectRate: null,
      poseModel: null,
      algoVersion: null,
      metrics: null,
      pitchSpeedKmh: within("pitchSpeedKmh", d.pitchSpeed, dropped),
      exitVeloKmh: within("exitVeloKmh", d.exitVelo, dropped),
      batSpeedKmh: within("batSpeedKmh", d.batSpeed, dropped),
      launchAngleDeg: within("launchAngleDeg", d.launch, dropped),
      plateX,
      plateZ,
      outcomeSource: DEVICES[device].outcomeSource,
      context: {
        setting,
        // 존 칸은 범위 검사 전 값으로(범위 밖도 존 밖이라는 사실은 맞음)
        zone: zoneOf(d.plateX, d.plateZ, d.batter),
        pitchType: d.pitchType,
        swingResult: d.swing,
        contactQuality: null,
        intendedZone: null,
      },
      note: null,
      cloud: "local",
    });
  }
  if (records.length < drafts.length) warnings.push(`같은 고유 번호가 겹친 ${drafts.length - records.length}건은 한 번만 가져와요.`);
  if (undated)
    warnings.push(fallback ? `날짜를 읽지 못한 ${undated}건은 입력한 날짜(${fallback.date})로 저장해요.` : `날짜를 읽지 못한 ${undated}건이 있어요. 저장하려면 날짜를 넣어 주세요.`);
  for (const [k, n] of dropped) warnings.push(`${RANGE_LABEL[k]} ${n}건은 입력 범위 밖이라 비웠어요.`);
  return { records, warnings, undated, fallbackSide };
}

// 단위가 붙은 원래 헤더 글자("Bat Speed (mph)")
const rawHeader = (file: OkFile, name: string) => file.header.find((h) => norm(h) === norm(name)) ?? "";

const localIso = (ms: number) => {
  const t = new Date(ms);
  return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds(), t.getUTCMilliseconds()).toISOString();
};
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
