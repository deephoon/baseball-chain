// lib/session.ts 계정 연결(익명 → 이메일) 시험. 기기 2~3대(fake-indexeddb) + 가짜 Supabase 서버 1개(사용자 · 소유자별 행 · RLS 흉내)
// 가짜는 실제에 가깝게: PKCE(메일 요청 기기 저장소의 verifier가 있어야 code 교환, code 한 번만), 서버가 발급한 토큰만 setSession 통과,
// getSession 실패 주입({ session: null, error }), 행은 JSON 왕복으로 저장(NaN → null, PostgREST와 같음)
// 확인: 처음 연결(같은 사용자 id 유지) · 이미 쓰는 이메일 · 요청하지 않은 링크 · 토큰 거부 · 확인 뒤에만 합치기 · 네트워크 실패 · 삭제 전파
// 실행: pnpm test:web

import { test } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import type { SessionRecord } from "../lib/session.ts";
import { metricOf, trendSessions } from "../lib/trend.ts";

type Session = typeof import("../lib/session.ts");
type Row = { id: string; created_at: string; [k: string]: unknown };
type User = { id: string; email: string | null; anon: boolean; pending: string | null };
type Mail = { kind: "confirm" | "login"; email: string; uid: string; redirect: string; flow: string; challenge: string };

const g = globalThis as Record<string, unknown>;
g.BroadcastChannel = undefined;
// 잠금 없음 → 탭 안 큐(기기마다 모듈 사본 하나라 충분)
Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true, writable: true });
g.window = { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };

// 서버 저장: JSON 왕복(NaN · undefined가 null로 바뀜)
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// 가짜 Supabase 서버: 사용자 · 행(소유자) · 보낸 메일 · 발급 토큰 · PKCE code. fail로 요청 실패 주입(throw = 네트워크 끊김)
function server() {
  const users = new Map<string, User>();
  const rows = new Map<string, { owner: string; row: Row }>();
  const mail: Mail[] = [];
  const fail = { updateUser: false, otp: false, del: false, select: false };
  // 발급한 토큰 → 사용자. 폐기(signOut)하면 지움
  const access = new Map<string, string>();
  const refresh = new Map<string, string>();
  // code → 사용자 · challenge(= verifier, 가짜라 해시 생략) · 사용 여부
  const codes = new Map<string, { uid: string; challenge: string; used: boolean }>();
  let seq = 0;
  const newUser = (patch: Partial<User>): User => {
    const u = { id: `u${++seq}`, email: null, anon: true, pending: null, ...patch };
    users.set(u.id, u);
    return u;
  };
  const issue = (uid: string) => {
    const n = ++seq;
    const t = { access_token: `h.${Buffer.from(JSON.stringify({ sub: uid, n })).toString("base64url")}.s`, refresh_token: `r-${uid}-${n}` };
    access.set(t.access_token, uid);
    refresh.set(t.refresh_token, uid);
    return t;
  };
  const byEmail = (e: string) => [...users.values()].find((u) => u.email === e);
  // 메일 링크 열기 = 서버 확인(이메일 변경 확정) + code 발급 → 돌아갈 주소(redirect?sb_flow_id=…&code=…)
  const open = (m: Mail) => {
    const u = users.get(m.uid)!;
    if (m.kind === "confirm") {
      u.email = u.pending;
      u.pending = null;
      u.anon = false;
    }
    const code = `c${++seq}`;
    codes.set(code, { uid: u.id, challenge: m.challenge, used: false });
    return `${m.redirect}${m.redirect.includes("?") ? "&" : "?"}sb_flow_id=${m.flow}&code=${code}`;
  };
  return { users, rows, mail, fail, access, refresh, codes, newUser, issue, byEmail, open, owned: (uid: string) => [...rows.values()].filter((r) => r.owner === uid).map((r) => r.row.id).sort() };
}
type Server = ReturnType<typeof server>;

