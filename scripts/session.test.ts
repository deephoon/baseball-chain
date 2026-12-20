// lib/session.ts 본체 시험. in-memory IndexedDB(fake-indexeddb) + 가짜 Supabase(지연 · 실패 조절)로 실제 저장 코드를 실행
// 실행: pnpm test:web (확장자 없는 "./sync" import는 scripts/ts-resolve.mjs가 풀어 줌)
// 시험마다 새 IndexedDB · 새 모듈 사본(모듈 재로드 = 새로 고침)으로 서로 섞이지 않음

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import type { SessionRecord } from "../lib/session.ts";

type Session = typeof import("../lib/session.ts");
type Row = { id: string; created_at: string; note: string | null; [k: string]: unknown };
type Err = { message: string; code?: string } | null;

const g = globalThis as Record<string, unknown>;
// Node의 BroadcastChannel은 프로세스를 붙잡음. 탭 간 알림은 이 시험 범위 밖
g.BroadcastChannel = undefined;

// ---------- 준비 ----------

// 새 기기 상태: 빈 IndexedDB + 가짜 localStorage(예전 기록 · removeItem 실패 조절)
function device(opts: { legacy?: unknown; removeThrows?: boolean } = {}) {
  g.indexedDB = new IDBFactory();
  const ls = new Map<string, string>();
  if (opts.legacy !== undefined) ls.set("bc.videoSessions.v1", JSON.stringify(opts.legacy));
  g.window = {
    localStorage: {
      getItem: (k: string) => ls.get(k) ?? null,
      setItem: (k: string, v: string) => void ls.set(k, v),
      removeItem: (k: string) => {
        if (opts.removeThrows) throw new Error("SecurityError: removeItem 막힘");
        ls.delete(k);
      },
    },
  };
  return ls;
}

// 가짜 Supabase. hooks로 요청마다 지연(await) · 실패(오류 반환 · throw = 네트워크 끊김)를 넣음
function fakeCloud() {
  const rows = new Map<string, Row>();
  let session: object | null = { user: { id: "u1" } };
  const calls = { upsert: 0, del: 0, select: 0 };
  // n = 그 요청이 몇 번째인지(1부터)
  const hooks: {
    upsert: (rows: Row[], n: number) => Promise<Err>;
    del: (ids: string[], n: number) => Promise<Err>;
    select: (n: number) => Promise<Err>;
  } = { upsert: async () => null, del: async () => null, select: async () => null };
  const sb = {
    auth: {
      getSession: async () => ({ data: { session } }),
      signInAnonymously: async () => {
        session = { user: { id: "u1" } };
        return { error: null };
      },
    },
    from: () => ({
      upsert: async (r: Row | Row[]) => {
        const list = (Array.isArray(r) ? r : [r]).map((x) => structuredClone(x));
        const e = await hooks.upsert(list, ++calls.upsert);
        if (!e) for (const x of list) rows.set(x.id, x);
        return { error: e };
      },
      delete: () => ({
        in: async (_col: string, ids: string[]) => {
          const e = await hooks.del(ids, ++calls.del);
          if (!e) for (const id of ids) rows.delete(id);
          return { error: e };
        },
      }),
      select: () => {
        const q = {
          order: () => q,
          range: async (a: number, b: number) => {
            // 서버가 읽은 시점의 행. 응답은 hooks.select가 끝난 뒤 도착
            const snap = [...rows.values()].sort((x, y) => (x.created_at < y.created_at ? 1 : -1)).slice(a, b + 1);
            const e = await hooks.select(++calls.select);
            return e ? { data: null, error: e } : { data: snap.map((x) => structuredClone(x)), error: null };
          },
        };
        return q;
      },
    }),
  };
  return { rows, hooks, calls, sb };
}
type FakeCloud = ReturnType<typeof fakeCloud>;

