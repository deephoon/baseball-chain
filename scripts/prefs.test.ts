// lib/prefs.ts 시험. localStorage 쓰기가 막힌 브라우저에서 방금 바꾼 설정 유지(D11)
// 실행: node --test --experimental-strip-types --no-warnings scripts/prefs.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";

// 예전 값이 남아 있고 쓰기만 실패하는 저장소(용량 초과 · 사생활 보호 모드)
// stored는 다른 탭이 바꾼 값 흉내용으로 바꿀 수 있음. storage 이벤트 구독자는 storageListeners에 모임
let stored = JSON.stringify({ role: "batter", side: "R", setting: "live", pitchType: "fastball" });
const storageListeners = new Set<(e: { key: string | null }) => void>();
(globalThis as { window?: unknown }).window = {
  localStorage: {
    getItem: () => stored,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  },
  addEventListener: (type: string, fn: (e: { key: string | null }) => void) => {
    if (type === "storage") storageListeners.add(fn);
  },
  removeEventListener: (type: string, fn: (e: { key: string | null }) => void) => {
    if (type === "storage") storageListeners.delete(fn);
  },
};

const { prefsSnapshot, setPrefs, subscribePrefs } = await import("../lib/prefs.ts");

test("D11 setItem 실패 뒤에도 다음 prefsSnapshot이 방금 바꾼 값을 돌려줌", () => {
  assert.equal(prefsSnapshot().role, "batter");
  setPrefs({ role: "pitcher" });
  assert.equal(prefsSnapshot().role, "pitcher");
  assert.equal(prefsSnapshot().side, "R");
});

test("H3 다른 탭에서 설정을 바꾸면(storage 이벤트) 이 탭 구독자가 알림을 받고 새 값을 읽음, 해제하면 구독도 빠짐", () => {
  let notified = 0;
  const off = subscribePrefs(() => notified++);
  console.log("H3 storage listeners:", storageListeners.size);
  assert.equal(storageListeners.size, 1);
  // 다른 키 변경은 알리지 않음
  for (const l of storageListeners) l({ key: "other.key" });
  assert.equal(notified, 0);
  stored = JSON.stringify({ role: "pitcher", side: "L", setting: "game", pitchType: "breaking" });
  for (const l of storageListeners) l({ key: "bc.logPrefs.v1" });
  console.log("H3 notified =", notified);
  assert.equal(notified, 1);
  assert.deepEqual(prefsSnapshot(), { role: "pitcher", side: "L", setting: "game", pitchType: "breaking" });
  // 다른 탭의 localStorage.clear()(key null)도 알림
  for (const l of storageListeners) l({ key: null });
  assert.equal(notified, 2);
  off();
  assert.equal(storageListeners.size, 0);
});
