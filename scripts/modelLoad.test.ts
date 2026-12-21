import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTrial, type TrialHeader } from "../lib/trial.ts";

const base = new URL("../public/samples/pitch/pitch-1031_2", import.meta.url);
const sample = JSON.parse(readFileSync(new URL(base.href + ".json"), "utf8")) as TrialHeader;
const bytes = readFileSync(new URL(base.href + ".bin"));
const id = "pitch-retry";

test("일시적 오류는 같은 기록으로 재시도하고, 필수 관절 전체 결측과 기록 불일치는 구분한다", async t => {
  const original = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.invalid";
  t.after(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = original;
  });
  const data = new Float32Array(Uint8Array.from(bytes).buffer);
  const header = { ...sample, id };
  let attempts = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.ok(url.includes("/pitch/" + id + "."));
    if (url.endsWith(".json")) {
      if (++attempts === 1) throw new TypeError("offline");
      return Response.json(header);
    }
    return new Response(data.buffer);
  });
  assert.equal((await loadTrial(id)).source, "storage");
  assert.equal(attempts, 2);
  const start = header.columns.indexOf(header.joints.thorax_prox + "_x");
  for (let i = start; i < data.length; i += header.columns.length) data[i] = NaN;
  await assert.rejects(loadTrial(id), /위치 정보가 부족/);
  header.id = sample.id;
  await assert.rejects(loadTrial(id), /기록 정보와 맞지/);
});

test("로컬 동작 파일은 개발 환경에서 일치하는 공개 기록 경로만 허용한다", async t => {
  const { GET } = await import("../app/api/local-trials/[motion]/[file]/route.ts");
  const env: NodeJS.ProcessEnv = process.env;
  const original = env.NODE_ENV;
  t.after(() => {
    if (original === undefined) Reflect.deleteProperty(env, "NODE_ENV");
    else Object.assign(env, { NODE_ENV: original });
  });
  const get = (motion: string, file: string) =>
    GET(new Request("http://localhost/"), { params: Promise.resolve({ motion, file }) });
  Object.assign(env, { NODE_ENV: "production" });
  assert.equal((await get("pitch", "pitch-2999_4.json")).status, 404);
  Object.assign(env, { NODE_ENV: "development" });
  for (const file of ["../pitch-2999_4.bin", "swing-103_1.json", "pitch-2999_4.csv"]) {
    assert.equal((await get("pitch", file)).status, 404);
  }
  if (process.env.MODEL_AUDIT_DIR) {
    for (const file of ["pitch-2999_4.json", "pitch-2999_4.bin"]) {
      const result = await get("pitch", file);
      assert.equal(result.status, 200);
      assert.equal(result.headers.get("Cache-Control"), "no-store");
    }
  }
});
