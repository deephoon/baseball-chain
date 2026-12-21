// lib/session.ts 계정 연결(익명 → 이메일) 시험. 기기 2대(fake-indexeddb 2개) + 가짜 Supabase 서버 1개(사용자 · 소유자별 행 · RLS 흉내)
// 확인: 처음 연결(같은 사용자 id 유지) · 이미 쓰는 이메일 · 확인 전 상태 · 네트워크 실패 · 다른 기기 로그인 뒤 익명 기록 합치기에서 기록 손실 없음
// 실행: pnpm test:web

import { test } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import type { SessionRecord } from "../lib/session.ts";

type Session = typeof import("../lib/session.ts");
type Row = { id: string; created_at: string; [k: string]: unknown };
type User = { id: string; email: string | null; anon: boolean; pending: string | null };

const g = globalThis as Record<string, unknown>;
g.BroadcastChannel = undefined;
// 잠금 없음 → 탭 안 큐(기기마다 모듈 사본 하나라 충분)
Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true, writable: true });
g.window = { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };

const token = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.s`;

// 가짜 Supabase 서버: 사용자 · 행(소유자) · 보낸 메일. fail로 요청 실패 주입(throw = 네트워크 끊김)
function server() {
  const users = new Map<string, User>();
  const rows = new Map<string, { owner: string; row: Row }>();
  const mail: { kind: "confirm" | "login"; email: string; uid: string; redirect: string }[] = [];
  const fail = { updateUser: false, otp: false, del: false, select: false };
  let seq = 0;
  const newUser = (patch: Partial<User>): User => {
    const u = { id: `u${++seq}`, email: null, anon: true, pending: null, ...patch };
    users.set(u.id, u);
    return u;
  };
  const byEmail = (e: string) => [...users.values()].find((u) => u.email === e);
  // 메일 링크 열기 = 확인 처리 + 돌아온 주소 조각
  const open = (m: (typeof mail)[number]) => {
    const u = users.get(m.uid)!;
    if (m.kind === "confirm") {
      u.email = u.pending;
      u.pending = null;
      u.anon = false;
    }
    return `#access_token=${token(u.id)}&refresh_token=r-${u.id}&type=${m.kind === "confirm" ? "email_change" : "magiclink"}`;
  };
  return { users, rows, mail, fail, newUser, byEmail, open, owned: (uid: string) => [...rows.values()].filter((r) => r.owner === uid).map((r) => r.row.id).sort() };
}
type Server = ReturnType<typeof server>;

