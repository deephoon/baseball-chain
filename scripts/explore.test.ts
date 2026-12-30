// lib/explore.ts 시험: URL 상태 왕복(필터 · 정렬 · 쪽 · 선택), 잘못된 값 정리, 선택 3건째 교체, 필터 순서 · 선수별 대표 1건, 정렬 · 쪽 나누기, KPI
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/explore.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_STATE,
  exploreHref,
  exploreKpis,
  filterRows,
  filterSummary,
  paginate,
  parseExploreState,
  resetFilters,
  selectedIn,
  serializeExploreState,
  sortRows,
  toExploreRows,
  toggleSelect,
  withMode,
  withSort,
  type ExploreRow,
  type ExploreState,
} from "../lib/explore.ts";
import { joinObp } from "../lib/obp.ts";

const read = (p: string) => JSON.parse(readFileSync(new URL(`../public/data/${p}`, import.meta.url), "utf8"));
const DATA = joinObp(read("chain-ref.json"), read("bat-ref.json"));
const ROWS = toExploreRows(DATA, null);
const roundTrip = (s: ExploreState) => parseExploreState(new URLSearchParams(serializeExploreState(s)));

// ---------- URL 왕복 ----------

test("URL 왕복: 필터 · 정렬 · 쪽 · 선택이 새로 고침(쿼리 → 상태) 뒤에도 그대로", () => {
  const s: ExploreState = {
    mode: "swing",
    level: "milb",
    hand: "L",
    bucket: "3",
    broken: true,
    unique: false,
    q: "103",
    sort: "attackDeg",
    dir: "asc",
    page: 4,
    sel: ["swing-103_1", "pitch-1031_2", "swing-125_4"],
  };
  assert.deepEqual(roundTrip(s), s);
  assert.equal(
    serializeExploreState(s),
    "m=swing&lv=milb&h=L&b=3&br=1&u=0&q=103&s=attackDeg&d=asc&p=4&sel=swing-103_1&sel=pitch-1031_2&sel=swing-125_4",
  );
});

test("URL: 기본 상태는 빈 쿼리, 빈 쿼리는 기본 상태", () => {
  assert.equal(serializeExploreState(DEFAULT_STATE), "");
  assert.deepEqual(parseExploreState(new URLSearchParams("")), DEFAULT_STATE);
  assert.equal(exploreHref({}), "/explore");
});

test("URL: 정렬 열만 바꾸면 그 열의 기본 방향(번호 · 리그 오름차순, 수치 내림차순)", () => {
  assert.equal(parseExploreState(new URLSearchParams("s=id")).dir, "asc");
  assert.equal(parseExploreState(new URLSearchParams("s=tp")).dir, "desc");
  // 기본 정렬(속도 내림차순)은 쿼리에 쓰지 않음, 속도 오름차순은 씀
  assert.equal(serializeExploreState({ ...DEFAULT_STATE, dir: "asc" }), "s=speed&d=asc");
});

test("URL: 모르는 값 · 다른 동작의 정렬 열 · 잘못된 쪽은 기본값", () => {
  const s = parseExploreState(new URLSearchParams("m=bat&lv=pro&h=X&b=9&br=yes&u=1&s=batSpeed&d=up&p=-3&q=%20%20"));
  assert.deepEqual(s, DEFAULT_STATE);
  // 쉼표로 여러 리그를 넣은 예전 주소도 깨지지 않음(전체로)
  assert.equal(parseExploreState(new URLSearchParams("lv=college,milb")).level, null);
  assert.equal(parseExploreState(new URLSearchParams("p=2.5")).page, 1);
  assert.equal(parseExploreState(new URLSearchParams(`q=${"9".repeat(80)}`)).q.length, 40);
});

test("URL: 선택은 투구 · 타격 각각 최대 2건, 중복 · 모르는 id는 버림", () => {
  const s = parseExploreState(
    new URLSearchParams("sel=pitch-a&sel=pitch-a&sel=pitch-b&sel=pitch-c&sel=swing-x&sel=bogus&sel=swing-y&sel=swing-z"),
  );
  assert.deepEqual(s.sel, ["pitch-a", "pitch-b", "swing-x", "swing-y"]);
});

// ---------- 상태 바꾸기 ----------

