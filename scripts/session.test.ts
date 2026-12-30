// lib/session.ts 본체 시험. in-memory IndexedDB(fake-indexeddb) + 가짜 Supabase(지연 · 실패 조절)로 실제 저장 코드를 실행
// 실행: pnpm test:web (확장자 없는 "./sync" import는 scripts/ts-resolve.mjs가 풀어 줌)
// 시험마다 새 IndexedDB · 새 모듈 사본(모듈 재로드 = 새로 고침)으로 서로 섞이지 않음

import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import type { SessionRecord } from "../lib/session.ts";

type Session = typeof import("../lib/session.ts");
type Row = { id: string; created_at: string; note: string | null; [k: string]: unknown };
type Err = { message: string; code?: string } | null;

const g = globalThis as Record<string, unknown>;
// Node의 BroadcastChannel은 프로세스를 붙잡음. 탭 간 알림은 이 시험 범위 밖
g.BroadcastChannel = undefined;

// ---------- 준비 ----------

// 탭 사이 잠금 가짜(Web Locks navigator.locks 최소판). 같은 프로세스의 모듈 사본(탭)끼리 공유, 이름별 FIFO 한 줄
// NO_LOCKS=1이면 navigator.locks 없음(미지원 브라우저 · 잠금 빼기 변이 확인용)
// deny = true면 request가 콜백 전에 SecurityError로 거부(샌드박스 iframe · opaque origin 흉내). count = request 호출 수
const lockRequests = { count: 0 };
function installLocks(deny = false) {
  const tails = new Map<string, Promise<unknown>>();
  lockRequests.count = 0;
  const locks = {
    request: <T,>(name: string, _opts: unknown, fn: (lock: unknown) => Promise<T>): Promise<T> => {
      lockRequests.count++;
      if (deny) return Promise.reject(new DOMException("opaque origin", "SecurityError"));
      const run = (tails.get(name) ?? Promise.resolve()).then(() => fn({ name, mode: "exclusive" }));
      tails.set(name, run.catch(() => {}));
      return run;
    },
  };
  const nav = process.env.NO_LOCKS === "1" ? {} : { locks };
  Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true, writable: true });
}

// 새 기기 상태: 빈 IndexedDB + 가짜 localStorage(예전 기록 · removeItem 실패 조절) + 새 탭 사이 잠금
function device(opts: { legacy?: unknown; removeThrows?: boolean; denyLocks?: boolean } = {}) {
  g.indexedDB = new IDBFactory();
  installLocks(opts.denyLocks);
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

// PostgREST 저장 흉내: JSON 왕복(NaN · undefined → null)
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// 가짜 Supabase. hooks로 요청마다 지연(await) · 실패(오류 반환 · throw = 네트워크 끊김)를 넣음
function fakeCloud() {
  const rows = new Map<string, Row>();
  let session: object | null = { user: { id: "u1" } };
  // aborted = 요청 취소 신호(abortSignal)가 끊긴 횟수
  const calls = { upsert: 0, del: 0, select: 0, getSession: 0, signIn: 0, aborted: 0 };
  // PostgREST 요청 흉내. abortSignal(신호)을 붙일 수 있고, 신호가 끊기면 aborted를 셈. 응답은 hooks가 정함
  const req = <T,>(p: Promise<T>) =>
    Object.assign(p, {
      abortSignal(s: AbortSignal) {
        s.addEventListener("abort", () => calls.aborted++, { once: true });
        return p;
      },
    });
  // n = 그 요청이 몇 번째인지(1부터). getSession · signIn은 인증 지연 · 실패 주입용
  const hooks: {
    upsert: (rows: Row[], n: number) => Promise<Err>;
    del: (ids: string[], n: number) => Promise<Err>;
    select: (n: number) => Promise<Err>;
    getSession: (n: number) => Promise<void>;
    signIn: (n: number) => Promise<Err>;
  } = { upsert: async () => null, del: async () => null, select: async () => null, getSession: async () => {}, signIn: async () => null };
  const sb = {
    auth: {
      // 세션 값은 응답 시점 기준(지연 뒤 읽음)
      getSession: async () => {
        await hooks.getSession(++calls.getSession);
        return { data: { session } };
      },
      signInAnonymously: async () => {
        const e = await hooks.signIn(++calls.signIn);
        if (!e) session = { user: { id: "u1" } };
        return { error: e };
      },
    },
    from: () => ({
      upsert: (r: Row | Row[]) =>
        req(
          (async () => {
            const list = (Array.isArray(r) ? r : [r]).map((x) => json(x));
            const e = await hooks.upsert(list, ++calls.upsert);
            if (!e) for (const x of list) rows.set(x.id, x);
            return { error: e };
          })(),
        ),
      delete: () => ({
        in: (_col: string, ids: string[]) =>
          req(
            (async () => {
              const e = await hooks.del(ids, ++calls.del);
              if (!e) for (const id of ids) rows.delete(id);
              return { error: e };
            })(),
          ),
      }),
      select: () => {
        const q = {
          order: () => q,
          range: (a: number, b: number) =>
            req(
              (async () => {
                // 서버가 읽은 시점의 행. 응답은 hooks.select가 끝난 뒤 도착
                const snap = [...rows.values()].sort((x, y) => (x.created_at < y.created_at ? 1 : -1)).slice(a, b + 1);
                const e = await hooks.select(++calls.select);
                return e ? { data: null, error: e } : { data: snap.map((x) => json(x)), error: null };
              })(),
            ),
        };
        return q;
      },
    }),
  };
  const signOut = () => {
    session = null;
  };
  return { rows, hooks, calls, sb, signOut, hasSession: () => session !== null };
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
  // 차례가 오기 전에 지운 기록이라 올리지 않음(G3: 저장 완료와 구분)
  assert.deepEqual(await save2, { ok: true, skipped: "deleted" });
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
  // 차례가 오기 전에 지운 기록이라 올리지 않음(G3: 저장 완료와 구분)
  assert.deepEqual(await save2, { ok: true, skipped: "deleted" });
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
  // H2: 업로드 응답 대기 중 지운 기록은 저장 완료가 아님(올라간 행은 뒤에 큐에 들어간 삭제가 지움)
  assert.deepEqual(await save, { ok: true, skipped: "deleted" });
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

// ---------- 3차수 F1 · F2: 인증 대기 중 지운 기록 부활 ----------

test("F1 재현: 동기화가 인증(getSession)을 기다리는 동안 지운 미업로드 기록을 올려 되살리지 않음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  await m.upsertLocal(rec(ID, { note: "deleted-during-sync" }));
  const gate = deferred();
  c.hooks.getSession = async (n) => {
    if (n === 1) await gate.promise;
  };
  const sync = m.syncCloud();
  await until(() => c.calls.getSession === 1, "동기화 인증 대기");
  await m.removeRecord(ID);
  gate.resolve();
  const syncResult = await sync;
  // removeRecord의 클라우드 삭제(큐 뒤)가 끝날 때까지 한 번 더 동기화
  assert.equal((await m.syncCloud()).ok, true);
  const after = await state(c);
  console.log("F1 result:", { syncResult, local: after.local.map((r) => [r.id, r.note, r.cloud]), cloud: after.cloud.map((r) => [r.id, r.note]), tombs: after.tombs, delCalls: c.calls.del });
  assert.deepEqual([after.local, after.cloud, after.tombs], [[], [], []]);
});

test("F2 재현: 화면 진입 동기화가 인증을 기다리는 동안 저장 → 되돌리기 한 기록을 saveCloud가 올리지 않음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  const gate = deferred();
  c.hooks.getSession = async (n) => {
    if (n === 1) await gate.promise;
  };
  const sync1 = m.syncCloud();
  await until(() => c.calls.getSession === 1, "화면 진입 동기화 인증 대기");
  const stored = await m.upsertLocal(rec(ID, { note: "quicklog-undone" }));
  const save = m.saveCloud(stored);
  await m.removeRecord(ID);
  gate.resolve();
  await sync1;
  await save;
  const sync2 = await m.syncCloud();
  const after = await state(c);
  console.log("F2 result:", { sync2, local: after.local.map((r) => [r.id, r.note, r.cloud]), cloud: after.cloud.map((r) => [r.id, r.note]), tombs: after.tombs });
  assert.deepEqual([after.local, after.cloud, after.tombs], [[], [], []]);
});

