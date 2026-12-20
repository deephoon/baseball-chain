// lib/prefs.ts 시험. localStorage 쓰기가 막힌 브라우저에서 방금 바꾼 설정 유지(D11)
// 실행: node --test --experimental-strip-types --no-warnings scripts/prefs.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";

// 예전 값이 남아 있고 쓰기만 실패하는 저장소(용량 초과 · 사생활 보호 모드)
const stored = JSON.stringify({ role: "batter", side: "R", setting: "live", pitchType: "fastball" });
(globalThis as { window?: unknown }).window = {
  localStorage: {
    getItem: () => stored,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  },
};

const { prefsSnapshot, setPrefs } = await import("../lib/prefs.ts");

test("D11 setItem 실패 뒤에도 다음 prefsSnapshot이 방금 바꾼 값을 돌려줌", () => {
  assert.equal(prefsSnapshot().role, "batter");
  setPrefs({ role: "pitcher" });
  assert.equal(prefsSnapshot().role, "pitcher");
  assert.equal(prefsSnapshot().side, "R");
});
