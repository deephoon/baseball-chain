// 화면 소스 전수 시험: 근거 색 배지 글자 라벨(R-01), 값 표시 소수 자리(0이 아닌 값이 0으로 안 보임), 비동기 로드 경합
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/screens.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (f: string) => readFileSync(new URL(f, root), "utf8");
const list = (dir: string, ext: RegExp) =>
  readdirSync(new URL(dir, root), { recursive: true })
    .map(String)
    .filter((f) => ext.test(f))
    .map((f) => `${dir}${f}`);
// 주석 줄 · 블록 주석 · JSX 주석 빼기(줄 번호 유지)
const stripComments = (s: string) =>
  s
    .replace(/\{\/\*[\s\S]*?\*\/\}|\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ""))
    .split("\n")
    .map((l) => (l.trimStart().startsWith("//") ? "" : l))
    .join("\n");

// ---------- Q2(R-01): 근거 색(실측 · 계산 · 추정) 배지는 글자 라벨과 함께 ----------

const EVIDENCE_TONE: Record<string, string> = { measured: "실측", calculated: "계산", estimated: "추정", sky: "실측", amber: "추정" };

test("Q2 소스 전수: app · components의 Badge가 근거 색 tone을 쓰면 그 근거 글자(실측 · 계산 · 추정)가 배지 안에 있음, 근거 클래스 직접 사용 없음", () => {
  const files = [...list("app/", /\.tsx$/), ...list("components/", /\.tsx$/)].filter((f) => f !== "components/ui.tsx");
  assert.ok(files.includes("components/TrialViewer.tsx") && files.includes("app/page.tsx"));
  const bad: string[] = [];
  let seen = 0;
  for (const f of files) {
    const src = stripComments(read(f));
    for (const m of src.matchAll(/<Badge\b((?:[^>"{]|"[^"]*"|\{[^}]*\})*?)(\/>|>([\s\S]*?)<\/Badge>)/g)) {
      const attrs = m[1];
      const kids = m[3] ?? "";
      const lit = /\btone="(\w+)"/.exec(attrs)?.[1];
      if (lit && lit in EVIDENCE_TONE) {
        seen++;
        if (!kids.includes(EVIDENCE_TONE[lit])) bad.push(`${f}: tone="${lit}" 글자 없음 → ${kids.trim().slice(0, 40)}`);
      }
      // 식으로 고르는 tone에 근거 색 이름이 들어가면 글자 라벨을 보장할 수 없음(EvidenceBadge 사용)
      const expr = /\btone=\{([^}]*)\}/.exec(attrs)?.[1];
      if (expr && Object.keys(EVIDENCE_TONE).some((k) => expr.includes(`"${k}"`))) bad.push(`${f}: tone={${expr}}`);
    }
    if (/\bev-[mce]\b/.test(src)) bad.push(`${f}: ev-* 클래스 직접 사용`);
  }
  assert.ok(seen >= 2, `근거 색 배지 ${seen}`);
  assert.deepEqual(bad, []);
});

test("Q2 TrialViewer 타격 머리: 배트 속도는 실제 쓰는 값(Blast 센서)의 근거 '실측', 어택 앵글은 '계산'을 EvidenceBadge로", async () => {
  const { METRICS } = await import("../lib/compare.ts");
  const ev = (k: string) => METRICS.swing.find((d) => d.key === k)?.evidence;
  assert.equal(ev("batSpeedKmh"), "실측");
  assert.equal(ev("attackDeg"), "계산");
  // 화면 배트 속도 값(row.batSpeedKmh)은 센서 값(batSensorKmh)에서만 옴. 마커 계산 값으로 바뀌면 근거도 바꿔야 함
  assert.match(read("lib/obp.ts"), /batSpeedKmh: b\?\.batSensorKmh \?\? null/);
  const src = stripComments(read("components/TrialViewer.tsx"));
  assert.match(src, /배트 속도 \{formatSpeed\(row\.batSpeedKmh, unit\)\}<\/Badge>\s*<EvidenceBadge kind=\{swingEvidence\("batSpeedKmh"\)\} \/>/);
  assert.match(src, /어택 앵글 \{[^}]+\}°<\/Badge>\s*<EvidenceBadge kind=\{swingEvidence\("attackDeg"\)\} \/>/);
});