let loads = 0;
// 모듈 새 사본 = 페이지 새로 고침. 같은 IndexedDB를 다시 열어 읽음
async function open(cloud: FakeCloud | null): Promise<Session> {
  const m = (await import(`../lib/session.ts?load=${++loads}`)) as Session;
  m.setCloudClientForTest((cloud?.sb ?? null) as never);
  await new Promise<void>((resolve) => {
    const done = () => m.recordsLoaded() || m.recordsError() !== null;
    const off = m.subscribeRecords(() => {
      if (done()) {
        off();
        resolve();
      }
    });
    if (done()) {
      off();
      resolve();
    }
  });
  return m;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

async function until(f: () => boolean, label: string) {
  for (let i = 0; i < 3000; i++) {
    if (f()) return;
    await new Promise((r) => setTimeout(r, 1));
  }
  throw new Error(`기다리다 시간 초과: ${label}`);
}

// 모듈을 거치지 않고 IndexedDB를 직접 읽음(tombstone 확인용)
async function raw<T>(store: string): Promise<T[]> {
  const idb = g.indexedDB as IDBFactory;
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const r = idb.open("bc");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  try {
    return await new Promise<T[]>((res, rej) => {
      const q = db.transaction(store).objectStore(store).getAll();
      q.onsuccess = () => res(q.result as T[]);
      q.onerror = () => rej(q.error);
    });
  } finally {
    db.close();
  }
}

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

// 새로 고침 뒤 기기 · 클라우드 · tombstone 상태 한 줄
async function state(cloud: FakeCloud) {
  const m = await open(cloud);
  const tombs = await raw<{ id: string }>("tombstones");
  return { m, local: m.recordsSnapshot(), cloud: [...cloud.rows.values()], tombs: tombs.map((t) => t.id) };
}

const ID = "11111111-1111-4111-8111-111111111111";

// ---------- 1단계 판정 기준 ----------

test("1단계: upsertLocal 600건 → 저장소 다시 열기 뒤 600건 유지", { timeout: 120_000 }, async () => {
  device();
  const m = await open(null);
  for (let i = 0; i < 600; i++) await m.upsertLocal(rec(`r-${i}`, { createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() }));
  const again = await open(null);
  assert.equal(again.recordsError(), null);
  assert.equal(again.recordsSnapshot().length, 600);
});

// ---------- E1 지운 기록 부활 ----------

test("E1 재현: 지우기 #1 응답 지연 중 재저장 · 재삭제, #2 클라우드 삭제 실패 → 동기화가 지운 기록을 되살리지 않음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  const v1 = await m.upsertLocal(rec(ID, { note: "v1" }));
  assert.deepEqual(await m.saveCloud(v1), { ok: true });

  const gate1 = deferred();
  c.hooks.del = async (_ids, n) => {
    if (n === 1) await gate1.promise;
    if (n === 2) throw new Error("network");
    return null;
  };
  await m.removeRecord(ID);
  await until(() => c.calls.del === 1, "지우기 #1 클라우드 요청");
  const v2 = await m.upsertLocal(rec(ID, { note: "v2" }));
  const save2 = m.saveCloud(v2);
  await m.removeRecord(ID);
  gate1.resolve();
  assert.deepEqual(await save2, { ok: true });
  await until(() => c.calls.del === 2, "지우기 #2 클라우드 요청");

  const before = await state(c);
  console.log("E1 after final delete: local", before.local.length, "cloud", before.cloud.length, "tombstones", before.tombs);
  const s = await before.m.syncCloud();
  const after = await state(c);
  console.log("E1 after syncCloud:", s, "local", after.local.map((r) => [r.id, r.note]));
  assert.deepEqual(before.tombs, [ID], "지우기 #1 완료가 지우기 #2의 tombstone을 지움");
  assert.deepEqual(after.local, [], "지운 v2가 기기로 되살아남");
  assert.deepEqual(after.cloud, []);
  assert.deepEqual(after.tombs, []);
});

test("E1 가드(같은 id 재저장): 지우기 응답 지연 중 다시 저장한 기록은 삭제 완료로 사라지지 않음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  assert.deepEqual(await m.saveCloud(await m.upsertLocal(rec(ID, { note: "v1" }))), { ok: true });
  const gate = deferred();
  c.hooks.del = async () => {
    await gate.promise;
    return null;
  };
  await m.removeRecord(ID);
  await until(() => c.calls.del === 1, "클라우드 삭제 요청");
  const save2 = m.saveCloud(await m.upsertLocal(rec(ID, { note: "v2" })));
  gate.resolve();
  assert.deepEqual(await save2, { ok: true });
  assert.deepEqual(await m.syncCloud(), { ok: true, pushed: 0, pulled: 1 });
  const after = await state(c);
  assert.deepEqual(after.local.map((r) => [r.id, r.note, r.cloud]), [[ID, "v2", "saved"]]);
  assert.deepEqual(after.cloud.map((r) => r.note), ["v2"]);
  assert.deepEqual(after.tombs, []);
});

test("E1 가드(재삭제만): 지우기 #1 완료가 지우기 #2 tombstone을 지우지 않음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  assert.deepEqual(await m.saveCloud(await m.upsertLocal(rec(ID))), { ok: true });
  const gate = deferred();
  c.hooks.del = async (_ids, n) => {
    if (n === 1) await gate.promise;
    if (n === 2) throw new Error("network");
    return null;
  };
  await m.removeRecord(ID);
  await until(() => c.calls.del === 1, "지우기 #1 요청");
  // 같은 id로 다시 지움(다른 탭 · 화면에서 같은 기록 삭제). 새 tombstone
  await m.upsertLocal(rec(ID, { note: "v2" }));
  await m.removeRecord(ID);
  gate.resolve();
  await until(() => c.calls.del === 2, "지우기 #2 요청");
  const mid = await state(c);
  assert.deepEqual(mid.tombs, [ID]);
});