// ---------- 4차수 G1: 두 탭 동시 실행 ----------
// 두 탭 = 같은 IndexedDB · 같은 가짜 클라우드(세션 공유) 위의 모듈 사본 2개. 탭 사이 잠금은 installLocks 가짜

test("G1 재현(두 탭): 탭1 저장 응답 지연 중 탭2에서 지우기 → 클라우드 · 기기에 되살아나지 않음", async () => {
  device();
  const c = fakeCloud();
  const tab1 = await open(c);
  const tab2 = await open(c);
  const gate = deferred();
  c.hooks.upsert = async (_r, n) => {
    if (n === 1) await gate.promise;
    return null;
  };
  const save = tab1.saveCloud(await tab1.upsertLocal(rec(ID, { note: "tab1" })));
  await until(() => c.calls.upsert === 1, "탭1 저장 요청");
  await tab2.removeRecord(ID);
  // 잠금이 없으면 탭2 클라우드 삭제가 여기서 먼저 닿음(0행 삭제 · tombstone 제거)
  await ticks(50);
  const early = { del: c.calls.del, tombs: (await raw<{ id: string }>("tombstones")).map((t) => t.id) };
  gate.resolve();
  // H2: 다른 탭에서 지운 기록도 저장 완료로 알리지 않음
  assert.deepEqual(await save, { ok: true, skipped: "deleted" });
  // 잠금이 있으면 이 동기화는 탭2 클라우드 삭제 뒤 차례
  const s = await tab2.syncCloud();
  const after = await state(c);
  console.log("G1 two tabs:", { early, sync: s, local: after.local.map((r) => [r.id, r.note]), cloud: after.cloud.map((r) => r.id), tombs: after.tombs });
  assert.deepEqual([after.local, after.cloud, after.tombs], [[], [], []]);
});

test("G1 재현(두 탭 익명 로그인): 세션 없는 첫 진입에 두 탭이 동시에 저장해도 익명 로그인 1회", async () => {
  device();
  const c = fakeCloud();
  c.signOut();
  c.hooks.getSession = () => ticks(5);
  c.hooks.signIn = async () => {
    await ticks(20);
    return null;
  };
  const tab1 = await open(c);
  const tab2 = await open(c);
  const [a, b] = await Promise.all([
    tab1.upsertLocal(rec("aaaaaaaa-0000-4000-8000-000000000000")).then((r) => tab1.saveCloud(r)),
    tab2.upsertLocal(rec("bbbbbbbb-0000-4000-8000-000000000000")).then((r) => tab2.saveCloud(r)),
  ]);
  console.log("G1 sign-in:", { a, b, signIn: c.calls.signIn });
  assert.deepEqual([a, b], [{ ok: true }, { ok: true }]);
  assert.equal(c.calls.signIn, 1, "두 탭이 각각 익명 계정을 만듦");
  assert.equal(c.rows.size, 2);
});

// ---------- 4차수 G3 · G4: 건너뛴 업로드 구분 ----------

test("G3 재현: 클라우드 저장 대기 중 지운 기록은 '저장 완료'가 아니라 건너뜀(skipped: deleted)", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  const gate = deferred();
  c.hooks.getSession = async (n) => {
    if (n === 1) await gate.promise;
  };
  // 앞선 클라우드 작업(진입 동기화)이 인증을 기다리는 동안 저장 → 같은 화면 '내 기록'에서 지우기
  const sync = m.syncCloud();
  await until(() => c.calls.getSession === 1, "진입 동기화 인증 대기");
  const save = m.saveCloud(await m.upsertLocal(rec(ID)));
  await m.removeRecord(ID);
  gate.resolve();
  await sync;
  const res = await save;
  console.log("G3 saveCloud result:", res, "upsert calls", c.calls.upsert);
  assert.deepEqual(res, { ok: true, skipped: "deleted" });
  assert.equal(c.calls.upsert, 0);
});

