// 스윙 궤도 관의 고리별 속력 비율(0~1). components/SwingPath.tsx가 색으로 씀
// TubeGeometry 고리 i는 호 길이 등간격 위치(getPointAt(i / segs))라서 프레임 순번과 다름
// → 고리 i의 곡선 매개변수(getUtoTmapping)로 점 번호를 구해 그 자리 속력을 보간
// 속력 = 이웃 점 거리 ÷ 실제 프레임 간격(Δframe / hz). 결측 프레임을 건너뛴 구간도 맞게 나눔
// Node 시험(scripts/swingpath.test.ts)에서 바로 읽도록 실행 시점 상대 import 없음(three만 씀)

import { CatmullRomCurve3, Vector3 } from "three";

export type PathSample = { frame: number; p: [number, number, number] };

export function pathSpeedRatios(samples: PathSample[], hz: number): { curve: CatmullRomCurve3; segs: number; ratio: number[] } | null {
  if (samples.length < 4) return null;
  const pts = samples.map((s) => new Vector3(...s.p));
  // 점 i 속력 = 점 i-1 → i 구간 평균 속력. 첫 점은 둘째 점 값
  const speed = pts.map((p, i) => (i === 0 ? 0 : (p.distanceTo(pts[i - 1]) * hz) / Math.max(1, samples[i].frame - samples[i - 1].frame)));
  speed[0] = speed[1];
  const max = Math.max(...speed) || 1;
  const curve = new CatmullRomCurve3(pts);
  const segs = pts.length - 1;
  const n = pts.length;
  const length = curve.getLength();
  const ratio: number[] = [];
  for (let i = 0; i <= segs; i++) {
    // 고리 i의 호 길이 위치(u = i / segs, 거리 = u × 전체 길이) → 매개변수 t
    // 열린 CatmullRom 곡선: 매개변수 t → 점 번호 t × (n − 1)
    const u = i / segs;
    const k = Math.min(n - 1, Math.max(0, curve.getUtoTmapping(u, u * length) * (n - 1)));
    const lo = Math.floor(k);
    const hi = Math.min(n - 1, lo + 1);
    ratio.push((speed[lo] + (speed[hi] - speed[lo]) * (k - lo)) / max);
  }
  return { curve, segs, ratio };
}
