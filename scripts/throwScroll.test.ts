import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { throwTime } from "../lib/throwScroll.ts";

const M = { start: -714, foot: -158, zero: 0, end: 39 };

test("첫 화면 스크롤: 맨 위는 시작, 끝은 마지막 장면, 범위를 넘으면 양 끝에서 멈춤", () => {
  assert.equal(throwTime(0, M), -714);
  assert.equal(throwTime(1, M), 39);
  assert.equal(throwTime(-1, M), -714);
  assert.equal(throwTime(2, M), 39);
});

test("첫 화면 스크롤: 내릴수록 시각이 뒤로 가지 않고, 착지 ~ 릴리스가 절반 넘게 차지함", () => {
  const xs = Array.from({ length: 201 }, (_, i) => throwTime(i / 200, M));
  assert.ok(xs.every((v, i) => i === 0 || v >= xs[i - 1]));
  assert.ok(xs.filter((v) => v >= M.foot && v <= M.zero).length / xs.length > 0.5);
});

test("첫 화면 3D는 입력을 받지 않음: 휠 · 터치가 확대로 새지 않고 페이지를 내림", () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.match(read("components/HomeStage.tsx"), /<TrialScene [^>]*\bnight\b/);
  assert.match(read("components/TrialScene.tsx"), /<Canvas[\s\S]*?style=\{night \? \{ pointerEvents: "none" \} : undefined\}/);
});