test("동작 전환: 구간 · 쪽 초기화, 타격 전용 정렬 열은 기본 정렬로, 선택은 동작별로 남음", () => {
  const s: ExploreState = { ...DEFAULT_STATE, mode: "swing", bucket: "2", page: 3, sort: "batSpeed", dir: "asc", sel: ["swing-1_1", "pitch-2_1"] };
  const p = withMode(s, "pitch");
  assert.equal(p.bucket, null);
  assert.equal(p.page, 1);
  assert.equal(p.sort, "speed");
  assert.equal(p.dir, "desc");
  assert.deepEqual(selectedIn(p, new Set(["pitch-2_1"])), ["pitch-2_1"]);
  // 두 동작 모두에 있는 열은 유지
  assert.equal(withMode({ ...s, sort: "tp" }, "pitch").sort, "tp");
});

test("정렬 머리: 같은 열은 방향 반전, 새 열은 기본 방향, 1쪽으로", () => {
  const a = withSort({ ...DEFAULT_STATE, page: 5 }, "speed");
  assert.equal(a.dir, "asc");
  assert.equal(a.page, 1);
  assert.equal(withSort(a, "id").dir, "asc");
  assert.equal(withSort(a, "sepMax").dir, "desc");
});

test("비교 선택: 3번째를 고르면 가장 먼저 고른 것을 빼고 넣음(다른 동작 선택은 그대로)", () => {
  let s: ExploreState = { ...DEFAULT_STATE, sel: ["swing-9_1"] };
  s = toggleSelect(s, "pitch-1_1").state;
  s = toggleSelect(s, "pitch-2_1").state;
  const r = toggleSelect(s, "pitch-3_1");
  assert.equal(r.replaced, true);
  assert.deepEqual(r.state.sel, ["swing-9_1", "pitch-2_1", "pitch-3_1"]);
  // 다시 누르면 해제
  const off = toggleSelect(r.state, "pitch-2_1");
  assert.equal(off.replaced, false);
  assert.deepEqual(off.state.sel, ["swing-9_1", "pitch-3_1"]);
});

test("조건 모두 초기화: 필터 · 쪽만 기본값, 정렬 유지. 확인 대화상자 경로는 지금 동작 선택도 비움", () => {
  const s: ExploreState = { ...DEFAULT_STATE, level: "college", hand: "R", bucket: "1", broken: true, unique: false, q: "10", page: 3, sort: "tp", sel: ["pitch-1_1", "pitch-2_1", "swing-3_1"] };
  const a = resetFilters(s);
  assert.deepEqual({ ...a, sort: "speed" }, { ...DEFAULT_STATE, sel: s.sel });
  assert.equal(a.sort, "tp");
  assert.deepEqual(resetFilters(s, true).sel, ["swing-3_1"]);
});

// ---------- 목록 계산 ----------

const row = (id: string, over: Partial<ExploreRow> = {}): ExploreRow => ({
  id, mode: "pitch", level: "college", hand: "R", kmh: 140, pelvis: -80, torso: -60, arm: 0, tp: 20, at: 60,
  inOrder: true, sepMax: 50, batSpeedKmh: null, attackDeg: null, athlete: null, ...over,
});

test("선수별 대표 1건: 선수 번호(athlete) 기준 최고 속도 1건. id 앞자리(세션)로 묶지 않음", () => {
  const rows = [
    row("pitch-1031_2", { athlete: "750", kmh: 145 }),
    row("pitch-1032_1", { athlete: "750", kmh: 147 }), // 세션은 다르지만 같은 선수
    row("pitch-1031_3", { athlete: "751", kmh: 130 }), // 세션은 같지만 다른 선수
    row("pitch-9_1", { athlete: null, kmh: 120 }),
    row("pitch-9_2", { athlete: null, kmh: 121 }),
  ];
  const s = { ...DEFAULT_STATE };
  assert.deepEqual(filterRows(rows, s, true).map((r) => r.id), ["pitch-1032_1", "pitch-1031_3", "pitch-9_1", "pitch-9_2"]);
  // 선수 번호를 모르면(기준표만) 묶지 않음
  assert.equal(filterRows(rows, s, false).length, 5);
  assert.equal(filterRows(rows, { ...s, unique: false }, true).length, 5);
});

test("필터: 리그 · 투타 · 구간(min ≤ v < max) · 어긋난 기록만 · 검색(# 무시, 선수 번호 · 리그 글자)", () => {
  const rows = [
    row("pitch-1_1", { kmh: 129.99 }),
    row("pitch-2_1", { kmh: 130, hand: "L" }),
    row("pitch-3_1", { kmh: 135, inOrder: false, level: "milb", athlete: "777" }),
  ];
  const f = (patch: Partial<ExploreState>) => filterRows(rows, { ...DEFAULT_STATE, unique: false, ...patch }, true).map((r) => r.id);
  assert.deepEqual(f({ bucket: "0" }), ["pitch-1_1"]);
  assert.deepEqual(f({ bucket: "1" }), ["pitch-2_1"]);
  assert.deepEqual(f({ hand: "L" }), ["pitch-2_1"]);
  assert.deepEqual(f({ broken: true }), ["pitch-3_1"]);
  assert.deepEqual(f({ level: "milb" }), ["pitch-3_1"]);
  assert.deepEqual(f({ q: "#2_1" }), ["pitch-2_1"]);
  assert.deepEqual(f({ q: "777" }), ["pitch-3_1"]);
  assert.deepEqual(f({ q: "마이너" }), ["pitch-3_1"]);
  assert.deepEqual(f({ q: "좌투" }), ["pitch-2_1"]);
  assert.deepEqual(f({ mode: "swing" }), []);
});

