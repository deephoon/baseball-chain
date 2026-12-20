// lib/keys.ts 시험: 재생 화면 전역 단축키(Space · ←/→)를 초점 요소의 기본 동작에 양보하는 규칙
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/keys.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inputModality, nextModality, shouldIgnoreShortcut, trackInputModality, type KeyTarget } from "../lib/keys.ts";

// DOM 없이 쓰는 가짜 요소. 속성 · 부모 사슬만 흉내
type Fake = KeyTarget & { attrs: Record<string, string> };
function el(tagName: string, attrs: Record<string, string> = {}, parent: Fake | null = null, extra: Partial<KeyTarget> = {}): Fake {
  return {
    tagName: tagName.toUpperCase(),
    attrs,
    parentElement: parent,
    getAttribute: (n: string) => attrs[n] ?? null,
    ...extra,
  };
}

const body = el("body");
const main = el("main", {}, body);

test("G7 shouldIgnoreShortcut: summary 위 Space(접기 · 열기)와 표 영역 위 ←/→(가로 스크롤)는 양보", () => {
  const details = el("details", {}, main);
  const summary = el("summary", {}, details);
  assert.equal(shouldIgnoreShortcut(summary, "Space", "keyboard"), true);
  // summary 안 글자 · 아이콘(svg)에서 눌러도 같음
  assert.equal(shouldIgnoreShortcut(el("svg", {}, summary), "Space", "keyboard"), true);
  const region = el("div", { role: "region", tabindex: "0", class: "table-region" }, main);
  assert.equal(shouldIgnoreShortcut(region, "ArrowLeft", "keyboard"), true);
  assert.equal(shouldIgnoreShortcut(region, "ArrowRight", "keyboard"), true);
  assert.equal(shouldIgnoreShortcut(el("td", {}, el("tr", {}, region)), "ArrowRight", "keyboard"), true);
});

test("G7 shouldIgnoreShortcut: 입력 · 버튼 · 슬라이더 · 탭 · 라디오에서는 그 요소의 키를 가로채지 않음", () => {
  assert.equal(shouldIgnoreShortcut(el("input", {}, main, { type: "text" }), "Space", "keyboard"), true);
  assert.equal(shouldIgnoreShortcut(el("textarea", {}, main), "ArrowLeft", "keyboard"), true);
  assert.equal(shouldIgnoreShortcut(el("select", {}, main), "ArrowRight", "keyboard"), true);
  assert.equal(shouldIgnoreShortcut(el("div", {}, main, { isContentEditable: true }), "Space", "keyboard"), true);
  const button = el("button", {}, main);
  assert.equal(shouldIgnoreShortcut(button, "Space", "keyboard"), true);
  assert.equal(shouldIgnoreShortcut(el("span", {}, button), "Space", "keyboard"), true);
  assert.equal(shouldIgnoreShortcut(el("a", { href: "/x" }, main), "Space", "keyboard"), true);
  // 구간 곡선(role=slider)은 자기 화살표 처리
  const slider = el("div", { role: "slider", tabindex: "0" }, main);
  assert.equal(shouldIgnoreShortcut(slider, "ArrowLeft", "keyboard"), true);
  assert.equal(shouldIgnoreShortcut(el("path", {}, el("svg", {}, slider)), "ArrowRight", "keyboard"), true);
  // 탭 목록 · 라디오 묶음(Segmented)은 화살표로 항목 이동
  assert.equal(shouldIgnoreShortcut(el("button", { role: "tab" }, el("div", { role: "tablist" }, main)), "ArrowRight", "keyboard"), true);
  assert.equal(shouldIgnoreShortcut(el("button", { role: "radio" }, el("div", { role: "radiogroup" }, main)), "ArrowLeft", "keyboard"), true);
});

