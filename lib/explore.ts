// 기록 찾기(/explore) 상태 · 목록 계산(순수 함수). 서버 · 브라우저 · 시험 공용
// - 화면 상태(필터 · 정렬 · 쪽 · 선택)는 전부 URL 쿼리에 둠. 새로 고침 · 링크 공유 뒤에도 같은 화면
// - 쿼리 키: m 동작 · lv 리그 · h 투타 · b 속도 구간 · br 어긋난 기록만 · u 선수별 대표 1건(기본 켬, 끄면 u=0)
//   q 검색 · s 정렬 열 · d 정렬 방향 · p 쪽(1부터) · sel 비교 선택(전체 id, 키 반복, 동작마다 최대 2건)
// - 기본값은 쿼리에 쓰지 않음(짧은 주소)

import { LEVEL_LABELS, LEVEL_ORDER, type TrialRow } from "./levels";
import { bucketLabel, bucketOf, calcStats, handLabel, levelLabel, SPEED_BUCKETS, shortId, type Mode, type ObpData, type ObpRow } from "./obp";
import { quantile } from "./chain";
import { unitLabel, type SpeedUnit } from "./units";

// 탐색 표 한 줄. OBP 기준표 값 + 카탈로그 선수 번호(없으면 null)
export type ExploreRow = Pick<
  ObpRow,
  "id" | "mode" | "level" | "hand" | "kmh" | "pelvis" | "torso" | "arm" | "tp" | "at" | "inOrder" | "sepMax" | "batSpeedKmh" | "attackDeg"
> & { athlete: string | null };

// 표 줄 만들기: chain-ref 기록마다 카탈로그 선수 번호를 id로 붙임
// 카탈로그가 없으면(Supabase 미연결 · 실패) 선수 번호 없이 기준표만으로 목록 구성
export function toExploreRows(data: ObpData, catalog: readonly TrialRow[] | null): ExploreRow[] {
  const athleteOf = new Map((catalog ?? []).map((t) => [t.id, t.athlete]));
  return [...data.pitch, ...data.swing].map((r) => ({
    id: r.id,
    mode: r.mode,
    level: r.level,
    hand: r.hand,
    kmh: r.kmh,
    pelvis: r.pelvis,
    torso: r.torso,
    arm: r.arm,
    tp: r.tp,
    at: r.at,
    inOrder: r.inOrder,
    sepMax: r.sepMax,
    batSpeedKmh: r.batSpeedKmh,
    attackDeg: r.attackDeg,
    athlete: athleteOf.get(r.id) ?? null,
  }));
}

// ---------- URL 상태 ----------

export type SortKey = "id" | "level" | "hand" | "speed" | "batSpeed" | "tp" | "sepMax" | "attackDeg" | "inOrder";
export type SortDir = "asc" | "desc";

export type ExploreState = {
  mode: Mode;
  level: string | null;
  hand: "L" | "R" | null;
  bucket: string | null;
  broken: boolean;
  unique: boolean;
  q: string;
  sort: SortKey;
  dir: SortDir;
  page: number;
  sel: string[];
};

export const PER_PAGE = 12;
export const MAX_SELECT = 2;
// 검색어 길이 상한(주소에 긴 글을 넣어도 화면이 깨지지 않게)
const MAX_Q = 40;

const SORT_KEYS: Record<Mode, SortKey[]> = {
  pitch: ["id", "level", "hand", "speed", "tp", "sepMax", "inOrder"],
  swing: ["id", "level", "hand", "speed", "batSpeed", "tp", "sepMax", "attackDeg", "inOrder"],
};

// 새 열을 처음 누를 때 방향: 번호 · 리그 · 투타는 오름차순, 수치는 큰 값부터
export const defaultDir = (s: SortKey): SortDir => (s === "id" || s === "level" || s === "hand" ? "asc" : "desc");

export const DEFAULT_STATE: ExploreState = {
  mode: "pitch",
  level: null,
  hand: null,
  bucket: null,
  broken: false,
  unique: true,
  q: "",
  sort: "speed",
  dir: "desc",
  page: 1,
  sel: [],
};

type Params = { get(k: string): string | null; getAll(k: string): string[] };