test("정렬: 값 없는 기록은 방향과 상관없이 맨 뒤, 같은 값은 번호 오름차순", () => {
  const rows = [row("pitch-3_1", { kmh: null }), row("pitch-10_1", { kmh: 140 }), row("pitch-2_1", { kmh: 140 }), row("pitch-1_1", { kmh: 150 })];
  assert.deepEqual(sortRows(rows, "speed", "desc").map((r) => r.id), ["pitch-1_1", "pitch-2_1", "pitch-10_1", "pitch-3_1"]);
  assert.deepEqual(sortRows(rows, "speed", "asc").map((r) => r.id), ["pitch-2_1", "pitch-10_1", "pitch-1_1", "pitch-3_1"]);
  // 번호는 숫자 순(10 > 2)
  assert.deepEqual(sortRows(rows, "id", "asc").map((r) => r.id), ["pitch-1_1", "pitch-2_1", "pitch-3_1", "pitch-10_1"]);
  // 리그는 고교 → 마이너 순서
  const lv = [row("pitch-a", { level: "milb" }), row("pitch-b", { level: "high_school" }), row("pitch-c", { level: "independent" })];
  assert.deepEqual(sortRows(lv, "level", "asc").map((r) => r.level), ["high_school", "independent", "milb"]);
});

// F4: 입력 중 검색어와 주소 값은 같은 정규화(normalizeQuery)로 비교 · 저장
test("F4 검색어 정규화: 끝 공백 · 40자 초과 입력 뒤에도 주소의 쪽(page=2) 유지", async () => {
  const { effectiveState, normalizeQuery } = await import("../lib/explore.ts");
  for (const typed of ["대학 ", " 대학", "가".repeat(45)]) {
    // 입력 → 주소 반영(직렬화 · 파싱) → 사용자가 2쪽으로 이동
    const url = { ...parseExploreState(new URLSearchParams(serializeExploreState({ ...DEFAULT_STATE, q: typed }))), page: 2 };
    const s = effectiveState(url, typed);
    assert.equal(s.page, 2, JSON.stringify(typed));
    assert.equal(url.q, normalizeQuery(typed));
  }
  // 정규화 결과가 다르면(새 검색어) 1쪽부터
  const url = { ...DEFAULT_STATE, q: "대학", page: 2 };
  assert.equal(effectiveState(url, "대학 1").page, 1);
  assert.equal(normalizeQuery("  ab  "), "ab");
  assert.equal(normalizeQuery("가".repeat(45)).length, 40);
});

test("G6 reconcileDraft: 끝 공백 · 40자 초과 입력 뒤 주소가 바깥에서 바뀌면(/explore 이동 · 뒤로 가기) 입력 상태를 버림", async () => {
  const { reconcileDraft, effectiveState, normalizeQuery, draftWrote } = await import("../lib/explore.ts");
  for (const typed of ["10 ", "가".repeat(45)]) {
    // 입력: 주소는 아직 이전 값("")
    let d = reconcileDraft({ text: typed, base: "", addrs: [""] }, "", "");
    assert.equal(d?.text, typed, "주소 반영 전에는 입력 유지");
    // 주소 반영(정규화 값) 뒤에도 입력창 글자(끝 공백 · 40자 넘는 글자)는 유지
    const mine = serializeExploreState({ ...DEFAULT_STATE, q: typed });
    d = reconcileDraft(draftWrote(d, mine), normalizeQuery(typed), mine);
    assert.equal(d?.text, typed, "내가 쓴 주소 값이면 입력 유지");
    // 바깥에서 주소가 바뀜(필터 없는 /explore로 이동)
    const after = reconcileDraft(d, "", "");
    const effectiveAfterReset = effectiveState({ ...DEFAULT_STATE, q: "" }, after?.text ?? null).q;
    assert.equal(after, null, JSON.stringify(typed));
    assert.equal(effectiveAfterReset, "");
    // 다른 검색어 주소(뒤로 가기 등)도 같음
    assert.equal(reconcileDraft(d, "대학", "q=%EB%8C%80%ED%95%99"), null);
  }
  // 주소와 글자가 정확히 같으면 입력 상태가 필요 없어 해제
  assert.equal(reconcileDraft({ text: "대학", base: "", addrs: [""] }, "대학", "x"), null);
  assert.equal(reconcileDraft(null, "대학", ""), null);
  // 입력이 그대로면 같은 객체를 돌려줌(렌더 중 setState 반복 방지)
  const same = { text: "10 ", base: "10", addrs: ["q=10"] };
  assert.equal(reconcileDraft(same, "10", "q=10"), same);
  // 화면 연결: 입력 상태는 이 헬퍼로만 맞춤
  const view = readFileSync(new URL("../components/Explore.tsx", import.meta.url), "utf8");
  assert.match(view, /reconcileDraft\(draft, url\.q, addr\)/);
});

