// lib/sync.ts 시험. 기기 기록 · 클라우드 동기화 경합(D1 · D2 · D3 · D7)을 가짜 저장소로 재현
// 실행: node --test --experimental-strip-types --no-warnings scripts/sync.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import type { SessionRecord } from "../lib/session.ts";
import { goneElsewhere, mergePulled, pushInBatches, savedCopy, serialQueue, singleFlight } from "../lib/sync.ts";

function rec(id: string, patch: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id,
    createdAt: "2026-12-20T00:00:00.000Z",
    recordedOn: "2026-12-20",
    label: null,
    source: "manual",
    captureId: null,
    repIndex: null,
    motion: "swing",
    side: "R",
    swingKind: "ball",
    realHz: null,
    fileFps: null,
    frameCount: null,
    detectRate: null,
    poseModel: null,
    algoVersion: null,
    metrics: null,
    pitchSpeedKmh: null,
    exitVeloKmh: null,
    batSpeedKmh: null,
    outcomeSource: null,
    note: null,
    cloud: "local",
    ...patch,
  };
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test("D1 저장 완료 표시: 클라우드 응답 전에 지운 기록은 되살리지 않음", () => {
  const sent = rec("a", { rev: "2026-12-20T00:00:01.000Z" });
  assert.equal(savedCopy(undefined, sent.rev), null);
});

test("D1 저장 완료 표시: 저장 요청 뒤 기기에서 고친 기록(rev 다름)은 local 유지", () => {
  const sent = rec("a", { rev: "2026-12-20T00:00:01.000Z", note: "old" });
  const now = rec("a", { rev: "2026-12-20T00:00:02.000Z", note: "new" });
  assert.equal(savedCopy(now, sent.rev), null);
});

test("D1 저장 완료 표시: rev가 같으면 현재 기기 기록을 saved로", () => {
  const sent = rec("a", { rev: "r1" });
  const out = savedCopy(rec("a", { rev: "r1" }), sent.rev);
  assert.equal(out?.cloud, "saved");
  assert.equal(out?.rev, "r1");
});

test("D1 되돌리기: 진행 중 클라우드 저장이 끝난 뒤 클라우드 삭제 실행", async () => {
  const cloud = new Set<string>();
  const run = serialQueue();
  // 저장 요청이 서버에 늦게 닿는 상황
  const save = run(async () => {
    await tick(20);
    cloud.add("a");
  });
  const del = run(async () => {
    cloud.delete("a");
  });
  await Promise.all([save, del]);
  assert.equal(cloud.has("a"), false, "삭제 뒤 늦은 저장이 클라우드 행을 남김");
});

test("D1 순서 큐: 앞 작업이 실패해도 다음 작업 실행", async () => {
  const run = serialQueue();
  const first = run(async () => {
    throw new Error("x");
  });
  await assert.rejects(first);
  assert.equal(await run(async () => 7), 7);
});

test("D2a 받아 오기 병합: 기기의 미업로드 수정본(cloud local)을 클라우드 구버전으로 덮지 않음", () => {
  const local = new Map([["a", rec("a", { cloud: "local", note: "기기에서 고침" })]]);
  const pulled = [rec("a", { cloud: "saved", note: "클라우드 구버전" })];
  const out = mergePulled(local, pulled, new Set());
  assert.equal(out.find((r) => r.id === "a"), undefined);
});

test("D2a 받아 오기 병합: 올라간 기록과 기기에 없는 기록은 클라우드 값으로 채움", () => {
  const local = new Map([["a", rec("a", { cloud: "saved", note: "x" })]]);
  const pulled = [rec("a", { cloud: "saved", note: "y" }), rec("b", { cloud: "saved" })];
  const out = mergePulled(local, pulled, new Set());
  assert.deepEqual(out.map((r) => [r.id, r.note, r.cloud]), [["a", "y", "saved"], ["b", null, "saved"]]);
});

test("D2c 받아 오기 병합: 지운 기록(tombstone)은 되살리지 않음", () => {
  const out = mergePulled(new Map(), [rec("gone", { cloud: "saved" }), rec("b", { cloud: "saved" })], new Set(["gone"]));
  assert.deepEqual(out.map((r) => r.id), ["b"]);
});

test("D2b 묶음 업로드: 뒤 묶음이 실패해도 앞 묶음은 saved 표시", async () => {
  const items = Array.from({ length: 5 }, (_, i) => i);
  const saved: number[] = [];
  let call = 0;
  const res = await pushInBatches(
    items,
    2,
    async (part) => (++call === 2 ? { error: "fail", sent: 0 } : { error: null, sent: part.length }),
    async (part) => {
      saved.push(...part);
    },
  );
  assert.deepEqual(res, { pushed: 2, error: "fail" });
  assert.deepEqual(saved, [0, 1]);
});