// ---------- Q3: 값 표시 toFixed 전수. 0이 아닌 값이 "0.00" · "0.0"으로 보이지 않게 공용 형식 함수(fixedNum · formatValue)만 ----------

// 코칭 · 비교(기록 화면) · 탐색 · 패턴 화면 소스
const Q3_FILES = [
  ...list("components/coach/", /\.tsx?$/),
  "components/TrialViewer.tsx",
  "components/CompareSections.tsx",
  "components/BatPanel.tsx",
  "components/MotionViewer.tsx",
  "components/RangeBar.tsx",
  "components/TimingTrack.tsx",
  "components/ChainStrip.tsx",
  "components/Explore.tsx",
  "components/ExploreKpis.tsx",
  "components/Patterns.tsx",
  "lib/compare.ts",
  "lib/explore.ts",
  "lib/patterns.ts",
  "lib/obp.ts",
  "lib/units.ts",
  "lib/viz.ts",
];
// 의도된 고정 자리(값 표시가 아님): SVG 좌표 · 축 눈금 · 공용 형식 함수 자체
const Q3_EXCEPT: [string, string][] = [
  ["components/MotionViewer.tsx", "d += `${first < 0 ? \"M\" : \"L\"}${px.toFixed(1)},${y(v).toFixed(1)}`;"],
  ["components/MotionViewer.tsx", "return { line: d, area: d ? `${d}L${lastX.toFixed(1)},${y(0).toFixed(1)}L${first.toFixed(1)},${y(0).toFixed(1)}Z` : \"\" };"],
  ["components/MotionViewer.tsx", "g.setAttribute(\"transform\", `translate(${x(ms).toFixed(1)} 0)`);"],
  ["components/MotionViewer.tsx", "<g transform={`translate(${px.toFixed(1)} 0)`} opacity={inside ? 1 : 0.28} pointerEvents=\"none\">"],
  ["components/coach/model.ts", "d += `${pen ? \"L\" : \"M\"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;"],
  ["components/coach/model.ts", "const up = run.map((i) => `${x(i).toFixed(1)} ${y(mean[i]! + sd[i]!).toFixed(1)}`);"],
  ["components/coach/model.ts", "const down = [...run].reverse().map((i) => `${x(i).toFixed(1)} ${y(mean[i]! - sd[i]!).toFixed(1)}`);"],
  ["components/coach/CurveChart.tsx", "const tickText = (v: number, step: number) => (step >= 1 ? Math.round(v).toString() : v.toFixed(step >= 0.1 ? 1 : 2));"],
  ["lib/units.ts", "const s = v.toFixed(digits);"],
];

