// 재생 위치(프레임) 저장소. 3D 장면은 ref.current를 매 프레임 직접 읽고,
// 화면 표시(시각 · 회전 속도 그래프 재생선 · 스크러버)는 subscribe로 필요한 부품만 다시 그림(재생 중 화면 전체 리렌더 방지)

export type Clock = {
  // 소수 프레임(재생 중 배속 누적값)
  ref: { current: number };
  frame: () => number;
  set: (f: number) => void;
  subscribe: (cb: () => void) => () => void;
};

export function createClock(initial: number): Clock {
  const ref = { current: initial };
  const subs = new Set<() => void>();
  return {
    ref,
    frame: () => Math.round(ref.current),
    set(f) {
      ref.current = f;
      for (const s of subs) s();
    },
    subscribe(cb) {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
  };
}

// 정렬된 시각 배열(ms)에서 가장 가까운 칸. 이분 탐색
export function nearestIndex(ms: ArrayLike<number>, v: number): number {
  const n = ms.length;
  if (!n) return -1;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ms[mid] <= v) lo = mid;
    else hi = mid;
  }
  return Math.abs(ms[hi] - v) < Math.abs(ms[lo] - v) ? hi : lo;
}