test("G4 재현: 동기화 pushed는 업로드 직전 지워 건너뛴 기록을 세지 않음", { timeout: 60_000 }, async () => {
  device();
  const c = fakeCloud();
  const m = await open(null);
  // 묶음 200개 → 1묶음 200 + 2묶음 1
  for (let i = 0; i < 201; i++) await m.upsertLocal(rec(`p-${String(i).padStart(3, "0")}`));
  m.setCloudClientForTest(c.sb as never);
  const gate = deferred();
  c.hooks.upsert = async (_r, n) => {
    if (n === 1) await gate.promise;
    return null;
  };
  const sync = m.syncCloud();
  await until(() => c.calls.upsert === 1, "1묶음 업로드 요청");
  // 2묶음의 유일한 기록을 업로드 직전에 지움
  await m.removeRecord("p-200");
  gate.resolve();
  const s = await sync;
  console.log("G4 sync result:", s, "cloud rows", c.rows.size);
  assert.deepEqual(s, { ok: true, pushed: 200, pulled: 200 });
});

// ---------- 4차수 G6: 시험 보강 ----------

test("G6 toCsv: = + - @로 시작하는 글자 셀은 수식으로 읽히지 않게 막고, 손 기록(metrics null) 행도 열 개수가 머리와 같음", async () => {
  device();
  const m = await open(null);
  const manual = rec("x", { label: "=HYPERLINK(\"http://evil\")", note: "+1, \"a\"\n둘째 줄", context: { setting: null, zone: "in-1", pitchType: null, swingResult: "whiff", contactQuality: null } });
  const video = rec("y", { label: "-2", note: "@cmd", repIndex: 3 });
  const csv = m.toCsv([manual, video]);
  assert.ok(csv.startsWith("\uFEFF"));
  // 따옴표 안 쉼표 · 줄바꿈을 지키는 최소 CSV 해석
  const parse = (text: string) => {
    const rows: string[][] = [[]];
    let cur = "";
    let q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q && ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = !q;
      else if (q) cur += ch;
      else if (ch === "," || ch === "\n") {
        rows[rows.length - 1].push(cur);
        cur = "";
        if (ch === "\n") rows.push([]);
      } else cur += ch;
    }
    rows[rows.length - 1].push(cur);
    return rows;
  };
  const [head, a, b] = parse(csv.slice(1));
  assert.equal(a.length, head.length, "손 기록 행 열 개수");
  assert.equal(b.length, head.length);
  const col = (row: string[], k: string) => row[head.indexOf(k)];
  assert.equal(col(a, "label"), "'=HYPERLINK(\"http://evil\")");
  assert.equal(col(a, "note"), "'+1, \"a\"\n둘째 줄");
  assert.equal(col(b, "label"), "'-2");
  assert.equal(col(b, "note"), "'@cmd");
  assert.equal(col(b, "rep_index"), "3");
  assert.equal(col(a, "zone"), "in-1");
  assert.equal(col(a, "order"), "");
  for (const row of [a, b]) assert.ok(row.every((v) => !/^[=+\-@]/.test(v)), `수식으로 시작하는 셀: ${row.find((v) => /^[=+\-@]/.test(v))}`);
});

