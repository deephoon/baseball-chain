"use client";

// 속도 단위 훅과 속도 표시. 전역 단위(km/h · mph, 헤더 스위치 · U 키)를 따라 바뀜. 서버 렌더는 km/h
// 값은 km/h로 넘김. 소수 1자리 + 단위

import { useSyncExternalStore } from "react";
import { formatSpeed, subscribeUnit, unitServerSnapshot, unitSnapshot, type SpeedUnit } from "@/lib/units";

export function useSpeedUnit(): SpeedUnit {
  return useSyncExternalStore(subscribeUnit, unitSnapshot, unitServerSnapshot);
}

export function Speed({ kmh, withUnit = true }: { kmh: number | null | undefined; withUnit?: boolean }) {
  const unit = useSpeedUnit();
  return <>{formatSpeed(kmh, unit, withUnit)}</>;
}