test("E1 가드(순서 뒤바뀜, 동기화 경로): 동기화의 클라우드 삭제가 늦게 끝나도 그 뒤 생긴 tombstone은 남음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  assert.deepEqual(await m.saveCloud(await m.upsertLocal(rec(ID, { note: "v1" }))), { ok: true });
  const gate = deferred();
  c.hooks.del = async (_ids, n) => {
    if (n === 1 || n === 3) throw new Error("network");
    if (n === 2) await gate.promise;
    return null;
  };
  // 지우기 #1: 클라우드 삭제 실패 → tombstone 남음
  await m.removeRecord(ID);
  await until(() => c.calls.del === 1, "지우기 #1 요청");
  // 동기화가 tombstone을 읽고 클라우드 삭제 중(응답 지연)
  const sync1 = m.syncCloud();
  await until(() => c.calls.del === 2, "동기화 삭제 요청");
  // 그 사이 같은 id 재저장 · 재삭제
  const save2 = m.saveCloud(await m.upsertLocal(rec(ID, { note: "v2" })));
  await m.removeRecord(ID);
  gate.resolve();
  assert.equal((await sync1).ok, true);
  assert.deepEqual(await save2, { ok: true });
  // 재삭제의 클라우드 요청은 실패(n = 3)
  await until(() => c.calls.del >= 3, "재삭제 요청");
  const mid = await state(c);
  assert.deepEqual(mid.tombs, [ID], "동기화 삭제 완료가 재삭제 tombstone을 지움");
  await mid.m.syncCloud();
  const after = await state(c);
  assert.deepEqual(after.local, []);
  assert.deepEqual(after.cloud, []);
});

// ---------- E2 예전 기록 이전 ----------

const legacy = (id: string, note: string) => ({ ...rec(id, { note, source: undefined as never }), cloud: "local" });

test("E2 재현: localStorage removeItem이 던져도 기록을 읽고, 고친 기록을 예전 값으로 덮지 않음", async () => {
  device({ legacy: [legacy("old-1", "v1")], removeThrows: true });
  const m = await open(null);
  console.log("E2 load:", "error =", m.recordsError(), "snapshot len =", m.recordsSnapshot().length);
  assert.equal(m.recordsError(), null);
  assert.deepEqual(m.recordsSnapshot().map((r) => [r.id, r.note, r.source]), [["old-1", "v1", "video"]]);
  await m.upsertLocal({ ...m.recordsSnapshot()[0], note: "v2" });
  await m.upsertLocal(rec("new-2"));
  const again = await open(null);
  const old = again.recordsSnapshot().find((r) => r.id === "old-1");
  console.log("E2 after saving new-2: old-1 note =", old?.note);
  assert.equal(old?.note, "v2");
});

test("E2 재현: 예전 배열에 id 없는 손상 항목이 있어도 나머지를 옮기고 저장소를 엶", async () => {
  device({ legacy: [{ note: "id 없음" }, null, "문자열", { id: 7 }, legacy("old-1", "v1")] });
  const m = await open(null);
  console.log("E2 corrupt:", "error =", m.recordsError(), "snapshot len =", m.recordsSnapshot().length);
  assert.equal(m.recordsError(), null);
  assert.deepEqual(m.recordsSnapshot().map((r) => r.id), ["old-1"]);
});

test("E2 가드: 이전은 한 번만. localStorage가 안 지워져도 지운 기록이 새로 고침 뒤 돌아오지 않음", async () => {
  device({ legacy: [legacy("old-1", "v1")], removeThrows: true });
  const m = await open(null);
  await m.removeRecord("old-1");
  const again = await open(null);
  assert.deepEqual(again.recordsSnapshot(), []);
});

test("E2 가드: 이미 IndexedDB에 있는 id는 예전 기록으로 덮지 않음", async () => {
  const ls = device();
  const m = await open(null);
  await m.upsertLocal(rec("old-1", { note: "기기 최신" }));
  ls.set("bc.videoSessions.v1", JSON.stringify([legacy("old-1", "예전"), legacy("old-2", "예전")]));
  const again = await open(null);
  assert.deepEqual(
    again.recordsSnapshot().map((r) => [r.id, r.note]).sort(),
    [["old-1", "기기 최신"], ["old-2", "예전"]],
  );
  assert.equal(ls.has("bc.videoSessions.v1"), false);
});

// ---------- 1차수 D1 · D2를 실제 코드로 ----------