test("H4 toCsv: 탭 · CR로 시작하는 글자도 수식 접두사로 막고, 단독 CR이 든 값은 따옴표로 감쌈(OWASP CSV injection)", async () => {
  device();
  const m = await open(null);
  const csv = m.toCsv([rec("x", { label: "\t=1+1", note: "\r=cmd" }), rec("y", { label: "a\rb" })]);
  const lines = csv.slice(1).split("\n");
  const head = lines[0].split(",");
  console.log("H4 rows:", JSON.stringify(lines.slice(1)));
  // 따옴표 밖 CR이 있으면 엑셀 등이 행을 가름. 인용 셀을 지운 뒤 CR 남는지 검사
  for (const line of lines.slice(1)) assert.ok(!/\r/.test(line.replace(/"(?:[^"]|"")*"/g, "")), `따옴표 밖 CR: ${JSON.stringify(line)}`);
  const cellOf = (line: string, k: string) => line.split(",")[head.indexOf(k)];
  assert.equal(cellOf(lines[1], "label"), "'\t=1+1");
  assert.equal(cellOf(lines[1], "note"), "\"'\r=cmd\"");
  assert.equal(cellOf(lines[2], "label"), "\"a\rb\"");
});

test("G6 받아 오기 페이지 나누기: 클라우드가 한 번에 1000건만 돌려줘도 2,345건을 모두 받음", { timeout: 60_000 }, async () => {
  device();
  const c = fakeCloud();
  for (let i = 0; i < 2345; i++) {
    const id = `c-${String(i).padStart(4, "0")}`;
    const r = rec(id, { createdAt: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString() });
    c.rows.set(id, { id, created_at: r.createdAt, recorded_on: r.recordedOn, label: null, source: "manual", capture_id: null, rep_index: null, intended_zone: null, motion_type: "swing", handedness: "R", swing_kind: "ball", real_hz: null, file_fps: null, frame_count: null, detect_rate: null, pose_model: null, algo_version: null, metrics: null, pitch_speed_kmh: null, exit_velo_kmh: null, bat_speed_kmh: null, outcome_source: null, setting: null, zone: null, pitch_type: null, swing_result: null, contact_quality: null, note: null });
  }
  // 서버 응답 상한 1000건(요청 범위가 더 넓어도 자름)
  const ranges: [number, number][] = [];
  const from = c.sb.from;
  c.sb.from = () => {
    const t = from();
    const select = t.select;
    t.select = () => {
      const q = select();
      const range = q.range;
      // 취소 신호(abortSignal)는 원래 요청에 그대로 넘김
      q.range = (a: number, b: number) => {
        ranges.push([a, b]);
        const inner = range(a, b);
        const cut = inner.then((res) => (res.data ? { ...res, data: res.data.slice(0, 1000) } : res));
        return Object.assign(cut, {
          abortSignal(s: AbortSignal) {
            inner.abortSignal(s);
            return cut;
          },
        }) as typeof inner;
      };
      return q;
    };
    return t;
  };
  const m = await open(c);
  const s = await m.syncCloud();
  console.log("G6 paging:", s, "ranges", ranges);
  assert.deepEqual(s, { ok: true, pushed: 0, pulled: 2345 });
  const after = await state(c);
  assert.equal(after.local.length, 2345);
  assert.equal(new Set(after.local.map((r) => r.id)).size, 2345);
  assert.deepEqual(ranges, [[0, 999], [1000, 1999], [2000, 2999]]);
});

// ---------- 5차수 H1: 잠금 요청 거부 환경 ----------

test("H1 재현: navigator.locks.request가 SecurityError로 거부해도 saveCloud · syncCloud · removeRecord가 reject 없이 끝나고 클라우드 작업을 실행", async () => {
  device({ denyLocks: true });
  const c = fakeCloud();
  const m = await open(c);
  const stored = await m.upsertLocal(rec(ID, { note: "v1" }));
  let save: unknown;
  await assert.doesNotReject(async () => {
    save = await m.saveCloud(stored);
  });
  console.log("H1 saveCloud:", save, "lock requests", lockRequests.count);
  assert.deepEqual(save, { ok: true });
  assert.deepEqual([...c.rows.keys()], [ID]);
  await assert.doesNotReject(m.removeRecord(ID));
  await until(() => c.calls.del === 1, "지우기의 클라우드 삭제");
  let sync: unknown;
  await assert.doesNotReject(async () => {
    sync = await m.syncCloud();
  });
  console.log("H1 syncCloud:", sync);
  assert.deepEqual(sync, { ok: true, pushed: 0, pulled: 0 });
  const after = await state(c);
  assert.deepEqual([after.local, after.cloud, after.tombs], [[], [], []]);
});

test("H1 가드: 잠금 거부 뒤 클라우드 작업은 탭 안 큐로 차례 실행(저장 응답 전 지우기가 먼저 닿지 않음), 잠금은 다시 요청하지 않음", async () => {
  device({ denyLocks: true });
  const c = fakeCloud();
  const m = await open(c);
  const order: string[] = [];
  const gate = deferred();
  c.hooks.upsert = async (_r, n) => {
    order.push(`upsert${n}-start`);
    if (n === 1) await gate.promise;
    order.push(`upsert${n}-end`);
    return null;
  };
  c.hooks.del = async (_ids, n) => {
    order.push(`del${n}`);
    return null;
  };
  const save = m.saveCloud(await m.upsertLocal(rec(ID)));
  await until(() => c.calls.upsert === 1, "저장 요청");
  const requestsAfterFirst = lockRequests.count;
  await m.removeRecord(ID);
  const sync = m.syncCloud();
  await ticks(50);
  const early = [...order];
  gate.resolve();
  const saveResult = await save;
  const syncResult = await sync;
  const after = await state(c);
  console.log("H1 queue order:", { early, order, saveResult, syncResult, lockRequests: lockRequests.count });
  assert.deepEqual(early, ["upsert1-start"], "저장 응답 전에 다른 클라우드 작업이 실행됨");
  assert.deepEqual(order, ["upsert1-start", "upsert1-end", "del1"]);
  assert.deepEqual(saveResult, { ok: true, skipped: "deleted" });
  assert.equal(syncResult.ok, true);
  assert.equal(lockRequests.count, requestsAfterFirst, "거부된 잠금을 다시 요청함");
  assert.deepEqual([after.local, after.cloud, after.tombs], [[], [], []]);
});

// ---------- 6차수 A1: 이전 완료 뒤 예전 키에 새로 쓴 기록 ----------

const LEGACY = "bc.videoSessions.v1";
const notes = (list: SessionRecord[]) => list.map((r) => [r.id, r.note]).sort();

// tombstone이 모두 사라질 때까지 대기(클라우드 삭제 완료 확인용)
async function untilNoTombs() {
  for (let i = 0; i < 3000; i++) {
    if ((await raw("tombstones")).length === 0) return;
    await new Promise((r) => setTimeout(r, 1));
  }
  throw new Error("기다리다 시간 초과: tombstone 비우기");
}

test("A1 재현: 이전 완료 뒤 업데이트 전 탭이 예전 키에 쓴 새 기록을 다음 로드에서 옮기고 키를 지움(이미 있는 id는 기기 쪽 유지)", async () => {
  const ls = device({ legacy: [legacy("old-1", "v1")] });
  await open(null);
  ls.set(LEGACY, JSON.stringify([legacy("stale-B", "새 기록"), legacy("old-1", "예전 값")]));
  const again = await open(null);
  console.log("A1 ids", notes(again.recordsSnapshot()), "legacy key", ls.get(LEGACY) ?? "(removed)");
  assert.deepEqual(notes(again.recordsSnapshot()), [["old-1", "v1"], ["stale-B", "새 기록"]]);
  assert.equal(ls.has(LEGACY), false);
});

test("A1 가드: 이전한 뒤 지운 기록은 tombstone이 클라우드 삭제로 사라진 뒤 예전 키에 다시 써도 되살아나지 않음", async () => {
  const ls = device({ legacy: [legacy("old-1", "v1")] });
  const c = fakeCloud();
  const m = await open(c);
  await m.removeRecord("old-1");
  await untilNoTombs();
  // 업데이트 전 탭이 메모리에 남은 예전 목록 + 새 기록을 다시 씀
  ls.set(LEGACY, JSON.stringify([legacy("stale-B", "새 기록"), legacy("old-1", "예전 값")]));
  const again = await open(c);
  console.log("A1 guard ids", notes(again.recordsSnapshot()));
  assert.deepEqual(notes(again.recordsSnapshot()), [["stale-B", "새 기록"]]);
  assert.equal(ls.has(LEGACY), false);
});

test("A1 가드: 옮기기(IndexedDB 쓰기)가 실패하면 예전 키를 지우지 않고, 다음 로드에서 옮김", async () => {
  const ls = device({ legacy: [legacy("old-1", "v1")] });
  const put = mock.method(IDBObjectStore.prototype, "put", () => {
    throw new DOMException("디스크 가득", "QuotaExceededError");
  });
  try {
    const m = await open(null);
    assert.deepEqual(m.recordsSnapshot(), []);
    assert.equal(ls.has(LEGACY), true, "옮기기 실패인데 예전 키를 지움");
  } finally {
    put.mock.restore();
  }
  const again = await open(null);
  assert.deepEqual(notes(again.recordsSnapshot()), [["old-1", "v1"]]);
  assert.equal(ls.has(LEGACY), false);
});

// ---------- 6차수 A2: DB가 거부하는 행 하나가 묶음 전체를 막음 ----------

const CHECK_REASON = "클라우드가 받지 않는 값이 있어 그 기록은 올리지 못했습니다(값 확인 필요).";

test("A2 재현: 값 위반(check · not null) 행이 있어도 같은 묶음 · 뒤 묶음의 정상 기록은 올라가고, 거부된 행만 기기에 local로 남음(사유 = 첫 거부)", { timeout: 60_000 }, async () => {
  device();
  const c = fakeCloud();
  const m = await open(null);
  for (let i = 0; i < 250; i++) await m.upsertLocal(rec(`b-${String(i).padStart(3, "0")}`));
  m.setCloudClientForTest(c.sb as never);
  // 첫 묶음(0~199)에 check 위반 1행, 둘째 묶음(200~249)에 not null 위반 1행
  const check = { message: 'new row for relation "video_sessions" violates check constraint "video_sessions_rep_index_check"', code: "23514" };
  const notNull = { message: 'null value in column "motion_type" of relation "video_sessions" violates not-null constraint', code: "23502" };
  c.hooks.upsert = async (list) => (list.some((r) => r.id === "b-005") ? check : list.some((r) => r.id === "b-210") ? notNull : null);
  const s = await m.syncCloud();
  const after = await state(c);
  const local = after.local.filter((r) => r.cloud === "local").map((r) => r.id).sort();
  console.log("A2", JSON.stringify(s), "cloud", after.cloud.length, "local", local);
  assert.equal(after.cloud.length, 248);
  assert.deepEqual(local, ["b-005", "b-210"]);
  assert.equal(after.local.filter((r) => r.cloud === "saved").length, 248);
  assert.deepEqual(s, { ok: false, reason: CHECK_REASON });
  // 다음 동기화: 정상 기록은 다시 보내지 않고, 거부된 두 행만 다시 시도
  const before = c.calls.upsert;
  await after.m.syncCloud();
  assert.equal(c.calls.upsert - before, 3, "거부 행 2개가 든 묶음 1번 + 한 행씩 2번");
});

test("R1: 모든 행이 권한(42501 · RLS)으로 거부되면 한 행씩 재시도를 바로 멈춤(upsert 호출 ≤ 묶음 수 + 1), 기록은 모두 local", { timeout: 60_000 }, async () => {
  device();
  const c = fakeCloud();
  const m = await open(null);
  for (let i = 0; i < 450; i++) await m.upsertLocal(rec(`r-${String(i).padStart(3, "0")}`));
  m.setCloudClientForTest(c.sb as never);
  c.hooks.upsert = async () => ({ message: 'new row violates row-level security policy for table "video_sessions"', code: "42501" });
  const s = await m.syncCloud();
  const after = await state(c);
  console.log("R1", JSON.stringify(s), "upsert calls", c.calls.upsert);
  assert.ok(c.calls.upsert <= 3 + 1, `upsert ${c.calls.upsert}번(묶음 3개)`);
  assert.deepEqual(s, { ok: false, reason: "클라우드 권한이 없어 올리지 못했습니다. 로그인 상태를 확인해 주세요." });
  assert.equal(after.local.filter((r) => r.cloud === "local").length, 450);
});

test("A2 가드: 행 거부가 아닌 실패(네트워크 · 서버)는 한 행씩 다시 보내지 않고 거기서 멈춤", async () => {
  device();
  const c = fakeCloud();
  const m = await open(null);
  for (const id of ["a", "b", "c"]) await m.upsertLocal(rec(id));
  m.setCloudClientForTest(c.sb as never);
  c.hooks.upsert = async () => ({ message: "upstream timeout", code: "" });
  const s = await m.syncCloud();
  assert.deepEqual([s.ok, c.calls.upsert, c.rows.size], [false, 1, 0]);
});

test("A2 saveCloud: check 위반은 '저장소 준비 안 됨'이 아니라 값 확인 사유로 끝나고 기록은 local로 남음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  c.hooks.upsert = async () => ({ message: 'new row for relation "video_sessions" violates check constraint "x"', code: "23514" });
  const r = await m.saveCloud(await m.upsertLocal(rec(ID)));
  assert.deepEqual(r, { ok: false, reason: CHECK_REASON });
  const after = await state(c);
  assert.deepEqual(after.local.map((x) => x.cloud), ["local"]);
});