// 쿼리 → 상태. 모르는 값은 기본값으로(주소를 손으로 고쳐도 화면이 깨지지 않게)
export function parseExploreState(p: Params): ExploreState {
  const mode: Mode = p.get("m") === "swing" ? "swing" : "pitch";
  const lv = p.get("lv");
  const h = p.get("h");
  const b = p.get("b");
  const s = p.get("s") as SortKey | null;
  const sort = s && SORT_KEYS[mode].includes(s) ? s : DEFAULT_STATE.sort;
  const d = p.get("d");
  const page = Number(p.get("p"));
  return {
    mode,
    level: lv && LEVEL_ORDER.includes(lv) ? lv : null,
    hand: h === "L" || h === "R" ? h : null,
    bucket: b && SPEED_BUCKETS[mode].some((x) => x.id === b) ? b : null,
    broken: p.get("br") === "1",
    unique: p.get("u") !== "0",
    q: normalizeQuery(p.get("q") ?? ""),
    sort,
    dir: d === "asc" || d === "desc" ? d : defaultDir(sort),
    page: Number.isInteger(page) && page > 1 ? page : 1,
    sel: cleanSelection(p.getAll("sel")),
  };
}

// 검색어 정규화(앞뒤 공백 제거 + 40자). 주소 읽기 · 쓰기 · 입력 비교 · 거르기가 모두 이 함수를 씀
export const normalizeQuery = (v: string) => v.trim().slice(0, MAX_Q);

// 입력 중 검색어(draft)를 반영한 화면 상태. 정규화한 값이 주소 값과 다를 때만 1쪽부터
// 같으면 주소의 쪽을 유지하고 입력창 글자(끝 공백 등)만 draft로 둠
export function effectiveState(url: ExploreState, draft: string | null): ExploreState {
  if (draft == null) return url;
  return normalizeQuery(draft) !== url.q ? { ...url, q: draft, page: 1 } : { ...url, q: draft };
}

// 입력 중 검색어. base = 이 입력이 기대하는 주소 q(입력 시작 때 주소, 또는 이 입력을 반영한 뒤의 주소)
// addrs = 이 화면이 알고 있는 주소(직렬화 쿼리): 입력 시작 때 주소 + 그 뒤 이 화면의 update가 쓴 주소
export type SearchDraft = { text: string; base: string; addrs: string[] };

// 이 화면이 주소를 썼음을 draft에 기록. 쓴 주소는 바깥 변화로 보지 않음
export function draftWrote(d: SearchDraft | null, addr: string): SearchDraft | null {
  return d && { ...d, addrs: [...d.addrs, addr] };
}

// 주소가 바뀐 뒤 입력 상태 맞추기. urlQ = 주소 q, addr = 지금 주소의 직렬화 쿼리. null = 입력 상태 버림(입력창은 주소 값을 보임)
// - 글자가 주소와 정확히 같으면 입력 상태가 필요 없어 해제
// - 주소가 addrs에 없으면 바깥에서 바뀐 것(헤더 /explore · 뒤로 가기)이라 q가 같아도 버림. 대기 중 반영도 함께 취소됨(searchTimerAlive)
// - 주소가 이 입력의 정규화 값이면(내가 쓴 값이 반영됨) 유지. 끝 공백 · 40자 넘는 글자를 입력창에 남기기 위함
// - 주소 q가 base도 정규화 값도 아니면 버림
// 정규화 값만 같다고 바로 해제하면 "a" 뒤 공백을 치는 순간 공백이 사라져 "a b"를 입력할 수 없음
// 반영된 주소보다 앞선 기록은 지움(그 주소로 돌아가면 뒤로 가기라 버림). 바뀔 것이 없으면 같은 객체(렌더 중 상태 맞추기 반복 방지)
export function reconcileDraft(d: SearchDraft | null, urlQ: string, addr: string): SearchDraft | null {
  if (!d || d.text === urlQ) return null;
  const at = d.addrs.lastIndexOf(addr);
  if (at < 0) return null;
  const next = at === 0 ? d : { ...d, addrs: d.addrs.slice(at) };
  if (urlQ === normalizeQuery(d.text)) return next.base === urlQ ? next : { ...next, base: urlQ };
  return urlQ === d.base ? next : null;
}