test("G7 shouldIgnoreShortcut: 본문 · 재생 막대(range)에서는 단축키 그대로", () => {
  assert.equal(shouldIgnoreShortcut(null, "Space", "keyboard"), false);
  assert.equal(shouldIgnoreShortcut(body, "Space", "keyboard"), false);
  assert.equal(shouldIgnoreShortcut(el("div", {}, main), "ArrowRight", "keyboard"), false);
  // 재생 시점 슬라이더(input range): ←/→ 1프레임 · Space 재생(기존 동작 유지)
  const scrub = el("input", { id: "stage-scrubber" }, main, { type: "range" });
  assert.equal(shouldIgnoreShortcut(scrub, "ArrowRight", "keyboard"), false);
  assert.equal(shouldIgnoreShortcut(scrub, "Space", "keyboard"), false);
  // 버튼 위 ←/→는 버튼 기본 동작이 없어 단축키
  assert.equal(shouldIgnoreShortcut(el("button", {}, main), "ArrowLeft", "keyboard"), false);
});

test("G7 TrialViewer: 전역 단축키가 순수 함수 판별을 씀(SVG 대상 포함)", () => {
  const src = readFileSync(new URL("../components/TrialViewer.tsx", import.meta.url), "utf8");
  assert.match(src, /shouldIgnoreShortcut\(e\.target instanceof Element \? e\.target : null, e\.code, inputModality\(\)\)/);
});

// N2: Space 양보는 브라우저 :focus-visible이 아니라 앱이 기록한 마지막 입력 방식으로 판별
// Chrome은 마우스 클릭 뒤 keydown 전에 :focus-visible을 true로 바꿔, 그 상태에 기대면 Space가 버튼을 다시 누름
test("N2 shouldIgnoreShortcut: 입력 방식 pointer면 버튼 · summary 위 Space = 재생(양보 안 함), keyboard면 양보", () => {
  const button = el("button", {}, main);
  const summary = el("summary", {}, el("details", {}, main));
  const tab = el("button", { role: "tab" }, el("div", { role: "tablist" }, main));
  for (const t of [button, summary, tab, el("a", { href: "/x" }, main)]) {
    assert.equal(shouldIgnoreShortcut(t, "Space", "pointer"), false);
    assert.equal(shouldIgnoreShortcut(t, "Space", "keyboard"), true);
  }
  // :focus-visible을 true라고 답하는 요소(Chrome 실측 상태)도 입력 방식이 pointer면 재생
  const visible = el("button", {}, main, { matches: (s: string) => s === ":focus-visible" } as unknown as Partial<KeyTarget>);
  assert.equal(shouldIgnoreShortcut(visible, "Space", "pointer"), false);
  // 입력 · 표 영역은 입력 방식과 상관없이 양보
  assert.equal(shouldIgnoreShortcut(el("input", {}, main, { type: "text" }), "Space", "pointer"), true);
  assert.equal(shouldIgnoreShortcut(el("div", { role: "region", tabindex: "0" }, main), "Space", "pointer"), true);
  // 탭 목록 화살표는 입력 방식과 상관없이 양보
  assert.equal(shouldIgnoreShortcut(tab, "ArrowRight", "pointer"), true);
});

test("N2 nextModality: pointerdown → pointer, Tab · Shift+Tab · 초점 이동 화살표 keydown → keyboard, 그 밖 키는 유지", () => {
  const tab = el("button", { role: "tab" }, el("div", { role: "tablist" }, main));
  assert.equal(nextModality("keyboard", { type: "pointerdown" }), "pointer");
  assert.equal(nextModality("pointer", { type: "keydown", code: "Tab", target: main }), "keyboard");
  assert.equal(nextModality("pointer", { type: "keydown", code: "Tab", shiftKey: true, target: main }), "keyboard");
  // 탭 목록 안 화살표 = 초점 이동
  assert.equal(nextModality("pointer", { type: "keydown", code: "ArrowRight", target: tab }), "keyboard");
  assert.equal(nextModality("pointer", { type: "keydown", code: "ArrowDown", target: tab }), "keyboard");
  // 본문 위 화살표(프레임 이동 단축키) · Space · 글자 키는 입력 방식을 바꾸지 않음
  assert.equal(nextModality("pointer", { type: "keydown", code: "ArrowRight", target: el("button", {}, main) }), "pointer");
  assert.equal(nextModality("pointer", { type: "keydown", code: "Space", target: main }), "pointer");
  assert.equal(nextModality("pointer", { type: "keydown", code: "KeyA", target: main }), "pointer");
  assert.equal(nextModality("keyboard", { type: "keydown", code: "Space", target: main }), "keyboard");
});