test("A4 cloudReason: 사유는 오류 code로 판단(메시지에 표 이름이 있어도 check · RLS를 '준비 안 됨'으로 안내하지 않음)", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  const cases: [string, string][] = [
    ["42P01", "클라우드 저장소가 아직 준비되지 않았습니다."],
    ["PGRST205", "클라우드 저장소가 아직 준비되지 않았습니다."],
    ["PGRST204", "클라우드 표가 최신이 아닙니다(0003 마이그레이션 필요)."],
    ["23514", CHECK_REASON],
    ["42501", "클라우드 권한이 없어 올리지 못했습니다. 로그인 상태를 확인해 주세요."],
    ["PGRST301", "클라우드 권한이 없어 올리지 못했습니다. 로그인 상태를 확인해 주세요."],
    ["57014", "클라우드 저장에 실패했습니다."],
  ];
  const got: [string, string][] = [];
  for (const [code] of cases) {
    c.hooks.upsert = async () => ({ message: `relation "video_sessions" error ${code}`, code });
    const r = await m.saveCloud(await m.upsertLocal(rec(ID)));
    got.push([code, r.ok ? "ok" : r.reason]);
  }
  console.log("A4", got);
  assert.deepEqual(got, cases);
});

// ---------- 6차수 A3: 잠금 안 클라우드 요청의 시간 제한 ----------

