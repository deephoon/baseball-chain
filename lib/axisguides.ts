// 3D 골반선 · 머리 안내선의 자리 계산. components/AxisGuides.tsx가 매 프레임 호출
// Node 시험(scripts/axis.test.ts)에서 바로 읽도록 three만 씀

import { CatmullRomCurve3, TubeGeometry, Vector3, type Object3D } from "three";
import type { AxisResult } from "./axis";

// 고관절 바깥으로 늘리는 길이(m). 몸통 옆으로 선 끝이 보이게 함
const EXTEND = 0.16;
// 수평 점선은 더 길게. 기울기가 작으면 실선과 거의 겹쳐 양 끝으로만 구분됨
const LEVEL_EXTEND = 0.32;
const UP = new Vector3(0, 1, 0);

const a = new Vector3();
const b = new Vector3();
const dir = new Vector3();

// 골반 실선과 수평 점선을 그 프레임 자리에 놓음(둘 다 y축 방향 길이 1짜리 물체). 결측 프레임이면 숨김
export function placeHip(axis: AxisResult, f: number, line: Object3D, level: Object3D) {
  a.fromArray(axis.lead, f * 3);
  b.fromArray(axis.rear, f * 3);
  const length = dir.subVectors(a, b).length();
  line.visible = level.visible = length > 0;
  if (!line.visible) return;
  line.position.addVectors(a, b).multiplyScalar(0.5);
  line.quaternion.setFromUnitVectors(UP, dir.divideScalar(length));
  line.scale.set(1, length + EXTEND * 2, 1);
  dir.y = 0;
  // 골반선이 수직에 가까우면 수평 방향을 정할 수 없음
  level.visible = dir.length() > 1e-3;
  if (!level.visible) return;
  level.position.copy(line.position);
  level.quaternion.setFromUnitVectors(UP, dir.normalize());
  level.scale.set(1, length + LEVEL_EXTEND * 2, 1);
}

// 착지 이벤트 때 머리 자리. 고리를 놓는 곳
export function headStart(axis: AxisResult): [number, number, number] {
  const i = axis.frames ? axis.frames.foot * 3 : 0;
  return [axis.head[i], axis.head[i + 1], axis.head[i + 2]];
}

// 지금 머리 자리에 점을 놓음. 결측 프레임이면 숨김
export function placeHead(axis: AxisResult, f: number, dot: Object3D) {
  a.fromArray(axis.head, f * 3);
  dot.visible = Number.isFinite(a.x + a.y + a.z);
  if (dot.visible) dot.position.copy(a);
}

// 착지 ~ 끝 구간의 머리 길. 머리 값이 없는 기록이면 null
export function headTube(axis: AxisResult): TubeGeometry | null {
  if (axis.headState !== "ok" || !axis.frames) return null;
  const pts: Vector3[] = [];
  for (let f = axis.frames.foot; f <= axis.frames.end; f++) {
    const p = new Vector3().fromArray(axis.head, f * 3);
    // 가려진 프레임은 건너뜀(곡선이 이어 줌)
    if (Number.isFinite(p.x + p.y + p.z)) pts.push(p);
  }
  return pts.length < 2 ? null : new TubeGeometry(new CatmullRomCurve3(pts), pts.length, 0.005, 6, false);
}