test("Q3 소스 전수: 코칭 · 비교 · 탐색 · 패턴 화면 소스의 toFixed는 예외 목록(SVG 좌표 · 축 눈금 · 형식 함수)뿐", () => {
  const hits: string[] = [];
  for (const f of Q3_FILES) {
    const lines = stripComments(read(f)).split("\n");
    lines.forEach((l, i) => {
      if (!l.includes(".toFixed(")) return;
      if (Q3_EXCEPT.some(([ef, s]) => ef === f && l.trim() === s)) return;
      hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 90)}`);
    });
  }
  assert.deepEqual(hits, []);
  // 예외 목록이 낡지 않게: 목록의 줄이 실제로 있음
  for (const [f, s] of Q3_EXCEPT) assert.ok(stripComments(read(f)).split("\n").some((l) => l.trim() === s), `${f}: ${s}`);
});

test("Q3 fixedNum: 고정 자리로 반올림해 0이 되는 0 아닌 값은 유효숫자 2자리, 0 · 그 외는 고정 자리 그대로", async () => {
  const { fixedNum, formatSpeed } = await import("../lib/units.ts");
  assert.equal(fixedNum(0.000363, 2), "0.00036");
  assert.equal(fixedNum(-0.004, 1), "-0.0040");
  assert.equal(fixedNum(0.04, 1), "0.040");
  assert.equal(fixedNum(0, 2), "0.00");
  assert.equal(fixedNum(1.234, 2), "1.23");
  assert.equal(fixedNum(12.34, 0), "12");
  assert.equal(fixedNum(0.4, 0), "0.40");
  assert.equal(formatSpeed(0.01, "kmh"), "0.010 km/h");
  assert.equal(formatSpeed(140.44, "kmh"), "140.4 km/h");
});

// ---------- Q6: 키(동작 · 기록 id)별 비동기 로드. 늦게 온 이전 응답 · 다른 키 응답은 버리고 키가 바뀌면 불러오는 중 ----------

type Deferred<T> = { p: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const p = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { p, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("Q6 startLoad · loadedFor: 동작을 pitch → swing으로 바꾸면 pitch 응답이 늦게 와도 화면 상태는 swing, 키가 바뀐 직후는 불러오는 중(null)", async () => {
  const { startLoad, loadedFor } = await import("../lib/load.ts");
  const pending: Record<string, Deferred<string>> = { pitch: deferred(), swing: deferred() };
  let state: unknown = null;
  const set = (s: unknown) => (state = s);
  // 효과 실행 · 정리 흉내: pitch 시작 → motion이 swing으로 바뀜(정리) → swing 시작
  const stopPitch = startLoad("pitch", (k) => pending[k].p, set);
  stopPitch();
  startLoad("swing", (k) => pending[k].p, set);
  pending.swing.resolve("swing-data");
  await tick();
  pending.pitch.resolve("pitch-data");
  await tick();
  assert.deepEqual(state, { key: "swing", ok: true, value: "swing-data" });
  // 이전 키 결과는 지금 키에서 안 보임(불러오는 중)
  assert.equal(loadedFor(state as never, "pitch"), null);
  assert.deepEqual(loadedFor(state as never, "swing"), state);
  // 실패도 같은 키로 기록, 정리 뒤 실패는 버림
  const d = deferred<string>();
  let s2: unknown = "untouched";
  const stop = startLoad("pitch", () => d.p, (s) => (s2 = s));
  stop();
  d.reject(new Error("x"));
  await tick();
  assert.equal(s2, "untouched");
  const e = deferred<string>();
  startLoad("pitch", () => e.p, (s) => (s2 = s));
  e.reject(new Error("네트워크"));
  await tick();
  assert.deepEqual(s2, { key: "pitch", ok: false, message: "네트워크" });
});

test("Q6 소스 전수: 화면 부품의 비동기 로드(.then)는 공용 startLoad로만(정리 · 키 일치 가드). 예외는 키 없는 한 번 동기화(취소 가드 있음)와 기록 저장 영역", () => {
  // 예외: SessionHistory syncCloud(키 없음, alive 가드), 기록 저장 영역(QuickLog · SessionRecord · ZoneReport, 이번 작업 범위 밖)
  const EXCEPT = new Set(["components/SessionHistory.tsx", "components/QuickLog.tsx", "components/SessionRecord.tsx", "components/ZoneReport.tsx"]);
  const bad: string[] = [];
  for (const f of [...list("components/", /\.tsx$/), ...list("app/", /\.tsx$/)]) {
    if (EXCEPT.has(f)) continue;
    const src = stripComments(read(f));
    if (/\.then\(/.test(src)) bad.push(f);
  }
  assert.deepEqual(bad, []);
  // 같은 방식: 동작 · 기록 id가 바뀌면 이전 결과를 쓰지 않음(loadedFor로 키 일치 확인)
  for (const f of ["components/VideoCoach.tsx", "components/coach/CoachPanel.tsx", "components/TrialViewer.tsx"]) {
    const src = stripComments(read(f));
    assert.match(src, /startLoad\(/, f);
    assert.match(src, /loadedFor\(/, f);
  }
});

// ---------- 첫 화면: 감춘 글 상자가 링크를 덮지 않음 ----------

test("휴대폰 첫 화면에서 감춘 순서 표는 visibility도 꺼서 「바로 3D로 보기」를 덮지 않음", () => {
  const rule = /\.home-copy:not\(\.is-away\) ~ \.home-order,\s*\.home-order:has\(~ \.home-end\.is-here\) \{([^}]*)\}/.exec(read("app/globals.css"))?.[1] ?? "";
  assert.match(rule, /visibility:\s*hidden/);
});