const TIMEOUT = { ok: false, reason: "클라우드 응답이 없어 작업을 중단했습니다. 다음에 다시 시도해 주세요." };

test("A3 재현: 앞선 클라우드 요청(동기화 select)이 응답하지 않아도 시간 제한 뒤 잠금이 풀려 saveCloud가 끝나고, 요청은 취소 신호를 받음", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  m.setCloudTimeoutForTest(50);
  c.hooks.select = (n) => (n === 1 ? new Promise<Err>(() => {}) : Promise.resolve(null));
  const sync = m.syncCloud();
  await until(() => c.calls.select === 1, "sync select");
  const save = m.saveCloud(await m.upsertLocal(rec(ID)));
  const r = await Promise.race([save, new Promise((res) => setTimeout(() => res("pending after 2s"), 2000))]);
  const s = await Promise.race([sync, new Promise((res) => setTimeout(() => res("pending after 2s"), 2000))]);
  console.log("A3", r, JSON.stringify(s), "aborted", c.calls.aborted);
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(s, TIMEOUT);
  assert.equal(c.calls.aborted, 1);
});

test("A3 가드: 인증(getSession) · 업로드 응답이 없으면 saveCloud가 시간 초과 사유로 끝나고 기록은 local로 남음, 다음 작업은 진행", async () => {
  device();
  const c = fakeCloud();
  const m = await open(c);
  m.setCloudTimeoutForTest(50);
  const never = () => new Promise<never>(() => {});
  const late = (p: Promise<unknown>) => Promise.race([p, new Promise((res) => setTimeout(() => res("pending after 2s"), 2000))]);
  c.hooks.getSession = (n) => (n === 1 ? never() : Promise.resolve());
  const a = await late(m.saveCloud(await m.upsertLocal(rec(ID))));
  c.hooks.upsert = (_r, n) => (n === 1 ? never() : Promise.resolve(null));
  const b = await late(m.saveCloud({ id: ID }));
  console.log("A3 guard", a, b);
  assert.deepEqual([a, b], [TIMEOUT, TIMEOUT]);
  assert.deepEqual((await state(c)).local.map((x) => x.cloud), ["local"]);
  assert.deepEqual(await m.saveCloud({ id: ID }), { ok: true });
});

// ---------- 가드: 무작위 섞기(속성 시험) ----------
// 불변식: 모든 작업 뒤 실패 없는 동기화 2회 → 기기 id == 클라우드 id == 마지막 작업이 저장인 id, 값은 마지막 저장 값, tombstone 0개

// 고정 seed 난수(mulberry32)
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 이벤트 루프 n바퀴 양보. setTimeout보다 빠르고 순서가 덜 흔들림
async function ticks(n: number) {
  for (let i = 0; i < n; i++) await new Promise<void>((r) => setImmediate(r));
}

// tabs = 2: 작업마다 무작위 탭(같은 IndexedDB · 같은 클라우드의 모듈 사본). 마지막 동기화는 첫 탭 · 마지막 탭에서 한 번씩
// denyLocks = true: 잠금 요청이 거부되는 환경(탭 안 큐로 대체). 탭 1개에서만 씀(잠금 없이는 탭 사이 순서 보장 없음)
async function shuffleScenario(seed: number, log: string[], tabs = 1, denyLocks = false) {
  device({ denyLocks });
  const c = fakeCloud();
  const r = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  let inject = true;
  const delay = () => ticks(Math.floor(r() * 12));
  const fail = (): Err => (inject && r() < 0.15 ? { message: "주입 실패" } : null);
  const failOrThrow = async (): Promise<Err> => {
    await delay();
    const e = fail();
    if (e && r() < 0.5) throw new Error("network");
    return e;
  };
  // 인증 · upsert · delete · select 각각 무작위 지연, 가끔 실패
  c.hooks.getSession = delay;
  c.hooks.signIn = async () => {
    await delay();
    return fail();
  };
  c.hooks.upsert = failOrThrow;
  c.hooks.del = failOrThrow;
  c.hooks.select = failOrThrow;
  if (r() < 0.3) c.signOut();

  const all: Session[] = [];
  for (let k = 0; k < tabs; k++) all.push(await open(c));
  // 두 탭은 id 2개(탭 사이 같은 id 충돌을 더 자주 만듦)
  const ids = (tabs > 1 ? ["a", "b"] : ["a", "b", "c"]).map((x) => `${x.repeat(8)}-0000-4000-8000-000000000000`);
  // 기대값: id별 마지막 저장 값(마지막 작업이 지우기면 없음)
  const model = new Map<string, string>();
  const stored = new Map<string, SessionRecord>();
  const inflight: Promise<unknown>[] = [];
  const steps = 8 + Math.floor(r() * 10);
  for (let i = 0; i < steps; i++) {
    // 두 탭은 "cross"(한 탭 저장 + 클라우드 저장 직후 다른 탭에서 지우기) 추가. 탭 1개는 기존 목록 그대로
    const op = pick(tabs > 1 ? ["save", "save", "saveCloud", "remove", "remove", "sync", "wait", "cross", "cross"] : ["save", "save", "saveCloud", "remove", "remove", "sync", "wait"]);
    const id = pick(ids);
    // 탭 1개면 난수를 쓰지 않음(기존 seed 순서 유지)
    const t = tabs > 1 ? Math.floor(r() * tabs) : 0;
    const m = all[t];
    const short = tabs > 1 ? `${id.slice(0, 1)}@${t}` : id.slice(0, 1);
    if (op === "save") {
      const note = `v${i}`;
      const s = await m.upsertLocal(rec(id, { note }));
      model.set(id, note);
      stored.set(id, s);
      const cloud = r() < 0.7;
      if (cloud) inflight.push(m.saveCloud(s));
      log.push(`${i} save ${short} ${note}${cloud ? " + saveCloud" : ""}`);
    } else if (op === "saveCloud") {
      // 화면이 들고 있던 값(낡았거나 지운 기록일 수 있음)으로 다시 올리기 요청
      const s = stored.get(id);
      if (!s) continue;
      inflight.push(m.saveCloud(s));
      log.push(`${i} saveCloud ${short} ${s.note}`);
    } else if (op === "cross") {
      const note = `v${i}`;
      const s = await m.upsertLocal(rec(id, { note }));
      stored.set(id, s);
      inflight.push(m.saveCloud(s));
      // 업로드 요청이 나갈 만큼 잠깐 양보한 뒤 다른 탭에서 지움
      await delay();
      await all[(t + 1) % tabs].removeRecord(id);
      model.delete(id);
      log.push(`${i} cross ${short} ${note} → remove @${(t + 1) % tabs}`);
    } else if (op === "remove") {
      await m.removeRecord(id);
      model.delete(id);
      log.push(`${i} remove ${short}`);
    } else if (op === "sync") {
      inflight.push(m.syncCloud());
      log.push(`${i} sync`);
    } else {
      await delay();
      log.push(`${i} wait`);
    }
    if (r() < 0.5) await delay();
  }
  // 공개 클라우드 함수는 reject하지 않음(실패는 { ok: false })
  const settled = await Promise.allSettled(inflight);
  const rejected = settled.find((x) => x.status === "rejected");
  assert.equal(rejected, undefined, `클라우드 함수가 reject함: ${String((rejected as PromiseRejectedResult | undefined)?.reason)}`);
  inject = false;
  const s1 = await all[0].syncCloud();
  const s2 = await all[tabs - 1].syncCloud();
  log.push(`final sync ${JSON.stringify(s1)} ${JSON.stringify(s2)}`);
  const after = await state(c);
  const want = [...model.entries()].sort();
  const got = {
    local: after.local.map((x) => [x.id, x.note, x.cloud]).sort(),
    cloud: after.cloud.map((x) => [x.id, x.note]).sort(),
    tombs: after.tombs,
  };
  log.push(`want ${JSON.stringify(want)}`, `got ${JSON.stringify(got)}`, `session ${c.hasSession()}`);
  // 한 번도 로그인하지 않은 기기(올린 기록 없음): 클라우드 행이 없고, tombstone은 로그인 전까지 남김(deleteCloud 설계)
  // 이때도 남는 tombstone은 지운 id뿐이고 기기 기록은 미업로드(local)
  if (!c.hasSession()) {
    assert.deepEqual(got.cloud, []);
    assert.deepEqual(got.local, want.map(([id, note]) => [id, note, "local"]));
    assert.ok(got.tombs.every((id) => !model.has(id)), "남은 tombstone에 살아 있는 id가 섞임");
    return;
  }
  assert.deepEqual(got, { local: want.map(([id, note]) => [id, note, "saved"]), cloud: want, tombs: [] });
}