// 검색 지연 타이머 유지 여부. draft가 살아 있을 때만 true
// 바깥 사유(/explore 이동 · 뒤로 가기)로 draft를 버리면 false → 타이머 취소. 안 하면 지연 뒤 update(q)가 버린 검색어를 주소에 다시 넣음
// 입력이 이미 주소와 같아져도 false(기다릴 반영 없음)
export function searchTimerAlive(d: SearchDraft | null, urlQ: string, addr: string): boolean {
  return reconcileDraft(d, urlQ, addr) !== null;
}

// 선택 목록 정리: 투구 · 타격 id만, 중복 제거, 동작마다 최대 2건(앞쪽 우선)
function cleanSelection(ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const m = modeOfId(id);
    if (!m || out.includes(id)) continue;
    if (out.filter((x) => modeOfId(x) === m).length >= MAX_SELECT) continue;
    out.push(id);
  }
  return out;
}

const modeOfId = (id: string): Mode | null => (id.startsWith("pitch-") ? "pitch" : id.startsWith("swing-") ? "swing" : null);

// 상태 → 쿼리 문자열('?' 없음). 기본값은 생략, 키 순서 고정
export function serializeExploreState(s: ExploreState): string {
  const q = new URLSearchParams();
  if (s.mode !== "pitch") q.set("m", s.mode);
  if (s.level) q.set("lv", s.level);
  if (s.hand) q.set("h", s.hand);
  if (s.bucket) q.set("b", s.bucket);
  if (s.broken) q.set("br", "1");
  if (!s.unique) q.set("u", "0");
  if (normalizeQuery(s.q)) q.set("q", normalizeQuery(s.q));
  if (s.sort !== DEFAULT_STATE.sort || s.dir !== DEFAULT_STATE.dir) {
    q.set("s", s.sort);
    q.set("d", s.dir);
  }
  if (s.page > 1) q.set("p", String(s.page));
  for (const id of cleanSelection(s.sel)) q.append("sel", id);
  return q.toString();
}

// 다른 화면에서 탐색으로 보내는 주소(히트맵 드릴다운 등)
export function exploreHref(patch: Partial<ExploreState>): string {
  const qs = serializeExploreState({ ...DEFAULT_STATE, ...patch });
  return qs ? `/explore?${qs}` : "/explore";
}

// ---------- 상태 바꾸기 ----------

// 필터를 바꾸면 1쪽으로
export const withFilter = (s: ExploreState, patch: Partial<Omit<ExploreState, "page" | "mode" | "sel">>): ExploreState => ({
  ...s,
  ...patch,
  page: 1,
});

// 동작을 바꾸면 구간 · 쪽 초기화. 그 동작에 없는 정렬 열(배트 속도 · 어택 앵글)은 기본 정렬로
export function withMode(s: ExploreState, mode: Mode): ExploreState {
  const sortOk = SORT_KEYS[mode].includes(s.sort);
  return { ...s, mode, bucket: null, page: 1, sort: sortOk ? s.sort : DEFAULT_STATE.sort, dir: sortOk ? s.dir : DEFAULT_STATE.dir };
}

// 정렬 머리 누름: 같은 열이면 방향 반전, 새 열이면 그 열의 기본 방향. 쪽은 1쪽으로
export function withSort(s: ExploreState, key: SortKey): ExploreState {
  const dir = s.sort === key ? (s.dir === "asc" ? "desc" : "asc") : defaultDir(key);
  return { ...s, sort: key, dir, page: 1 };
}

export const hasFilter = (s: ExploreState) => !!(s.level || s.hand || s.bucket || s.broken || normalizeQuery(s.q) || !s.unique);

// 조건 모두 초기화. 정렬은 그대로, 선택은 clearSelection일 때만 지금 동작 것을 비움
export function resetFilters(s: ExploreState, clearSelection = false): ExploreState {
  return {
    ...s,
    level: null,
    hand: null,
    bucket: null,
    broken: false,
    unique: true,
    q: "",
    page: 1,
    sel: clearSelection ? s.sel.filter((id) => modeOfId(id) !== s.mode) : s.sel,
  };
}