// 기기 하나의 Supabase 클라이언트(세션은 기기마다)
function deviceClient(srv: Server) {
  let uid: string | null = null;
  const pub = (u: User) => ({ id: u.id, email: u.email, new_email: u.pending, is_anonymous: u.anon });
  const session = () => (uid ? { user: pub(srv.users.get(uid)!) } : null);
  const req = <T,>(p: Promise<T>) => Object.assign(p, { abortSignal: () => p });
  const sb = {
    auth: {
      getSession: async () => ({ data: { session: session() } }),
      getUser: async () => ({ data: { user: uid ? pub(srv.users.get(uid)!) : null }, error: null }),
      signInAnonymously: async () => {
        uid = srv.newUser({}).id;
        return { error: null };
      },
      updateUser: async ({ email }: { email: string }, opts: { emailRedirectTo: string }) => {
        if (srv.fail.updateUser) throw new TypeError("Failed to fetch");
        const other = srv.byEmail(email);
        if (other && other.id !== uid) return { data: { user: null }, error: { code: "email_exists", status: 422, message: "A user with this email address has already been registered" } };
        srv.users.get(uid!)!.pending = email;
        srv.mail.push({ kind: "confirm", email, uid: uid!, redirect: opts.emailRedirectTo });
        return { data: { user: pub(srv.users.get(uid!)!) }, error: null };
      },
      signInWithOtp: async ({ email, options }: { email: string; options: { shouldCreateUser: boolean; emailRedirectTo: string } }) => {
        if (srv.fail.otp) return { data: {}, error: { code: "over_email_send_rate_limit", status: 429, message: "rate" } };
        let u = srv.byEmail(email);
        if (!u) {
          if (!options.shouldCreateUser) return { data: {}, error: { code: "otp_disabled", status: 422, message: "Signups not allowed for otp" } };
          u = srv.newUser({ email, anon: false });
        }
        srv.mail.push({ kind: "login", email, uid: u.id, redirect: options.emailRedirectTo });
        return { data: {}, error: null };
      },
      setSession: async ({ access_token }: { access_token: string }) => {
        const sub = JSON.parse(Buffer.from(access_token.split(".")[1], "base64url").toString()).sub as string;
        if (!srv.users.has(sub)) return { data: { session: null }, error: { code: "bad_jwt", status: 403, message: "bad" } };
        uid = sub;
        return { data: { session: session() }, error: null };
      },
    },
    from: () => ({
      // RLS 흉내: 다른 사람 행과 id가 겹치면 문 전체 거부(42501)
      upsert: (r: Row[]) =>
        req(
          (async () => {
            if (!uid) return { error: { code: "42501", message: "rls" } };
            if (r.some((x) => srv.rows.has(x.id) && srv.rows.get(x.id)!.owner !== uid)) return { error: { code: "42501", message: "new row violates row-level security policy" } };
            for (const x of r) srv.rows.set(x.id, { owner: uid, row: structuredClone(x) });
            return { error: null };
          })(),
        ),
      delete: () => ({
        in: (_c: string, ids: string[]) =>
          req(
            (async () => {
              if (srv.fail.del) throw new TypeError("Failed to fetch");
              for (const id of ids) if (srv.rows.get(id)?.owner === uid) srv.rows.delete(id);
              return { error: null };
            })(),
          ),
      }),
      select: () => {
        const q = {
          order: () => q,
          range: (a: number, b: number) =>
            req(
              (async () => {
                if (srv.fail.select) return { data: null, error: { code: "500", message: "boom" } };
                const mine = [...srv.rows.values()].filter((x) => x.owner === uid).map((x) => structuredClone(x.row));
                mine.sort((x, y) => (x.created_at < y.created_at ? 1 : -1));
                return { data: mine.slice(a, b + 1), error: null };
              })(),
            ),
        };
        return q;
      },
    }),
  };
  return { sb, uid: () => uid };
}

let loads = 0;
// 새 기기(빈 IndexedDB) + 모듈 사본. 사본은 처음 연 IndexedDB를 계속 씀
async function device(srv: Server) {
  g.indexedDB = new IDBFactory();
  const c = deviceClient(srv);
  const m = (await import(`../lib/session.ts?acct=${++loads}`)) as Session;
  m.setCloudClientForTest(c.sb as never);
  await new Promise<void>((resolve) => {
    const off = m.subscribeRecords(() => {
      if (m.recordsLoaded()) {
        off();
        resolve();
      }
    });
  });
  return { m, ...c, ids: () => m.recordsSnapshot().map((r) => r.id).sort() };
}

