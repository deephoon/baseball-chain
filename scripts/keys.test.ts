// lib/keys.ts 시험: 재생 화면 전역 단축키(Space · ←/→)를 초점 요소의 기본 동작에 양보하는 규칙
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/keys.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shouldIgnoreShortcut, type KeyTarget } from "../lib/keys.ts";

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
  assert.equal(shouldIgnoreShortcut(summary, "Space"), true);
  // summary 안 글자 · 아이콘(svg)에서 눌러도 같음
  assert.equal(shouldIgnoreShortcut(el("svg", {}, summary), "Space"), true);
  const region = el("div", { role: "region", tabindex: "0", class: "table-region" }, main);
  assert.equal(shouldIgnoreShortcut(region, "ArrowLeft"), true);
  assert.equal(shouldIgnoreShortcut(region, "ArrowRight"), true);
  assert.equal(shouldIgnoreShortcut(el("td", {}, el("tr", {}, region)), "ArrowRight"), true);
});

test("G7 shouldIgnoreShortcut: 입력 · 버튼 · 슬라이더 · 탭 · 라디오에서는 그 요소의 키를 가로채지 않음", () => {
  assert.equal(shouldIgnoreShortcut(el("input", {}, main, { type: "text" }), "Space"), true);
  assert.equal(shouldIgnoreShortcut(el("textarea", {}, main), "ArrowLeft"), true);
  assert.equal(shouldIgnoreShortcut(el("select", {}, main), "ArrowRight"), true);
  assert.equal(shouldIgnoreShortcut(el("div", {}, main, { isContentEditable: true }), "Space"), true);
  const button = el("button", {}, main);
  assert.equal(shouldIgnoreShortcut(button, "Space"), true);
  assert.equal(shouldIgnoreShortcut(el("span", {}, button), "Space"), true);
  assert.equal(shouldIgnoreShortcut(el("a", { href: "/x" }, main), "Space"), true);
  // 구간 곡선(role=slider)은 자기 화살표 처리
  const slider = el("div", { role: "slider", tabindex: "0" }, main);
  assert.equal(shouldIgnoreShortcut(slider, "ArrowLeft"), true);
  assert.equal(shouldIgnoreShortcut(el("path", {}, el("svg", {}, slider)), "ArrowRight"), true);
  // 탭 목록 · 라디오 묶음(Segmented)은 화살표로 항목 이동
  assert.equal(shouldIgnoreShortcut(el("button", { role: "tab" }, el("div", { role: "tablist" }, main)), "ArrowRight"), true);
  assert.equal(shouldIgnoreShortcut(el("button", { role: "radio" }, el("div", { role: "radiogroup" }, main)), "ArrowLeft"), true);
});

test("G7 shouldIgnoreShortcut: 본문 · 재생 막대(range)에서는 단축키 그대로", () => {
  assert.equal(shouldIgnoreShortcut(null, "Space"), false);
  assert.equal(shouldIgnoreShortcut(body, "Space"), false);
  assert.equal(shouldIgnoreShortcut(el("div", {}, main), "ArrowRight"), false);
  // 재생 시점 슬라이더(input range): ←/→ 1프레임 · Space 재생(기존 동작 유지)
  const scrub = el("input", { id: "stage-scrubber" }, main, { type: "range" });
  assert.equal(shouldIgnoreShortcut(scrub, "ArrowRight"), false);
  assert.equal(shouldIgnoreShortcut(scrub, "Space"), false);
  // 버튼 위 ←/→는 버튼 기본 동작이 없어 단축키
  assert.equal(shouldIgnoreShortcut(el("button", {}, main), "ArrowLeft"), false);
});

test("G7 TrialViewer: 전역 단축키가 순수 함수 판별을 씀(SVG 대상 포함)", () => {
  const src = readFileSync(new URL("../components/TrialViewer.tsx", import.meta.url), "utf8");
  assert.match(src, /shouldIgnoreShortcut\(e\.target instanceof Element \? e\.target : null, e\.code\)/);
});

// 질문 결정 1: 버튼 · summary에 Space를 양보하는 것은 키보드 초점(:focus-visible)일 때만. 마우스로 누른 뒤 Space = 재생
test("Q1 shouldIgnoreShortcut: 마우스로 누른 버튼 · summary(:focus-visible 아님) 위 Space는 단축키(재생)", () => {
  const vis = (v: boolean) => ({ matches: (s: string) => (s === ":focus-visible" ? v : false) });
  assert.equal(shouldIgnoreShortcut(el("button", {}, main, vis(false)), "Space"), false);
  assert.equal(shouldIgnoreShortcut(el("button", {}, main, vis(true)), "Space"), true);
  assert.equal(shouldIgnoreShortcut(el("summary", {}, main, vis(false)), "Space"), false);
  assert.equal(shouldIgnoreShortcut(el("summary", {}, main, vis(true)), "Space"), true);
  assert.equal(shouldIgnoreShortcut(el("button", { role: "tab" }, el("div", { role: "tablist" }, main), vis(false)), "Space"), false);
  // 입력 · 표 영역은 초점 종류와 상관없이 양보
  assert.equal(shouldIgnoreShortcut(el("input", {}, main, { type: "text", ...vis(false) }), "Space"), true);
  assert.equal(shouldIgnoreShortcut(el("div", { role: "region", tabindex: "0" }, main, vis(false)), "Space"), true);
  // 탭 목록 화살표는 초점 종류와 상관없이 양보
  assert.equal(shouldIgnoreShortcut(el("button", { role: "tab" }, el("div", { role: "tablist" }, main), vis(false)), "ArrowRight"), true);
});