// 비교 선택 토글. 지금 동작에서 3번째를 고르면 가장 먼저 고른 것을 빼고 넣음(replaced = true)
export function toggleSelect(s: ExploreState, id: string): { state: ExploreState; replaced: boolean } {
  const m = modeOfId(id);
  if (!m) return { state: s, replaced: false };
  if (s.sel.includes(id)) return { state: { ...s, sel: s.sel.filter((x) => x !== id) }, replaced: false };
  const mine = s.sel.filter((x) => modeOfId(x) === m);
  const drop = mine.length >= MAX_SELECT ? mine[0] : null;
  return { state: { ...s, sel: [...s.sel.filter((x) => x !== drop), id] }, replaced: drop !== null };
}

export const clearSelection = (s: ExploreState): ExploreState => ({ ...s, sel: s.sel.filter((id) => modeOfId(id) !== s.mode) });

// 지금 동작의 선택(목록에 있는 기록만, 고른 순서)
export const selectedIn = (s: ExploreState, ids: ReadonlySet<string>) => s.sel.filter((id) => modeOfId(id) === s.mode && ids.has(id));

// ---------- 목록 계산 ----------

// 필터 순서: 동작 → 리그 → 투타 → 구간(min ≤ v < max) → 어긋난 기록만 → 검색 → 선수별 대표 1건
// athletesKnown이 거짓(선수 번호 없음)이면 대표 1건 묶음을 하지 않음
export function filterRows(rows: readonly ExploreRow[], s: ExploreState, athletesKnown: boolean): ExploreRow[] {
  const bucket = s.bucket ? SPEED_BUCKETS[s.mode].find((b) => b.id === s.bucket) : null;
  const needle = normalizeQuery(s.q).toLowerCase().replace(/^#/, "");
  let out = rows.filter(
    (r) =>
      r.mode === s.mode &&
      (!s.level || r.level === s.level) &&
      (!s.hand || r.hand === s.hand) &&
      (!bucket || bucketOf(r.kmh, s.mode)?.id === bucket.id) &&
      (!s.broken || !r.inOrder) &&
      (!needle || matches(r, needle)),
  );
  if (s.unique && athletesKnown) out = bestPerAthlete(out);
  return out;
}

// 검색: 기록 번호(1031_2) · 선수 번호 · 리그 · 투타 글자 포함
function matches(r: ExploreRow, needle: string): boolean {
  const hay = [shortId(r.id), r.athlete ?? "", r.level ? (LEVEL_LABELS[r.level] ?? "") : "", levelLabel(r.level, true), handLabel(r.hand, r.mode)];
  return hay.some((h) => h.toLowerCase().includes(needle));
}

// 선수별 최고 속도 1건. 선수 번호가 없는 기록은 따로 1건으로 셈. 같은 속도면 앞 기록
function bestPerAthlete(rows: readonly ExploreRow[]): ExploreRow[] {
  const best = new Map<string, ExploreRow>();
  for (const r of rows) {
    const key = r.athlete ?? `#${r.id}`;
    const cur = best.get(key);
    if (!cur || (r.kmh ?? -Infinity) > (cur.kmh ?? -Infinity)) best.set(key, r);
  }
  return [...best.values()];
}

const collator = new Intl.Collator("ko", { numeric: true });

function sortValue(r: ExploreRow, key: SortKey): number | null {
  switch (key) {
    case "speed":
      return r.kmh;
    case "batSpeed":
      return r.batSpeedKmh;
    case "attackDeg":
      return r.attackDeg;
    case "tp":
      return r.tp;
    case "sepMax":
      return r.sepMax;
    case "inOrder":
      return r.inOrder ? 1 : 0;
    case "level":
      return r.level ? LEVEL_ORDER.indexOf(r.level) : null;
    case "hand":
      return r.hand === "R" ? 0 : r.hand === "L" ? 1 : null;
    default:
      return null;
  }
}

// 정렬: 값 없는 기록은 방향과 상관없이 맨 뒤. 같은 값이면 기록 번호 오름차순(쪽이 바뀌어도 순서 고정)
export function sortRows(rows: readonly ExploreRow[], key: SortKey, dir: SortDir): ExploreRow[] {
  const sign = dir === "asc" ? 1 : -1;
  const byId = (a: ExploreRow, b: ExploreRow) => collator.compare(a.id, b.id);
  return [...rows].sort((a, b) => {
    if (key === "id") return sign * byId(a, b);
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va == null || vb == null) return va == null && vb == null ? byId(a, b) : va == null ? 1 : -1;
    return va !== vb ? sign * (va - vb) : byId(a, b);
  });
}