// Q1: 입력 중(250 ms 안) 헤더 /explore · 뒤로 가기 등으로 주소가 바깥에서 바뀌면, q가 같아도(빈 검색어 그대로) draft와 대기 중 반영을 버림
// 판별 기준은 q가 아니라 "내가 마지막으로 쓴 주소"(입력 시작 때 주소 + 이 화면의 update가 쓴 주소)
test("Q1 reconcileDraft · searchTimerAlive: q가 같아도 주소가 내가 쓴 것과 다르면 버림, 내가 쓴 주소면 유지", async () => {
  const { reconcileDraft, searchTimerAlive, draftWrote } = await import("../lib/explore.ts");
  // 타격 · 대학 필터 화면에서 검색어 입력 시작(주소 q는 아직 "")
  const start = serializeExploreState({ ...DEFAULT_STATE, mode: "swing", level: "college" } as typeof DEFAULT_STATE);
  const d = { text: "ab", base: "", addrs: [start] };
  assert.equal(searchTimerAlive(d, "", start), true, "입력 중 주소 그대로면 대기 유지");
  // 헤더 /explore 클릭: 주소가 빈 쿼리로 바뀜. q는 여전히 ""
  assert.notEqual(start, "");
  assert.equal(reconcileDraft(d, "", ""), null);
  assert.equal(searchTimerAlive(d, "", ""), false);
  // 뒤로 가기로 다른 필터 주소(q 같음)
  const other = serializeExploreState({ ...DEFAULT_STATE, mode: "swing" } as typeof DEFAULT_STATE);
  assert.equal(searchTimerAlive(d, "", other), false);
  // 이 화면이 쓴 주소(입력 중 필터 버튼 · 검색 반영)는 바깥 변화가 아님
  const mine = serializeExploreState({ ...DEFAULT_STATE, mode: "swing", level: "college", broken: true } as typeof DEFAULT_STATE);
  assert.notEqual(mine, other);
  const d2 = draftWrote(d, mine)!;
  assert.equal(searchTimerAlive(d2, "", mine), true);
  // 반영된 뒤에는 그 주소만 내 주소로 남음 → 예전 시작 주소로 돌아가면(뒤로 가기) 버림
  const kept = reconcileDraft(d2, "", mine)!;
  assert.deepEqual(kept.addrs, [mine]);
  assert.equal(reconcileDraft(kept, "", start), null);
  assert.equal(draftWrote(null, mine), null);
  // 화면 연결: update가 쓴 주소를 draft에 기록
  const view = readFileSync(new URL("../components/Explore.tsx", import.meta.url), "utf8");
  assert.match(view, /setDraft\(\(d\) => draftWrote\(d, qs\)\)/);
});

// H3: 검색 지연 타이머는 입력 상태(draft)가 살아 있을 때만 유지. 바깥 사유(헤더 /explore · 뒤로 가기)로 draft를 버리면 타이머도 취소
// 취소하지 않으면 250 ms 뒤 update(q)가 바뀐 주소에 버린 검색어를 다시 넣음
test("H3 searchTimerAlive: draft를 버리는 주소 변화에서 false(타이머 취소), 입력 중 · 정규화 반영 중에는 true", async () => {
  const { searchTimerAlive: alive } = await import("../lib/explore.ts");
  const at = (q: string) => serializeExploreState({ ...DEFAULT_STATE, q });
  // 재현: "a"가 주소에 반영된 뒤 "ab" 입력 중(타이머 대기) 헤더 /explore 클릭 → 주소 q = ""
  const d = { text: "ab", base: "a", addrs: [at("a")] };
  assert.equal(alive(d, "a", at("a")), true);
  assert.equal(alive(d, "", at("")), false);
  // 뒤로 가기로 다른 검색어 주소
  assert.equal(alive(d, "zz", at("zz")), false);
  // 끝 공백 입력 중 주소가 정규화 값(내가 쓴 주소)이면 유지(입력 계속)
  assert.equal(alive({ text: "a ", base: "", addrs: [at(""), at("a")] }, "a", at("a")), true);
  // 반영 완료 · 입력이 주소와 같아짐 · draft 없음 → 기다릴 타이머 없음
  assert.equal(alive({ text: "a", base: "", addrs: [at("")] }, "a", at("a")), false);
  assert.equal(alive(null, "a", at("a")), false);
});

