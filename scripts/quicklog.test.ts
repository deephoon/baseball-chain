// lib/quicklog.ts 시험. 빠른 기록에서 역할 전환 = 새 묶음(E3), 저장 중 고른 칸 유지(F3)
// 실행: pnpm test:web

import { test } from "node:test";
import assert from "node:assert/strict";
import { afterSave, afterUndo, choose, withRole, type Run } from "../lib/quicklog.ts";

type R = { id: string };
const start: Run<R> = { role: "batter", n: 0, count: 0, last: null, zone: null, intended: null, sel: 0 };
const fresh = (role: string, n: number) => ({ role, n, count: 0, last: null, zone: null, intended: null, sel: 0 });

test("E3 역할 전환: 개수 · 되돌리기 대상 초기화, 묶음 번호 증가", () => {
  let run = afterSave(afterSave(afterSave(start, 0, { id: "a" }, 0), 0, { id: "b" }, 0), 0, { id: "c" }, 0);
  assert.deepEqual([run.count, run.last?.id], [3, "c"]);
  run = withRole(run, "pitcher");
  assert.deepEqual(run, fresh("pitcher", 1));
  // 같은 역할은 그대로(같은 객체)
  assert.equal(withRole(run, "pitcher"), run);
});

test("E3 역할 전환: 타자 → 투수 → 타자도 새 묶음", () => {
  const run = withRole(withRole(afterSave(start, 0, { id: "a" }, 0), "pitcher"), "batter");
  assert.deepEqual(run, fresh("batter", 2));
});

test("E3 전환 중 끝난 저장: 이전 묶음 저장 결과는 새 묶음 개수 · 되돌리기에 안 섞임", () => {
  const switched = withRole(afterSave(start, 0, { id: "a" }, 0), "pitcher");
  assert.equal(afterSave(switched, 0, { id: "late" }, 0), switched);
});

test("E3 전환 중 끝난 되돌리기: 새 묶음 개수를 줄이지 않음", () => {
  const switched = afterSave(withRole(afterSave(start, 0, { id: "a" }, 0), "pitcher"), 1, { id: "p1" }, 0);
  assert.equal(afterUndo(switched, 0, "a"), switched);
  assert.deepEqual(afterUndo(switched, 1, "p1"), fresh("pitcher", 1));
});

// ---------- F3 저장 중 고른 칸 ----------

test("F3 저장 완료: 저장에 쓴 칸은 비움(다음 공 준비)", () => {
  const picked = choose(start, { zone: "in-5" });
  const saved = afterSave(picked, 0, { id: "a" }, picked.sel);
  assert.deepEqual([saved.zone, saved.intended, saved.count], [null, null, 1]);
});

test("F3 저장 중 고른 칸 유지: 저장이 끝나도 그 사이 새로 고른 칸을 지우지 않음", () => {
  const picked = choose(start, { zone: "in-5" });
  // 저장 시작(sel 기억) → 저장 중 다른 칸 선택 → 저장 완료
  const during = choose(picked, { zone: "in-1" });
  const saved = afterSave(during, 0, { id: "a" }, picked.sel);
  assert.deepEqual([saved.zone, saved.count, saved.last?.id], ["in-1", 1, "a"]);
});

test("F3 역할 전환 뒤 노린 칸 유지: 타자 저장 중 투수로 바꿔 고른 노린 칸을 이전 저장 완료가 지우지 않음", () => {
  const picked = choose(start, { zone: "in-5" });
  const pitcher = choose(withRole(picked, "pitcher"), { intended: "in-3" });
  const saved = afterSave(pitcher, 0, { id: "late" }, picked.sel);
  assert.equal(saved, pitcher);
  assert.equal(saved.intended, "in-3");
});

test("F3 투수 저장 중 '다시 고르기' 뒤 새 노린 칸: 저장 완료가 새 노린 칸을 지우지 않음", () => {
  const aimed = choose({ ...start, role: "pitcher" }, { intended: "in-1" });
  const again = choose(choose(aimed, { intended: null }), { intended: "in-1" });
  const saved = afterSave(again, 0, { id: "p" }, aimed.sel);
  assert.deepEqual([saved.intended, saved.count], ["in-1", 1]);
});