// 쪽 나누기. 범위 밖 쪽은 끝 쪽으로 맞춤
export function paginate<T>(rows: readonly T[], page: number, per = PER_PAGE) {
  const pages = Math.max(1, Math.ceil(rows.length / per));
  const cur = Math.min(Math.max(1, page), pages);
  const start = (cur - 1) * per;
  return { page: cur, pages, start, items: rows.slice(start, start + per) };
}

// ---------- 요약 지표(KPI 4타일) ----------

export const HIST_BINS = 16;

export type ExploreKpis = {
  n: number;
  levelCounts: number[]; // LEVEL_ORDER 순서
  speed: { med: number; min: number; max: number; bins: number[]; medBin: number } | null;
  inOrder: { count: number; pct: number; byLevel: (number | null)[] }; // 리그에 기록이 없으면 null
  sep: ReturnType<typeof calcStats>;
};

export function exploreKpis(rows: readonly ExploreRow[]): ExploreKpis {
  const n = rows.length;
  const byLevel = LEVEL_ORDER.map((lv) => rows.filter((r) => r.level === lv));
  const speeds = rows.map((r) => r.kmh).filter((v): v is number => v != null && Number.isFinite(v));
  let speed: ExploreKpis["speed"] = null;
  if (speeds.length) {
    const min = Math.min(...speeds);
    const max = Math.max(...speeds);
    const med = quantile(speeds, 0.5);
    const span = max - min || 1;
    const bin = (v: number) => Math.min(HIST_BINS - 1, Math.floor(((v - min) / span) * HIST_BINS));
    const bins = new Array<number>(HIST_BINS).fill(0);
    for (const v of speeds) bins[bin(v)]++;
    speed = { med, min, max, bins, medBin: bin(med) };
  }
  const count = rows.filter((r) => r.inOrder).length;
  return {
    n,
    levelCounts: byLevel.map((l) => l.length),
    speed,
    inOrder: {
      count,
      pct: n ? Math.round((count / n) * 100) : 0,
      byLevel: byLevel.map((l) => (l.length ? Math.round((l.filter((r) => r.inOrder).length / l.length) * 100) : null)),
    },
    sep: calcStats(rows.map((r) => r.sepMax)),
  };
}

// 구간 이름 + 단위(문장 안 표기). "130 미만" → "130 km/h 미만", "130~135" → "130~135 km/h", "145+" → "145+ km/h"
export function bucketWithUnit(mode: Mode, id: string, unit: SpeedUnit): string {
  const b = SPEED_BUCKETS[mode].find((x) => x.id === id);
  if (!b) return "";
  const label = bucketLabel(b, unit);
  return label.endsWith(" 미만") ? `${label.slice(0, -3)} ${unitLabel(unit)} 미만` : `${label} ${unitLabel(unit)}`;
}

// 빈 결과 안내용 현재 조건 요약. 예: "좌투 · 마이너 · 130 km/h 미만 · 어긋난 기록만 · ‘1031’ 검색"
export function filterSummary(s: ExploreState, unit: SpeedUnit): string {
  const parts: string[] = [];
  if (s.hand) parts.push(handLabel(s.hand, s.mode));
  if (s.level) parts.push(levelLabel(s.level, true));
  if (s.bucket) parts.push(bucketWithUnit(s.mode, s.bucket, unit));
  if (s.broken) parts.push("어긋난 기록만");
  if (normalizeQuery(s.q)) parts.push(`‘${normalizeQuery(s.q)}’ 검색`);
  return parts.join(" · ");
}