// (a) 좁은 화면 카드: 값 칸(td)의 font-mono가 ::before 줄 이름까지 이어지지 않게 줄 이름은 본문 글꼴
test("(a) 카드 줄 이름(td[data-label]::before)은 본문 글꼴 · 숫자 기본 폭", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const rule = css.match(/\.tbl-responsive tbody td\[data-label\]::before \{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /font-family:\s*var\(--font-sans\)/);
  assert.match(rule, /font-variant-numeric:\s*normal/);
});

test("H3 Explore: draft가 살아 있지 않으면 검색 타이머를 취소함(searchTimerAlive → clearTimeout)", () => {
  const view = readFileSync(new URL("../components/Explore.tsx", import.meta.url), "utf8");
  assert.match(view, /if \(!searchTimerAlive\(draft, url\.q, addr\)\) window\.clearTimeout\(timer\.current\)/);
});

// ---------- 되살린 시험(e94347e에서 실수로 빠짐) ----------

test("쪽 나누기: 쪽당 12줄, 범위 밖 쪽은 끝 쪽으로", () => {
  const xs = Array.from({ length: 30 }, (_, i) => i);
  assert.deepEqual(paginate(xs, 1).items, xs.slice(0, 12));
  const last = paginate(xs, 99);
  assert.equal(last.page, 3);
  assert.deepEqual(last.items, [24, 25, 26, 27, 28, 29]);
  assert.equal(paginate([], 4).pages, 1);
});

test("실데이터: 투구 411구 KPI(정상 연쇄 351건 = 85%), 어긋난 기록만 = 60건", () => {
  const pitch = filterRows(ROWS, { ...DEFAULT_STATE }, false);
  const k = exploreKpis(pitch);
  assert.equal(k.n, 411);
  assert.equal(k.inOrder.count, 351);
  assert.equal(k.inOrder.pct, 85);
  assert.equal(k.levelCounts.reduce((a, b) => a + b, 0), 411);
  assert.equal(k.speed!.bins.reduce((a, b) => a + b, 0), 411);
  assert.equal(filterRows(ROWS, { ...DEFAULT_STATE, broken: true }, false).length, 60);
  assert.equal(filterRows(ROWS, { ...DEFAULT_STATE, mode: "swing", broken: true }, false).length, 677 - 122);
});

test("빈 결과 안내: 지금 조건을 현장 어휘로 요약", () => {
  const s: ExploreState = { ...DEFAULT_STATE, hand: "L", level: "milb", bucket: "0", broken: true };
  assert.equal(filterSummary(s, "kmh"), "좌투 · 마이너 · 130 km/h 미만 · 어긋난 기록만");
  assert.equal(filterSummary({ ...s, mode: "swing", bucket: "4", broken: false }, "mph"), "좌타 · 마이너 · 99+ mph");
});

test("Q 3D 열기 판별: Storage 없으면(샘플 전용) 앱 내장 샘플만 열림. /explore · 비슷한 선수 · 영상 진단 링크가 같은 함수", async () => {
  const trial = (await import("../lib/trial.ts")) as unknown as { canOpenTrial?: (id: string, storage?: boolean) => boolean; SAMPLE_TRIALS: { id: string }[] };
  assert.equal(typeof trial.canOpenTrial, "function");
  const can = trial.canOpenTrial!;
  assert.equal(can("pitch-1031_2", false), true);
  assert.equal(can("pitch-2935_2", false), false);
  assert.equal(can("pitch-2935_2", true), true);
  const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  // 화면 연결: 열 수 없으면 링크 대신 "3D 없음" 글자
  for (const f of ["components/Explore.tsx", "components/coach/PeerList.tsx", "components/VideoDiagnosis.tsx"]) {
    const s = src(f);
    assert.match(s, /canOpenTrial\(/, f);
    assert.match(s, /3D 없음/, f);
  }
  assert.ok(!src("app/explore/page.tsx").includes("openable="), "판별 목록을 페이지에서 따로 만들지 않음");
});
