// lib/quicklog.ts 시험. 빠른 기록에서 역할 전환 = 새 묶음(E3)
// 실행: pnpm test:web

import { test } from "node:test";
import assert from "node:assert/strict";
import { afterSave, afterUndo, withRole, type Run } from "../lib/quicklog.ts";

type R = { id: string };
const start: Run<R> = { role: "batter", n: 0, count: 0, last: null };

test("E3 역할 전환: 개수 · 되돌리기 대상 초기화, 묶음 번호 증가", () => {
  let run = afterSave(afterSave(afterSave(start, 0, { id: "a" }), 0, { id: "b" }), 0, { id: "c" });
  assert.deepEqual([run.count, run.last?.id], [3, "c"]);
  run = withRole(run, "pitcher");
  assert.deepEqual(run, { role: "pitcher", n: 1, count: 0, last: null });
  // 같은 역할은 그대로(같은 객체)
  assert.equal(withRole(run, "pitcher"), run);
});

test("E3 역할 전환: 타자 → 투수 → 타자도 새 묶음", () => {
  const run = withRole(withRole(afterSave(start, 0, { id: "a" }), "pitcher"), "batter");
  assert.deepEqual(run, { role: "batter", n: 2, count: 0, last: null });
});

test("E3 전환 중 끝난 저장: 이전 묶음 저장 결과는 새 묶음 개수 · 되돌리기에 안 섞임", () => {
  const switched = withRole(afterSave(start, 0, { id: "a" }), "pitcher");
  assert.equal(afterSave(switched, 0, { id: "late" }), switched);
});

test("E3 전환 중 끝난 되돌리기: 새 묶음 개수를 줄이지 않음", () => {
  const switched = afterSave(withRole(afterSave(start, 0, { id: "a" }), "pitcher"), 1, { id: "p1" });
  assert.equal(afterUndo(switched, 0, "a"), switched);
  assert.deepEqual(afterUndo(switched, 1, "p1"), { role: "pitcher", n: 1, count: 0, last: null });
});