// 실제 이벤트 순서 흉내: pointerdown → click → keydown Space. 문서 리스너(trackInputModality)와 재생 화면 판별을 함께 돌림
test("N2 이벤트 순서: 마우스로 버튼을 누른 뒤 Space는 기본 동작(버튼 click)을 막고 재생, Tab으로 온 뒤 Space는 양보", () => {
  const doc = new EventTarget();
  const stop = trackInputModality(doc);
  const button = el("button", {}, main);
  let toggles = 0;
  // TrialViewer 전역 keydown과 같은 판별
  const onKey = (e: Event & { code?: string }) => {
    if (shouldIgnoreShortcut(button, e.code!, inputModality())) return;
    if (e.code === "Space") {
      e.preventDefault();
      toggles++;
    }
  };
  const key = (code: string, extra: Record<string, unknown> = {}) => Object.assign(new Event("keydown", { cancelable: true }), { code, ...extra });
  doc.addEventListener("keydown", (e) => onKey(e as Event & { code?: string }));
  try {
    doc.dispatchEvent(new Event("pointerdown"));
    doc.dispatchEvent(new Event("click"));
    const space = key("Space");
    doc.dispatchEvent(space);
    assert.equal(space.defaultPrevented, true, "버튼 click 막음");
    assert.equal(toggles, 1);
    // Tab으로 초점 이동 뒤 Space는 버튼에 양보
    doc.dispatchEvent(key("Tab"));
    const space2 = key("Space");
    doc.dispatchEvent(space2);
    assert.equal(space2.defaultPrevented, false);
    assert.equal(toggles, 1);
  } finally {
    stop();
  }
  // 리스너를 뗀 뒤에는 입력 방식이 바뀌지 않음
  const before = inputModality();
  doc.dispatchEvent(new Event(before === "pointer" ? "keydown" : "pointerdown"));
  assert.equal(inputModality(), before);
});

test("N2 TrialViewer: 문서에 입력 방식 리스너를 붙이고, 전역 단축키 판별에 기록한 입력 방식을 넘김", () => {
  const src = readFileSync(new URL("../components/TrialViewer.tsx", import.meta.url), "utf8");
  assert.match(src, /trackInputModality\(document\)/);
  assert.match(src, /shouldIgnoreShortcut\(e\.target instanceof Element \? e\.target : null, e\.code, inputModality\(\)\)/);
  // :focus-visible 의존 제거
  assert.ok(!readFileSync(new URL("../lib/keys.ts", import.meta.url), "utf8").includes('":focus-visible"'));
});

// 입력 방식 값은 모듈 전역이라 재생 화면 밖(리스너 없음)에서 갱신되지 않음. 재생 화면이 붙을 때(trackInputModality) pointer로 초기화
test("입력 방식: 재생 화면이 붙을 때 이전 화면에서 남은 값(keyboard)을 pointer로 초기화", () => {
  const prev = new EventTarget();
  const stop1 = trackInputModality(prev);
  prev.dispatchEvent(Object.assign(new Event("keydown"), { code: "Tab" }));
  assert.equal(inputModality(), "keyboard");
  stop1();
  // 재생 화면 밖에서 마우스를 써도 리스너가 없어 갱신 안 됨
  prev.dispatchEvent(new Event("pointerdown"));
  assert.equal(inputModality(), "keyboard");
  // 재생 화면이 다시 붙으면 pointer에서 시작
  const stop2 = trackInputModality(new EventTarget());
  try {
    assert.equal(inputModality(), "pointer");
  } finally {
    stop2();
  }
});