test("D1: 클라우드 저장 응답 전 되돌리기 → 클라우드 · 기기 모두 없음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  const gate = deferred();
  c.hooks.upsert = async () => {
    await gate.promise;
    return null;
  };
  const save = m.saveCloud(await m.upsertLocal(rec(ID)));
  await until(() => c.calls.upsert === 1, "저장 요청");
  await m.removeRecord(ID);
  gate.resolve();
  assert.deepEqual(await save, { ok: true });
  assert.equal((await m.syncCloud()).ok, true);
  const after = await state(c);
  assert.deepEqual([after.local, after.cloud, after.tombs], [[], [], []]);
});

test("D1: 저장 응답 전에 고친 기록은 local로 남고 다음 동기화가 새 값을 올림", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  const gate = deferred();
  c.hooks.upsert = async (_r, n) => {
    if (n === 1) await gate.promise;
    return null;
  };
  const save = m.saveCloud(await m.upsertLocal(rec(ID, { note: "v1" })));
  await until(() => c.calls.upsert === 1, "저장 요청");
  await m.upsertLocal(rec(ID, { note: "v2" }));
  gate.resolve();
  await save;
  assert.deepEqual(m.recordsSnapshot().map((r) => [r.note, r.cloud]), [["v2", "local"]]);
  await m.syncCloud();
  const after = await state(c);
  assert.deepEqual(after.local.map((r) => [r.note, r.cloud]), [["v2", "saved"]]);
  assert.deepEqual(after.cloud.map((r) => r.note), ["v2"]);
});

test("D1 가드: 같은 밀리초에 두 번 저장해도 앞 저장의 완료 표시가 뒤 수정본을 saved로 바꾸지 않음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  const gate = deferred();
  c.hooks.upsert = async (_r, n) => {
    if (n === 1) await gate.promise;
    return null;
  };
  // 시각 고정: 두 저장의 rev 시각이 같음
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-20T09:00:00.000Z") });
  try {
    const save = m.saveCloud(await m.upsertLocal(rec(ID, { note: "v1" })));
    await until(() => c.calls.upsert === 1, "저장 요청");
    await m.upsertLocal(rec(ID, { note: "v2" }));
    gate.resolve();
    await save;
  } finally {
    mock.timers.reset();
  }
  assert.deepEqual(m.recordsSnapshot().map((r) => [r.note, r.cloud]), [["v2", "local"]]);
  await m.syncCloud();
  const after = await state(c);
  assert.deepEqual(after.local.map((r) => r.note), ["v2"]);
  assert.deepEqual(after.cloud.map((r) => r.note), ["v2"]);
});

test("D2: 받아 오는 동안 기기에서 고친 기록(미업로드)을 클라우드 구버전으로 덮지 않음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  assert.deepEqual(await m.saveCloud(await m.upsertLocal(rec(ID, { note: "v1" }))), { ok: true });
  const gate = deferred();
  c.hooks.select = async () => {
    await gate.promise;
    return null;
  };
  const sync = m.syncCloud();
  await until(() => c.calls.select === 1, "받아 오기 요청");
  await m.upsertLocal(rec(ID, { note: "기기에서 고침" }));
  gate.resolve();
  assert.equal((await sync).ok, true);
  const after = await state(c);
  assert.deepEqual(after.local.map((r) => [r.note, r.cloud]), [["기기에서 고침", "local"]]);
});

test("D2: 묶음 업로드 일부 실패 → 앞 묶음만 saved, 나머지는 local로 남아 다음에 올림", { timeout: 60_000 }, async () => {
  device();
  const c = fakeCloud();
  const m = await open(null);
  for (let i = 0; i < 250; i++) await m.upsertLocal(rec(`b-${String(i).padStart(3, "0")}`));
  m.setCloudClientForTest(c.sb as never);
  c.hooks.upsert = async (_r, n) => (n === 2 ? { message: "fail" } : null);
  const s = await m.syncCloud();
  assert.equal(s.ok, false);
  const mid = await state(c);
  const count = (k: "saved" | "local") => mid.local.filter((r) => r.cloud === k).length;
  assert.deepEqual([count("saved"), count("local"), mid.cloud.length], [200, 50, 200]);
  assert.deepEqual(await mid.m.syncCloud(), { ok: true, pushed: 50, pulled: 250 });
});

test("D2: 받아 오는 중 지운 기록은 병합에서 되살리지 않고, 클라우드에서도 지움", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  assert.deepEqual(await m.saveCloud(await m.upsertLocal(rec(ID))), { ok: true });
  const gate = deferred();
  c.hooks.select = async () => {
    await gate.promise;
    return null;
  };
  const sync = m.syncCloud();
  await until(() => c.calls.select === 1, "받아 오기 요청");
  await m.removeRecord(ID);
  gate.resolve();
  assert.equal((await sync).ok, true);
  await until(() => c.calls.del === 1, "클라우드 삭제");
  await m.syncCloud();
  const after = await state(c);
  assert.deepEqual([after.local, after.cloud, after.tombs], [[], [], []]);
});