function rec(id: string, patch: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id,
    createdAt: `2026-12-${id.slice(-2).padStart(2, "0")}T00:00:00.000Z`,
    recordedOn: "2026-12-20",
    label: null,
    source: "manual",
    captureId: null,
    repIndex: null,
    motion: "swing",
    side: "R",
    swingKind: null,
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

const RETURN = "https://app.example/analyze";

// 기기 A: 익명으로 a1 · a2 저장 · 동기화 → 이메일 연결 확인까지
async function linkedA(srv: Server) {
  const A = await device(srv);
  await A.m.upsertLocal(rec("a-01"));
  await A.m.upsertLocal(rec("a-02"));
  assert.equal((await A.m.syncCloud()).ok, true);
  const anonId = A.uid()!;
  assert.deepEqual(await A.m.requestLink("Me@Example.com ", RETURN), { ok: true, sent: "confirm" });
  assert.deepEqual(await A.m.accountState(), { kind: "anon", pendingEmail: "me@example.com" });
  const done = await A.m.finishLink(srv.open(srv.mail.at(-1)!))!;
  assert.equal(done.ok, true);
  return { A, anonId };
}

test("처음 연결: 확인 메일 → 확인 전 상태(anon + 대기 이메일) → 링크 열면 같은 사용자 id가 정식 계정(행 이동 없음)", async () => {
  const srv = server();
  const { A, anonId } = await linkedA(srv);
  assert.equal(A.uid(), anonId);
  assert.deepEqual(await A.m.accountState(), { kind: "linked", email: "me@example.com" });
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02"]);
  assert.equal(srv.mail[0].redirect, RETURN);
});

test("다른 기기 로그인: 이미 쓰는 이메일 → 로그인 메일, 링크 열면 익명 기록을 계정에 합치고 계정 기록을 받아 옴(손실 없음, 지운 기록은 안 살아남)", async () => {
  const srv = server();
  const { A, anonId } = await linkedA(srv);

  const B = await device(srv);
  await B.m.upsertLocal(rec("b-03"));
  await B.m.upsertLocal(rec("b-05"));
  assert.equal((await B.m.syncCloud()).ok, true);
  const bAnon = B.uid()!;
  // b-05: 지웠는데 클라우드 삭제가 실패해 tombstone이 남은 기록
  srv.fail.del = true;
  await B.m.removeRecord("b-05");
  await new Promise((r) => setTimeout(r, 20));
  srv.fail.del = false;
  assert.deepEqual(srv.owned(bAnon), ["b-03", "b-05"]);
  // b-04: 아직 올리지 않은 기록
  await B.m.upsertLocal(rec("b-04"));

  assert.deepEqual(await B.m.requestLink("me@example.com", RETURN), { ok: true, sent: "login" });
  const done = await B.m.finishLink(srv.open(srv.mail.at(-1)!))!;
  assert.deepEqual(done, { ok: true, merged: 2, pulled: 4, syncReason: null });
  assert.equal(B.uid(), anonId);
  // 기기 B: 자기 기록 + 계정 기록, 지운 b-05 없음
  assert.deepEqual(B.ids(), ["a-01", "a-02", "b-03", "b-04"]);
  assert.ok(B.m.recordsSnapshot().every((r) => r.cloud === "saved"));
  // 서버: 모두 계정 소유, 익명 b 행 없음
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02", "b-03", "b-04"]);
  assert.deepEqual(srv.owned(bAnon), []);
  // 기기 A도 다음 동기화에서 B 기록을 받음
  assert.equal((await A.m.syncCloud()).ok, true);
  assert.deepEqual(A.ids(), ["a-01", "a-02", "b-03", "b-04"]);
});

test("합치기 실패(익명 행 삭제 중 네트워크 끊김): 세션은 익명 그대로, 기기 기록 유지 · local, 다음 동기화가 익명 계정에 다시 올림", async () => {
  const srv = server();
  const { anonId } = await linkedA(srv);
  const B = await device(srv);
  await B.m.upsertLocal(rec("b-03"));
  assert.equal((await B.m.syncCloud()).ok, true);
  const bAnon = B.uid()!;
  await B.m.requestLink("me@example.com", RETURN);
  const hash = srv.open(srv.mail.at(-1)!);
  // deleteCloud(tombstone 없음)는 요청 없이 끝나고, 익명 행 삭제에서 끊김
  srv.fail.del = true;
  const done = await B.m.finishLink(hash)!;
  srv.fail.del = false;
  assert.equal(done.ok, false);
  assert.equal(B.uid(), bAnon);
  assert.deepEqual(B.ids(), ["b-03"]);
  assert.equal(B.m.recordsSnapshot()[0].cloud, "local");
  assert.equal((await B.m.syncCloud()).ok, true);
  assert.deepEqual(srv.owned(bAnon), ["b-03"]);
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02"]);
  // 같은 링크로 다시 시도하면 합쳐짐
  const again = await B.m.finishLink(hash)!;
  assert.equal(again.ok, true);
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02", "b-03"]);
});

test("받아 오기 실패로 합치기를 멈추면 세션 · 기록 그대로(익명 행도 지우지 않음)", async () => {
  const srv = server();
  await linkedA(srv);
  const B = await device(srv);
  await B.m.upsertLocal(rec("b-03"));
  await B.m.syncCloud();
  const bAnon = B.uid()!;
  await B.m.requestLink("me@example.com", RETURN);
  srv.fail.select = true;
  const done = await B.m.finishLink(srv.open(srv.mail.at(-1)!))!;
  srv.fail.select = false;
  assert.equal(done.ok, false);
  assert.equal(B.uid(), bAnon);
  assert.deepEqual(srv.owned(bAnon), ["b-03"]);
  assert.deepEqual(B.ids(), ["b-03"]);
});

test("요청 실패 경로: 잘못된 이메일 · 네트워크 끊김 · 메일 제한은 reject 없이 사유로 끝남, 링크 오류 조각도 사유", async () => {
  const srv = server();
  const A = await device(srv);
  await A.m.upsertLocal(rec("a-01"));
  await A.m.syncCloud();
  assert.deepEqual(await A.m.requestLink("not-an-email", RETURN), { ok: false, reason: "이메일 주소를 확인하세요." });
  srv.fail.updateUser = true;
  assert.deepEqual(await A.m.requestLink("me@example.com", RETURN), { ok: false, reason: "네트워크 문제로 메일을 보내지 못했습니다." });
  srv.fail.updateUser = false;
  // 이미 쓰는 이메일 + 로그인 메일 제한
  srv.newUser({ email: "taken@example.com", anon: false });
  srv.fail.otp = true;
  assert.deepEqual(await A.m.requestLink("taken@example.com", RETURN), { ok: false, reason: "메일을 너무 자주 요청했습니다. 잠시 뒤 다시 시도하세요." });
  srv.fail.otp = false;
  assert.deepEqual(await A.m.finishLink("#error=access_denied&error_code=otp_expired&error_description=x"), {
    ok: false,
    reason: "메일 링크가 만료됐거나 이미 쓰였습니다. 메일을 다시 받으세요.",
  });
  assert.equal(A.m.finishLink("#records"), null);
  assert.equal(A.m.finishLink(""), null);
});

test("정식 계정 기기는 다른 계정으로 바꾸지 않음(그 계정 행을 지우지 않게)", async () => {
  const srv = server();
  const { A, anonId } = await linkedA(srv);
  const other = srv.newUser({ email: "other@example.com", anon: false });
  assert.equal((await A.m.requestLink("other@example.com", RETURN)).ok, false);
  const done = await A.m.finishLink(`#access_token=${token(other.id)}&refresh_token=r`)!;
  assert.equal(done.ok, false);
  assert.equal(A.uid(), anonId);
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02"]);
});

test("세션 없는 기기: 이메일 계정 로그인 메일(없으면 만듦) → 링크 열면 이 기기 기록을 올리고 계정 기록을 받음", async () => {
  const srv = server();
  const { anonId } = await linkedA(srv);
  const C = await device(srv);
  await C.m.upsertLocal(rec("c-06"));
  assert.equal(C.uid(), null);
  assert.deepEqual(await C.m.requestLink("me@example.com", RETURN), { ok: true, sent: "login" });
  const done = await C.m.finishLink(srv.open(srv.mail.at(-1)!))!;
  assert.equal(done.ok, true);
  assert.deepEqual(C.ids(), ["a-01", "a-02", "c-06"]);
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02", "c-06"]);
});

test("클라우드 설정 없음: 상태 off, 요청은 사유로 끝남", async () => {
  const srv = server();
  const A = await device(srv);
  A.m.setCloudClientForTest(null);
  assert.deepEqual(await A.m.accountState(), { kind: "off" });
  assert.deepEqual(await A.m.requestLink("me@example.com", RETURN), { ok: false, reason: "클라우드 설정이 없습니다." });
});
