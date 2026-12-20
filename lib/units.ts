// 속도 단위(km/h · mph) 전역 상태. 헤더 스위치와 U 키로 바꾸고 모든 화면이 같은 값을 읽음
// 값은 km/h 하나로 들고 표시할 때만 바꿈. 이 기기 localStorage에만 저장
// useSyncExternalStore용 구독 · 사본(훅은 components/Speed.tsx useSpeedUnit). 서버 사본은 항상 km/h(서버 렌더 중 브라우저 저장소 읽기 금지, R-07)

import { MPH_TO_KMH } from "./trial";

export type SpeedUnit = "kmh" | "mph";

const KEY = "bc.unit.v1";
const listeners = new Set<() => void>();
// 저장 실패(사생활 보호 모드 · 용량 초과) 때만 쓰는 이번 화면용 값
let memory: SpeedUnit | null = null;

const parse = (v: string | null): SpeedUnit | null => (v === "kmh" || v === "mph" ? v : null);

export function unitSnapshot(): SpeedUnit {
  if (memory) return memory;
  try {
    return parse(window.localStorage.getItem(KEY)) ?? "kmh";
  } catch {
    return "kmh";
  }
}

export function unitServerSnapshot(): SpeedUnit {
  return "kmh";
}

export function subscribeUnit(cb: () => void): () => void {
  listeners.add(cb);
  // 다른 탭에서 바꾼 값도 따라감
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function setUnit(unit: SpeedUnit) {
  try {
    window.localStorage.setItem(KEY, unit);
    memory = null;
  } catch {
    memory = unit;
  }
  for (const l of listeners) l();
}

export const KMH_TO_MPH = 1 / MPH_TO_KMH;

export const mphToKmh = (mph: number) => mph * MPH_TO_KMH;
export const kmhToMph = (kmh: number) => kmh * KMH_TO_MPH;
export const speedIn = (kmh: number, unit: SpeedUnit) => (unit === "kmh" ? kmh : kmhToMph(kmh));
export const unitLabel = (unit: SpeedUnit) => (unit === "kmh" ? "km/h" : "mph");

// 값 표시용 고정 소수 자리. 반올림해 0이 되는 0 아닌 값은 유효숫자 2자리("0.00" 대신 "0.00036"). 0이 아닌 값을 0으로 보이지 않게
// 화면 값 표시는 이 함수(또는 이걸 쓰는 lib/coach.ts formatValue)만 씀. toFixed 직접 사용은 SVG 좌표 · 축 눈금만(scripts/screens.test.ts)
export function fixedNum(v: number, digits: number): string {
  const s = v.toFixed(digits);
  return v !== 0 && Number(s) === 0 ? v.toPrecision(2) : s;
}

// 속도 표시: 소수 1자리 + 단위(앞 한 칸). 값 없으면 "—"
export function formatSpeed(kmh: number | null | undefined, unit: SpeedUnit, withUnit = true): string {
  if (kmh == null || !Number.isFinite(kmh)) return "—";
  const v = fixedNum(speedIn(kmh, unit), 1);
  return withUnit ? `${v} ${unitLabel(unit)}` : v;
}
