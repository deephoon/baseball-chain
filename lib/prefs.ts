// 빠른 기록 설정(역할·손·상황·구종). 이 기기 localStorage에만 저장, 화면끼리 공유
// useSyncExternalStore용 구독·사본. 같은 문자열이면 같은 객체를 돌려줌

import type { PitchContext } from "./session";

export type Role = "batter" | "pitcher";
export type LogPrefs = {
  role: Role;
  side: "L" | "R"; // 타자: 타석 방향, 투수: 던지는 손
  setting: NonNullable<PitchContext["setting"]>;
  pitchType: NonNullable<PitchContext["pitchType"]>;
};

const KEY = "bc.logPrefs.v1";
export const DEFAULT_PREFS: LogPrefs = { role: "batter", side: "R", setting: "live", pitchType: "fastball" };

let raw: string | null = null;
let cached: LogPrefs = DEFAULT_PREFS;
const listeners = new Set<() => void>();

export function prefsSnapshot(): LogPrefs {
  let now: string | null = null;
  try {
    now = window.localStorage.getItem(KEY);
  } catch {
    return cached;
  }
  if (now !== raw) {
    raw = now;
    try {
      cached = { ...DEFAULT_PREFS, ...(now ? (JSON.parse(now) as Partial<LogPrefs>) : {}) };
    } catch {
      cached = DEFAULT_PREFS;
    }
  }
  return cached;
}

export function prefsServerSnapshot(): LogPrefs {
  return DEFAULT_PREFS;
}

// 다른 탭의 변경(storage 이벤트, 이 탭의 setItem에는 안 옴). key null = 다른 탭의 localStorage.clear()
// 캐시는 prefsSnapshot이 저장된 문자열과 raw를 비교해 다시 읽으므로 알림만 보냄
function onStorage(e: StorageEvent) {
  if (e.key !== KEY && e.key !== null) return;
  for (const l of listeners) l();
}

// 첫 구독자가 생길 때 storage 이벤트를 붙이고, 마지막 구독자가 빠지면 뗌
export function subscribePrefs(cb: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

export function setPrefs(patch: Partial<LogPrefs>) {
  const next = { ...prefsSnapshot(), ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 저장 불가(사생활 보호 모드 · 용량 초과)면 이번 화면에서만 유지
    // raw를 지금 저장된 문자열로 맞춰 둠. 다음 prefsSnapshot이 예전 값을 다시 읽어 덮지 않게 함
    cached = next;
    try {
      raw = window.localStorage.getItem(KEY);
    } catch {
      // 읽기도 막혔으면 prefsSnapshot이 cached를 그대로 돌려줌
    }
  }
  for (const l of listeners) l();
}