test("가드(무작위 섞기): 저장 · 클라우드 저장 · 지우기 · 동기화 · 재저장을 지연 · 실패와 섞어도 지운 기록이 되살아나지 않음", { timeout: 600_000 }, async () => {
  // 재현: SHUFFLE_SEED=<seed> SHUFFLE_RUNS=1
  const RUNS = Number(process.env.SHUFFLE_RUNS ?? 300);
  const SEED0 = Number(process.env.SHUFFLE_SEED ?? 20261221);
  let failed = 0;
  let first: { seed: number; log: string[]; err: unknown } | null = null;
  for (let k = 0; k < RUNS; k++) {
    const seed = SEED0 + k;
    const log: string[] = [];
    try {
      await shuffleScenario(seed, log);
    } catch (err) {
      failed++;
      first ??= { seed, log, err };
    }
  }
  if (first) {
    console.log(`무작위 섞기 실패 ${failed}/${RUNS}. 재현: SHUFFLE_SEED=${first.seed} SHUFFLE_RUNS=1\n${first.log.join("\n")}`);
    throw first.err;
  }
});

test("G1 가드(무작위 섞기, 두 탭): 작업마다 무작위 탭에서 실행해도 지운 기록이 되살아나지 않음", { timeout: 600_000 }, async () => {
  // 재현: SHUFFLE_SEED=<seed> SHUFFLE_RUNS=1. 잠금 빼기 변이: NO_LOCKS=1
  const RUNS = Number(process.env.SHUFFLE_RUNS ?? 300);
  const SEED0 = Number(process.env.SHUFFLE_SEED ?? 20261221);
  let failed = 0;
  let first: { seed: number; log: string[]; err: unknown } | null = null;
  for (let k = 0; k < RUNS; k++) {
    const seed = SEED0 + k;
    const log: string[] = [];
    try {
      await shuffleScenario(seed, log, 2);
    } catch (err) {
      failed++;
      first ??= { seed, log, err };
    }
  }
  if (first) {
    console.log(`두 탭 무작위 섞기 실패 ${failed}/${RUNS}. 재현: SHUFFLE_SEED=${first.seed} SHUFFLE_RUNS=1\n${first.log.join("\n")}`);
    throw first.err;
  }
});

test("H1 가드(무작위 섞기, 잠금 거부): 잠금 요청이 거부되는 환경에서도 지운 기록이 되살아나지 않고 클라우드 함수가 reject하지 않음", { timeout: 600_000 }, async () => {
  // 재현: SHUFFLE_SEED=<seed> SHUFFLE_RUNS=1
  const RUNS = Number(process.env.SHUFFLE_RUNS ?? 300);
  const SEED0 = Number(process.env.SHUFFLE_SEED ?? 20261221);
  let failed = 0;
  let first: { seed: number; log: string[]; err: unknown } | null = null;
  for (let k = 0; k < RUNS; k++) {
    const seed = SEED0 + k;
    const log: string[] = [];
    try {
      await shuffleScenario(seed, log, 1, true);
    } catch (err) {
      failed++;
      first ??= { seed, log, err };
    }
  }
  if (first) {
    console.log(`잠금 거부 무작위 섞기 실패 ${failed}/${RUNS}. 재현: SHUFFLE_SEED=${first.seed} SHUFFLE_RUNS=1\n${first.log.join("\n")}`);
    throw first.err;
  }
});