test("A2 묶음 업로드: 행 거부로 실패한 묶음만 한 행씩 다시 올리고 다음 묶음 계속, 사유는 첫 거부. 거부 아닌 실패는 멈춤", async () => {
  const items = Array.from({ length: 6 }, (_, i) => i);
  const saved: number[] = [];
  const calls: number[][] = [];
  // 1 · 4는 DB가 값 때문에 거부하는 행
  const push = async (part: number[]) => {
    calls.push(part);
    const bad = part.find((x) => x === 1 || x === 4);
    if (bad !== undefined) return { error: `bad-${bad}`, sent: 0, rejected: "value" as const };
    return { error: null, sent: part.length };
  };
  const res = await pushInBatches(items, 3, push, async (part) => void saved.push(...part));
  assert.deepEqual(res, { pushed: 4, error: null, rejected: "bad-1" });
  assert.deepEqual(saved, [0, 2, 3, 5]);
  assert.deepEqual(calls, [[0, 1, 2], [0], [1], [2], [3, 4, 5], [3], [4], [5]]);

  const stop = await pushInBatches(items, 3, async (part) => (part.includes(1) ? { error: "net", sent: 0 } : { error: null, sent: part.length }), async () => {});
  assert.deepEqual(stop, { pushed: 0, error: "net" });
});

test("R1 묶음 업로드: 한 행씩 재시도 중 권한 거부(session)가 나오면 그 묶음 · 남은 묶음 모두 멈춤(호출 ≤ 묶음 수 + 1)", async () => {
  const items = Array.from({ length: 9 }, (_, i) => i);
  const calls: number[][] = [];
  const res = await pushInBatches(
    items,
    3,
    async (part) => {
      calls.push(part);
      return { error: "auth", sent: 0, rejected: "session" as const };
    },
    async () => {},
  );
  assert.deepEqual(res, { pushed: 0, error: "auth" });
  assert.ok(calls.length <= 3 + 1, `호출 ${calls.length}번`);
  assert.deepEqual(calls, [[0, 1, 2], [0]]);
});

test("G4 묶음 업로드: pushed는 실제로 올린 개수(업로드 직전 지워 건너뛴 기록 제외)", async () => {
  const items = Array.from({ length: 5 }, (_, i) => i);
  // 묶음마다 1개씩 지워져 건너뜀(마지막 묶음 1개는 통째로 건너뜀)
  const res = await pushInBatches(items, 2, async (part) => ({ error: null, sent: part.length - 1 }), async () => {});
  assert.deepEqual(res, { pushed: 2, error: null });
});

test("D3 single-flight: 세션 없는 상태에서 동시 호출해도 익명 로그인 1회", async () => {
  let session: string | null = null;
  let signIns = 0;
  const auth = {
    getSession: async () => session,
    signIn: async () => {
      signIns += 1;
      await tick(10);
      session = `user-${signIns}`;
    },
  };
  const ensure = singleFlight(async () => {
    if (await auth.getSession()) return session;
    await auth.signIn();
    return session;
  });
  const [a, b] = await Promise.all([ensure(), ensure()]);
  assert.equal(signIns, 1);
  assert.equal(a, b);
  // 끝난 뒤 호출은 새로 실행(세션 재확인)
  await ensure();
  assert.equal(signIns, 1);
});

test("D7 single-flight 잠금: 저장 중 연타해도 한 번만 저장", async () => {
  const saved: string[] = [];
  const save = singleFlight(async (zone: string) => {
    await tick(10);
    saved.push(zone);
  });
  await Promise.all([save("in-1"), save("in-1"), save("in-2")]);
  assert.deepEqual(saved, ["in-1"]);
  await save("in-3");
  assert.deepEqual(saved, ["in-1", "in-3"]);
});

test("A2 저장 완료 표시: 올린 계정 id(owner)를 함께 남김", () => {
  assert.equal(savedCopy(rec("a", { rev: "r1" }), "r1", "u1")?.owner, "u1");
});

test("A2 삭제 전파 대상: 이 계정 소유 saved인데 받아 온 목록에 없는 id만(local · 다른 계정 · 소유 모름 제외)", () => {
  const current = new Map(
    [
      rec("gone", { cloud: "saved", owner: "u1" }),
      rec("kept", { cloud: "saved", owner: "u1" }),
      rec("edit", { cloud: "local", owner: "u1" }),
      rec("other", { cloud: "saved", owner: "u9" }),
      rec("legacy", { cloud: "saved" }),
    ].map((r) => [r.id, r]),
  );
  assert.deepEqual(goneElsewhere(current, [rec("kept", { cloud: "saved" })], "u1"), ["gone"]);
  assert.deepEqual(goneElsewhere(current, [], "u9"), ["other"]);
});