// 기기 하나의 Supabase 클라이언트(세션 · PKCE verifier 저장소는 기기마다)
function deviceClient(srv: Server) {
  let tokens: { access_token: string; refresh_token: string } | null = null;
  const verifiers = new Map<string, string>();
  // 다음 getSession을 { session: null, error }로 끝낼 횟수(만료 토큰 갱신 실패 흉내)
  const inject = { getSessionError: 0 };
  const uid = () => (tokens ? (srv.access.get(tokens.access_token) ?? null) : null);
  const pub = (u: User) => ({ id: u.id, email: u.email, new_email: u.pending, is_anonymous: u.anon });
  const session = () => (tokens && uid() ? { ...tokens, user: pub(srv.users.get(uid()!)!) } : null);
  const req = <T,>(p: Promise<T>) => Object.assign(p, { abortSignal: () => p });
  // PKCE 시작: verifier를 이 기기에 남기고 메일에는 challenge만
  const flow = () => {
    const f = `flow${verifiers.size + 1}x${Math.random().toString(36).slice(2, 10)}`;
    const v = `v-${Math.random().toString(36).slice(2)}`;
    verifiers.set(f, v);
    return { flow: f, challenge: v };
  };
  const sb = {
    auth: {
      getSession: async () => {
        if (inject.getSessionError > 0) {
          inject.getSessionError--;
          return { data: { session: null }, error: { code: "unexpected_failure", status: 0, message: "Failed to fetch" } };
        }
        return { data: { session: session() }, error: null };
      },
      getUser: async () => ({ data: { user: uid() ? pub(srv.users.get(uid()!)!) : null }, error: null }),
      signInAnonymously: async () => {
        tokens = srv.issue(srv.newUser({}).id);
        return { data: { user: session()!.user, session: session() }, error: null };
      },
      updateUser: async ({ email }: { email: string }, opts: { emailRedirectTo: string }) => {
        if (srv.fail.updateUser) throw new TypeError("Failed to fetch");
        const other = srv.byEmail(email);
        if (other && other.id !== uid()) return { data: { user: null }, error: { code: "email_exists", status: 422, message: "A user with this email address has already been registered" } };
        srv.users.get(uid()!)!.pending = email;
        srv.mail.push({ kind: "confirm", email, uid: uid()!, redirect: opts.emailRedirectTo, ...flow() });
        return { data: { user: pub(srv.users.get(uid()!)!) }, error: null };
      },
      signInWithOtp: async ({ email, options }: { email: string; options: { shouldCreateUser: boolean; emailRedirectTo: string } }) => {
        if (srv.fail.otp) return { data: {}, error: { code: "over_email_send_rate_limit", status: 429, message: "rate" } };
        let u = srv.byEmail(email);
        if (!u) {
          if (!options.shouldCreateUser) return { data: {}, error: { code: "otp_disabled", status: 422, message: "Signups not allowed for otp" } };
          u = srv.newUser({ email, anon: false });
        }
        srv.mail.push({ kind: "login", email, uid: u.id, redirect: options.emailRedirectTo, ...flow() });
        return { data: {}, error: null };
      },
      // 이 기기 verifier가 있어야 교환(auth-js _exchangeCodeForSession: 없으면 pkce_code_verifier_not_found, 요청 전 실패)
      exchangeCodeForSession: async (code: string, opts?: { flowId?: string }) => {
        const v = opts?.flowId ? verifiers.get(opts.flowId) : undefined;
        if (!v) return { data: { session: null, user: null }, error: { code: "pkce_code_verifier_not_found", status: 400, message: "PKCE code verifier not found in storage" } };
        verifiers.delete(opts!.flowId!);
        const c = srv.codes.get(code);
        if (!c || c.used) return { data: { session: null, user: null }, error: { code: "flow_state_not_found", status: 404, message: "invalid flow state" } };
        if (c.challenge !== v) return { data: { session: null, user: null }, error: { code: "bad_code_verifier", status: 400, message: "code challenge does not match" } };
        c.used = true;
        tokens = srv.issue(c.uid);
        return { data: { session: session(), user: session()!.user }, error: null };
      },
      // 서버가 발급했고 폐기하지 않은 토큰 쌍만 통과(조각 토큰 위조 · 남의 토큰 섞기 거부)
      setSession: async (t: { access_token: string; refresh_token: string }) => {
        const a = srv.access.get(t.access_token);
        if (!a || srv.refresh.get(t.refresh_token) !== a || !srv.users.has(a)) return { data: { session: null, user: null }, error: { code: "bad_jwt", status: 403, message: "invalid JWT" } };
        tokens = { ...t };
        return { data: { session: session(), user: session()!.user }, error: null };
      },
      signOut: async () => {
        if (tokens) {
          srv.access.delete(tokens.access_token);
          srv.refresh.delete(tokens.refresh_token);
        }
        tokens = null;
        return { error: null };
      },
    },
    from: () => ({
      // RLS 흉내: 다른 사람 행과 id가 겹치면 문 전체 거부(42501)
      upsert: (r: Row[]) =>
        req(
          (async () => {
            const me = uid();
            if (!me) return { error: { code: "42501", message: "rls" } };
            if (r.some((x) => srv.rows.has(x.id) && srv.rows.get(x.id)!.owner !== me)) return { error: { code: "42501", message: "new row violates row-level security policy" } };
            for (const x of r) srv.rows.set(x.id, { owner: me, row: json(x) });
            return { error: null };
          })(),
        ),
      delete: () => ({
        in: (_c: string, ids: string[]) =>
          req(
            (async () => {
              if (srv.fail.del) throw new TypeError("Failed to fetch");
              for (const id of ids) if (srv.rows.get(id)?.owner === uid()) srv.rows.delete(id);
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
                const mine = [...srv.rows.values()].filter((x) => x.owner === uid()).map((x) => json(x.row));
                mine.sort((x, y) => (x.created_at < y.created_at ? 1 : -1));
                return { data: mine.slice(a, b + 1), error: null };
              })(),
            ),
        };
        return q;
      },
    }),
  };
  // 세션 잃기(브라우저 저장소의 세션만 사라짐, 서버 토큰은 그대로)
  const lose = () => {
    tokens = null;
  };
  return { sb, uid, inject, lose };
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
const NOT_THIS_DEVICE = "이 브라우저에서 요청한 메일 링크가 아니라 연결하지 않았습니다. 이 기기에서 메일을 다시 받아 주세요.";
const settle = () => new Promise((r) => setTimeout(r, 20));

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

// 다른 기기 B를 같은 계정에 연결(로그인 메일 → 확인 질문 → 합치기)
async function joinB(srv: Server, B: Awaited<ReturnType<typeof device>>) {
  assert.deepEqual(await B.m.requestLink("me@example.com", RETURN), { ok: true, sent: "login" });
  const ask = await B.m.finishLink(srv.open(srv.mail.at(-1)!))!;
  assert.equal(ask.ok, "ask");
  const done = await B.m.confirmLink();
  assert.equal(done.ok, true);
  return done;
}

test("처음 연결: 확인 메일 → 확인 전 상태(anon + 대기 이메일) → 링크 열면 같은 사용자 id가 정식 계정(행 이동 없음, 확인 질문 없음)", async () => {
  const srv = server();
  const { A, anonId } = await linkedA(srv);
  assert.equal(A.uid(), anonId);
  assert.deepEqual(await A.m.accountState(), { kind: "linked", email: "me@example.com" });
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02"]);
  assert.equal(srv.mail[0].redirect, RETURN);
});

test("다른 기기 로그인: 이미 쓰는 이메일 → 로그인 메일, 링크 열면 확인 질문(이메일 · 건수) → 합치기 뒤에만 익명 기록을 계정에 합치고 계정 기록을 받아 옴(지운 기록은 안 살아남)", async () => {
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
  await settle();
  srv.fail.del = false;
  assert.deepEqual(srv.owned(bAnon), ["b-03", "b-05"]);
  // b-04: 아직 올리지 않은 기록
  await B.m.upsertLocal(rec("b-04"));

  assert.deepEqual(await B.m.requestLink("me@example.com", RETURN), { ok: true, sent: "login" });
  const ask = await B.m.finishLink(srv.open(srv.mail.at(-1)!))!;
  assert.deepEqual(ask, { ok: "ask", email: "me@example.com", count: 2 });
  // 확인 전: 세션 · 기기 · 클라우드 그대로
  assert.equal(B.uid(), bAnon);
  assert.deepEqual(srv.owned(bAnon), ["b-03", "b-05"]);
  assert.deepEqual(B.ids(), ["b-03", "b-04"]);
  const done = await B.m.confirmLink();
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

test("합치기 실패(익명 행 삭제 중 네트워크 끊김): 세션은 익명 그대로, 기기 기록 유지 · local, 다음 동기화가 익명 계정에 다시 올림. 같은 링크 재사용은 거부, 확인 대기에서 다시 합치기는 성공", async () => {
  const srv = server();
  const { anonId } = await linkedA(srv);
  const B = await device(srv);
  await B.m.upsertLocal(rec("b-03"));
  assert.equal((await B.m.syncCloud()).ok, true);
  const bAnon = B.uid()!;
  await B.m.requestLink("me@example.com", RETURN);
  const url = srv.open(srv.mail.at(-1)!);
  assert.equal((await B.m.finishLink(url)!).ok, "ask");
  // 익명 행 삭제에서 끊김
  srv.fail.del = true;
  const done = await B.m.confirmLink();
  srv.fail.del = false;
  assert.equal(done.ok, false);
  assert.equal(B.uid(), bAnon);
  assert.deepEqual(B.ids(), ["b-03"]);
  assert.equal(B.m.recordsSnapshot()[0].cloud, "local");
  assert.equal((await B.m.syncCloud()).ok, true);
  assert.deepEqual(srv.owned(bAnon), ["b-03"]);
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02"]);
  // 교체한 단언(옛: 같은 조각 재사용 성공). PKCE code는 한 번만 교환되므로 같은 링크는 거부되고 세션 · 행 그대로
  const again = await B.m.finishLink(url)!;
  assert.equal(again.ok, false);
  assert.equal(B.uid(), bAnon);
  // 확인 대기는 남아 있어 다시 합치기 가능
  const retry = await B.m.confirmLink();
  assert.equal(retry.ok, true);
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02", "b-03"]);
  assert.deepEqual(srv.owned(bAnon), []);
});

test("받아 오기 실패로 합치기를 멈추면 세션 · 기록 그대로(익명 행도 지우지 않음)", async () => {
  const srv = server();
  await linkedA(srv);
  const B = await device(srv);
  await B.m.upsertLocal(rec("b-03"));
  await B.m.syncCloud();
  const bAnon = B.uid()!;
  await B.m.requestLink("me@example.com", RETURN);
  assert.equal((await B.m.finishLink(srv.open(srv.mail.at(-1)!))!).ok, "ask");
  srv.fail.select = true;
  const done = await B.m.confirmLink();
  srv.fail.select = false;
  assert.equal(done.ok, false);
  assert.equal(B.uid(), bAnon);
  assert.deepEqual(srv.owned(bAnon), ["b-03"]);
  assert.deepEqual(B.ids(), ["b-03"]);
});

test("요청 실패 경로: 잘못된 이메일 · 네트워크 끊김 · 메일 제한은 reject 없이 사유로 끝남, 링크 오류 주소도 사유, 할 일 없는 주소는 null", async () => {
  const srv = server();
  const A = await device(srv);
  await A.m.upsertLocal(rec("a-01"));
  await A.m.syncCloud();
  assert.deepEqual(await A.m.requestLink("not-an-email", RETURN), { ok: false, reason: "이메일 주소를 확인해 주세요." });
  srv.fail.updateUser = true;
  assert.deepEqual(await A.m.requestLink("me@example.com", RETURN), { ok: false, reason: "네트워크 문제로 메일을 보내지 못했습니다." });
  srv.fail.updateUser = false;
  // 이미 쓰는 이메일 + 로그인 메일 제한
  srv.newUser({ email: "taken@example.com", anon: false });
  srv.fail.otp = true;
  assert.deepEqual(await A.m.requestLink("taken@example.com", RETURN), { ok: false, reason: "메일을 너무 자주 요청했습니다. 잠시 뒤 다시 시도해 주세요." });
  srv.fail.otp = false;
  const expired = { ok: false, reason: "만료됐거나 이미 사용한 메일 링크라 쓸 수 없습니다. 메일을 다시 받아 주세요." };
  assert.deepEqual(await A.m.finishLink(`${RETURN}#error=access_denied&error_code=otp_expired&error_description=x`), expired);
  assert.deepEqual(await A.m.finishLink(`${RETURN}?error=access_denied&error_code=otp_expired&error_description=x`), expired);
  assert.equal(A.m.finishLink(`${RETURN}#records`), null);
  assert.equal(A.m.finishLink(""), null);
});

test("정식 계정 기기는 다른 계정으로 바꾸지 않음(그 계정 행을 지우지 않게)", async () => {
  const srv = server();
  const { A, anonId } = await linkedA(srv);
  const other = srv.newUser({ email: "other@example.com", anon: false });
  assert.equal((await A.m.requestLink("other@example.com", RETURN)).ok, false);
  const t = srv.issue(other.id);
  const done = await A.m.finishLink(`${RETURN}#access_token=${t.access_token}&refresh_token=${t.refresh_token}`)!;
  assert.equal(done.ok, false);
  assert.equal(A.uid(), anonId);
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02"]);
});

test("세션 없는 기기: 로그인 메일(없으면 만듦) → 링크 열면 확인 질문 → 합치기 뒤 이 기기 기록(local · 세션 잃기 전 saved 모두)을 올리고 계정 기록을 받음", async () => {
  const srv = server();
  const { anonId } = await linkedA(srv);
  const C = await device(srv);
  await C.m.upsertLocal(rec("c-06"));
  assert.equal(C.uid(), null);
  assert.deepEqual(await C.m.requestLink("me@example.com", RETURN), { ok: true, sent: "login" });
  const ask = await C.m.finishLink(srv.open(srv.mail.at(-1)!))!;
  assert.deepEqual(ask, { ok: "ask", email: "me@example.com", count: 1 });
  // 확인 전에는 계정 세션으로 바꾸지 않음(기기 계정 = 되돌린 익명 세션)
  assert.notEqual(C.uid(), anonId);
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02"]);
  const done = await C.m.confirmLink();
  assert.equal(done.ok, true);
  assert.equal(C.uid(), anonId);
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

// ---------- A1: 요청과 묶이지 않은 링크 · 토큰 거부(PKCE), 확인 뒤에만 합치기 ----------

// 피해자 기기 V: 익명, saved 기록 2개(하나는 선수 이름)
async function victim(srv: Server) {
  const V = await device(srv);
  await V.m.upsertLocal(rec("v-01", { label: "홍길동" }));
  await V.m.upsertLocal(rec("v-02"));
  assert.equal((await V.m.syncCloud()).ok, true);
  return { V, vAnon: V.uid()! };
}

test("A1 재현: 이 기기가 요청하지 않은 링크 · 토큰으로는 계정이 바뀌지 않고 익명 계정 행도 그대로", async () => {
  const srv = server();
  const attacker = srv.newUser({ email: "evil@example.com", anon: false });
  const { V, vAnon } = await victim(srv);
  // ① 서버가 진짜 발급한 공격자 토큰을 주소 조각으로(조각 토큰 방식은 받지 않음)
  const t = srv.issue(attacker.id);
  assert.deepEqual(await V.m.finishLink(`${RETURN}#access_token=${t.access_token}&refresh_token=${t.refresh_token}&type=magiclink`), { ok: false, reason: NOT_THIS_DEVICE });
  // ② 공격자가 자기 기기에서 요청한 로그인 링크(code)를 피해자가 엶: 이 기기에 verifier가 없어 교환 거부
  const E = await device(srv);
  assert.deepEqual(await E.m.requestLink("evil@example.com", RETURN), { ok: true, sent: "login" });
  assert.deepEqual(await V.m.finishLink(srv.open(srv.mail.at(-1)!)), { ok: false, reason: NOT_THIS_DEVICE });
  // ③ 존재하지 않는 사용자 토큰(서버 미발급): 검증 전에 아무것도 지우지 않음(A1b)
  assert.equal((await V.m.finishLink(`${RETURN}#access_token=h.x.s&refresh_token=r`)!).ok, false);
  assert.equal(V.uid(), vAnon);
  assert.deepEqual(srv.owned(vAnon), ["v-01", "v-02"]);
  assert.deepEqual(srv.owned(attacker.id), []);
  assert.deepEqual(V.ids(), ["v-01", "v-02"]);
});

test("A1 변형: 공격자 익명 계정에서 피해자 이메일로 updateUser → 피해자가 확인 링크를 열어도 이 기기 계정 · 기록은 그대로(서버 쪽 이메일 확정은 막지 못함)", async () => {
  const srv = server();
  const { V, vAnon } = await victim(srv);
  const E = await device(srv);
  await E.m.upsertLocal(rec("e-09"));
  assert.equal((await E.m.syncCloud()).ok, true);
  const eAnon = E.uid()!;
  assert.deepEqual(await E.m.requestLink("victim@example.com", RETURN), { ok: true, sent: "confirm" });
  // 피해자가 받은 확인 메일 링크를 자기 기기에서 엶
  assert.deepEqual(await V.m.finishLink(srv.open(srv.mail.at(-1)!)), { ok: false, reason: NOT_THIS_DEVICE });
  assert.equal(V.uid(), vAnon);
  assert.deepEqual(srv.owned(vAnon), ["v-01", "v-02"]);
  assert.deepEqual(srv.owned(eAnon), ["e-09"]);
  // 남는 위험(클라이언트로 막을 수 없음): 서버는 링크를 연 순간 이메일 변경을 확정해, 그 이메일 계정 = 공격자가 만든 계정
  assert.equal(srv.byEmail("victim@example.com")?.id, eAnon);
});

test("A1: 교환한 계정이 익명이면 거부하고 원래 세션 유지", async () => {
  const srv = server();
  const { V, vAnon } = await victim(srv);
  const target = srv.newUser({ email: "x@example.com", anon: false });
  assert.deepEqual(await V.m.requestLink("x@example.com", RETURN), { ok: true, sent: "login" });
  // 링크를 열기 전에 대상 계정이 익명 상태(가짜 서버 조작)
  target.anon = true;
  const r = await V.m.finishLink(srv.open(srv.mail.at(-1)!))!;
  assert.equal(r.ok, false);
  assert.equal(V.uid(), vAnon);
  assert.deepEqual(srv.owned(vAnon), ["v-01", "v-02"]);
});

test("A1: 확인 질문에서 합치지 않기 → 세션 · 기기 · 클라우드 그대로, 이후 확인 호출도 합치지 않음", async () => {
  const srv = server();
  const { anonId } = await linkedA(srv);
  const { V, vAnon } = await victim(srv);
  await V.m.requestLink("me@example.com", RETURN);
  assert.equal((await V.m.finishLink(srv.open(srv.mail.at(-1)!))!).ok, "ask");
  V.m.cancelLink();
  assert.equal((await V.m.confirmLink()).ok, false);
  assert.equal(V.uid(), vAnon);
  assert.deepEqual(srv.owned(vAnon), ["v-01", "v-02"]);
  assert.deepEqual(srv.owned(anonId), ["a-01", "a-02"]);
  assert.deepEqual(V.ids(), ["v-01", "v-02"]);
  assert.equal((await V.m.syncCloud()).ok, true);
  assert.deepEqual(srv.owned(vAnon), ["v-01", "v-02"]);
});

// ---------- A3: getSession { session: null, error } ----------

test("A3 재현: 링크 처리 중 getSession이 오류를 돌려주면 실패로 끝내고 세션 · 행 그대로, code는 남아 다시 열면 확인 질문", async () => {
  const srv = server();
  await linkedA(srv);
  const B = await device(srv);
  await B.m.upsertLocal(rec("b-03"));
  assert.equal((await B.m.syncCloud()).ok, true);
  const bAnon = B.uid()!;
  await B.m.requestLink("me@example.com", RETURN);
  const url = srv.open(srv.mail.at(-1)!);
  B.inject.getSessionError = 1;
  const done = await B.m.finishLink(url)!;
  assert.deepEqual(done, { ok: false, reason: "로그인 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요." });
  assert.equal(B.uid(), bAnon);
  assert.deepEqual(srv.owned(bAnon), ["b-03"]);
  assert.equal((await B.m.finishLink(url)!).ok, "ask");
});

test("A3: 저장 · 동기화 중 getSession 오류는 세션 없음으로 읽지 않음(새 익명 계정을 만들지 않음)", async () => {
  const srv = server();
  const A = await device(srv);
  await A.m.upsertLocal(rec("a-01"));
  assert.equal((await A.m.syncCloud()).ok, true);
  const anon = A.uid()!;
  const users = srv.users.size;
  const s = await A.m.upsertLocal(rec("a-02"));
  A.inject.getSessionError = 1;
  assert.deepEqual(await A.m.saveCloud(s), { ok: false, reason: "로그인 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요." });
  A.inject.getSessionError = 1;
  assert.equal((await A.m.syncCloud()).ok, false);
  assert.equal(srv.users.size, users);
  assert.equal(A.uid(), anon);
  assert.equal((await A.m.syncCloud()).ok, true);
  assert.deepEqual(srv.owned(anon), ["a-01", "a-02"]);
});

// ---------- A2: 같은 계정 여러 기기 삭제 전파 ----------

test("A2a 재현: A가 지운 기록은 B 동기화 뒤 B에서도 사라지고, B가 고칠 수 없어 A에 되살아나지 않음", async () => {
  const srv = server();
  const { A, anonId } = await linkedA(srv);
  const B = await device(srv);
  await B.m.upsertLocal(rec("b-03"));
  await joinB(srv, B);
  assert.deepEqual(B.ids(), ["a-01", "a-02", "b-03"]);
  await A.m.removeRecord("a-01");
  await settle();
  assert.deepEqual(srv.owned(anonId), ["a-02", "b-03"]);
  assert.equal((await B.m.syncCloud()).ok, true);
  assert.deepEqual(B.ids(), ["a-02", "b-03"]);
  // B에서 남은 기록을 고쳐도 a-01은 돌아오지 않음
  await B.m.upsertLocal({ ...B.m.recordsSnapshot().find((r) => r.id === "a-02")!, note: "메모" });
  assert.equal((await B.m.syncCloud()).ok, true);
  assert.equal((await A.m.syncCloud()).ok, true);
  assert.deepEqual(A.ids(), ["a-02", "b-03"]);
  assert.deepEqual(srv.owned(anonId), ["a-02", "b-03"]);
});

test("A2b 재현: B가 세션을 잃고 익명이 된 뒤 다시 연결해도 A가 지운 기록이 클라우드에 되살아나지 않음. 익명 동안에도 옛 계정 기록은 지우지 않음", async () => {
  const srv = server();
  const { A, anonId } = await linkedA(srv);
  const B = await device(srv);
  await B.m.upsertLocal(rec("b-03"));
  await joinB(srv, B);
  B.lose();
  await A.m.removeRecord("a-01");
  await settle();
  // B: 새 기록 저장 → 새 익명 계정. 동기화해도 계정 소유 기록(a-01 포함)은 지우지 않음(소유 계정이 달라 판단 불가)
  await B.m.upsertLocal(rec("b-04"));
  assert.equal((await B.m.syncCloud()).ok, true);
  const bAnon2 = B.uid()!;
  assert.notEqual(bAnon2, anonId);
  assert.deepEqual(B.ids(), ["a-01", "a-02", "b-03", "b-04"]);
  // 다시 연결
  await joinB(srv, B);
  assert.equal(B.uid(), anonId);
  assert.deepEqual(srv.owned(anonId), ["a-02", "b-03", "b-04"]);
  assert.deepEqual(B.ids(), ["a-02", "b-03", "b-04"]);
  assert.deepEqual(srv.owned(bAnon2), []);
});

test("A2: 받아 오기가 중간에 실패하면 지우지 않음", async () => {
  const srv = server();
  const { A } = await linkedA(srv);
  const B = await device(srv);
  await joinB(srv, B);
  await A.m.removeRecord("a-01");
  await settle();
  srv.fail.select = true;
  assert.equal((await B.m.syncCloud()).ok, false);
  srv.fail.select = false;
  assert.deepEqual(B.ids(), ["a-01", "a-02"]);
});

// ---------- A5: NaN → null 왕복 ----------

test("A5 재현: 골반 45°를 못 찾은(NaN) 영상 기록이 동기화(JSON 왕복) 뒤에도 착지 → 골반 추세에서 빠짐", async () => {
  const srv = server();
  const A = await device(srv);
  const metrics = { footMs: -150, turnMs: { pelvis: NaN, torso: -60 } } as unknown as SessionRecord["metrics"];
  await A.m.upsertLocal(rec("v-01", { source: "video", metrics }));
  const P = metricOf("swing", "footToPelvis")!;
  assert.deepEqual(trendSessions(A.m.recordsSnapshot(), P), []);
  assert.equal((await A.m.syncCloud()).ok, true);
  assert.equal(A.m.recordsSnapshot()[0].metrics!.turnMs.pelvis, null);
  assert.deepEqual(trendSessions(A.m.recordsSnapshot(), P), []);
});