// 같은 계정 두 기기(IndexedDB 2개, 클라우드 · 세션 1개, 기기끼리 잠금 공유 없음). 삭제 전파(lib/session.ts 불변 조건 4') 확인
// 불변식: 모든 작업 뒤 실패 없는 동기화(기기 0 → 1 → 0 → 1) → 두 기기 id · 값 == 클라우드, 모두 saved, tombstone 0개
// + 깨끗한 삭제(지울 때 다른 기기 사본이 없거나 saved이고 그 기기 클라우드 저장이 진행 중이 아님, 그 뒤 어느 기기도 다시 저장 안 함)는 끝에 없음
async function twoDeviceScenario(seed: number, log: string[]) {
  device();
  Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true, writable: true });
  const c = fakeCloud();
  const r = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  let inject = true;
  const delay = () => ticks(Math.floor(r() * 12));
  const failOrThrow = async (): Promise<Err> => {
    await delay();
    const e = inject && r() < 0.15 ? { message: "주입 실패" } : null;
    if (e && r() < 0.5) throw new Error("network");
    return e;
  };
  c.hooks.getSession = delay;
  c.hooks.upsert = failOrThrow;
  c.hooks.del = failOrThrow;
  c.hooks.select = failOrThrow;

  const dbs = [new IDBFactory(), new IDBFactory()];
  const devs: Session[] = [];
  for (const f of dbs) {
    g.indexedDB = f;
    devs.push(await open(c));
  }
  const ids = ["a", "b", "c"].map((x) => `${x.repeat(8)}-0000-4000-8000-000000000000`);
  const lastSave = new Map<string, number>();
  const cleanRemove = new Map<string, number>();
  // 기기별 진행 중 saveCloud 수(id별)
  const saving = [new Map<string, number>(), new Map<string, number>()];
  const inflight: Promise<unknown>[] = [];
  const steps = 10 + Math.floor(r() * 12);
  for (let i = 0; i < steps; i++) {
    const op = pick(["save", "save", "remove", "remove", "sync", "sync", "wait"]);
    const id = pick(ids);
    const d = r() < 0.5 ? 0 : 1;
    const o = 1 - d;
    const m = devs[d];
    const short = `${id.slice(0, 1)}@${d}`;
    if (op === "save") {
      const note = `v${i}`;
      const s = await m.upsertLocal(rec(id, { note }));
      lastSave.set(id, i);
      cleanRemove.delete(id);
      if (r() < 0.7) {
        saving[d].set(id, (saving[d].get(id) ?? 0) + 1);
        inflight.push(m.saveCloud(s).finally(() => saving[d].set(id, saving[d].get(id)! - 1)));
      }
      log.push(`${i} save ${short} ${note}`);
    } else if (op === "remove") {
      // 화면에 보이는 기록만 지울 수 있음
      if (!m.recordsSnapshot().some((x) => x.id === id)) continue;
      const theirs = devs[o].recordsSnapshot().find((x) => x.id === id);
      const clean = (saving[o].get(id) ?? 0) === 0 && theirs?.cloud !== "local";
      await m.removeRecord(id);
      if (clean) cleanRemove.set(id, i);
      else cleanRemove.delete(id);
      log.push(`${i} remove ${short}${clean ? "" : " (다른 기기 미업로드 사본 있음)"}`);
    } else if (op === "sync") {
      inflight.push(m.syncCloud());
      log.push(`${i} sync @${d}`);
    } else {
      await delay();
      log.push(`${i} wait`);
    }
    if (r() < 0.5) await delay();
  }
  const settled = await Promise.allSettled(inflight);
  assert.equal(settled.find((x) => x.status === "rejected"), undefined, "클라우드 함수가 reject함");
  inject = false;
  const finals = [];
  for (const d of [0, 1, 0, 1]) finals.push(await devs[d].syncCloud());
  log.push(`final sync ${JSON.stringify(finals)}`);
  const got = [];
  for (const f of dbs) {
    g.indexedDB = f;
    const s = await state(c);
    got.push({ local: s.local.map((x) => [x.id, x.note, x.cloud]).sort(), tombs: s.tombs });
  }
  const cloud = [...c.rows.values()].map((x) => [x.id, x.note]).sort();
  log.push(`dev0 ${JSON.stringify(got[0])}`, `dev1 ${JSON.stringify(got[1])}`, `cloud ${JSON.stringify(cloud)}`);
  const want = { local: cloud.map(([id, note]) => [id, note, "saved"]), tombs: [] };
  assert.deepEqual(got[0], want, "기기 0이 클라우드와 다름");
  assert.deepEqual(got[1], want, "기기 1이 클라우드와 다름(다른 기기 삭제가 전파되지 않음)");
  for (const [id, at] of cleanRemove) if ((lastSave.get(id) ?? -1) < at) assert.ok(!cloud.some(([x]) => x === id), `지운 ${id.slice(0, 1)}이 되살아남`);
}

test("A2 가드(무작위 섞기, 같은 계정 두 기기): 한 기기에서 지운 기록이 다른 기기에 남거나 되살아나지 않고 두 기기 · 클라우드가 같아짐", { timeout: 600_000 }, async () => {
  // 재현: SHUFFLE_SEED=<seed> SHUFFLE_RUNS=1. 삭제 전파 빼기 변이로 실패 확인
  const RUNS = Number(process.env.SHUFFLE_RUNS ?? 200);
  const SEED0 = Number(process.env.SHUFFLE_SEED ?? 20261221);
  let failed = 0;
  let first: { seed: number; log: string[]; err: unknown } | null = null;
  for (let k = 0; k < RUNS; k++) {
    const seed = SEED0 + k;
    const log: string[] = [];
    try {
      await twoDeviceScenario(seed, log);
    } catch (err) {
      failed++;
      first ??= { seed, log, err };
    }
  }
  if (first) {
    console.log(`두 기기 무작위 섞기 실패 ${failed}/${RUNS}. 재현: SHUFFLE_SEED=${first.seed} SHUFFLE_RUNS=1\n${first.log.join("\n")}`);
    throw first.err;
  }
});
