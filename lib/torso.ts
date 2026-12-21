import { BufferGeometry, Float32BufferAttribute, Vector3, MathUtils, DynamicDrawUsage } from "three";
import type { Part, Pose, Shape } from "./rig";

// 골반 하단부터 목까지의 높이, 반폭, 반두께, 앞뒤 오프셋(m). 실측 폭에 맞춰 보간한다.
const profile = [
  [0, .018, .02, -.018], [.025, .09, .065, -.018], [.075, .143, .097, -.016],
  [.15, .158, .107, -.012], [.23, .147, .105, -.006], [.32, .134, .098, 0],
  [.4, .126, .095, .002], [.49, .13, .098, .003], [.6, .147, .104, .003],
  [.71, .169, .115, .005], [.8, .181, .117, .006], [.87, .19, .107, .003],
  [.92, .181, .091, 0], [.96, .143, .069, 0], [1, .069, .05, 0], [1.01, .02, .02, 0],
];
const ring = Array.from({length: 32}, (_, i) => {
  const a = i * Math.PI / 16;
  return [Math.cos(a), Math.sin(a)];
});

// 위치와 법선은 하나의 곡면에서 계산하고 인덱스만 분리해 원래 분절 색과 클릭 영역을 유지한다.
export function createTorso(parts: Part[], size: number) {
  const surface = new BufferGeometry();
  const position = new Float32BufferAttribute(profile.length * ring.length * 3, 3).setUsage(DynamicDrawUsage);
  surface.setAttribute("position", position);
  const indices: number[] = [];
  const n = ring.length;
  for (let i = 0; i < profile.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i*n+j, b = i*n+(j+1)%n;
      indices.push(a, a+n, b, b, a+n, b+n);
    }
  }
  const last = (profile.length - 1)*n;
  const top = indices.length;
  for (let j = 1; j < n-1; j++) indices.push(last, last+j+1, last+j);
  const bottom = indices.length;
  for (let j = 1; j < n-1; j++) indices.push(0,j,j+1);
  surface.setIndex(indices);
  surface.computeVertexNormals();
  const segments = new Map<Shape, BufferGeometry>();
  const split = (shape: Shape, from: number, to: number, end: number[] = []) => {
    const g = new BufferGeometry();
    g.setAttribute("position", position);
    g.setAttribute("normal", surface.attributes.normal);
    g.setIndex(indices.slice(from*n*6, to*n*6).concat(end));
    segments.set(shape, g);
  };
  split("pelvis", 0, 5, indices.slice(bottom));
  split("abdomen", 5, 8);
  split("chest", 8, profile.length-1, indices.slice(top, bottom));
  const pelvis = parts.findIndex(p => p.shape === "pelvis");
  const chest = parts.findIndex(p => p.shape === "chest");
  const joint = (key: string) => parts.findIndex(p => p.key === "joint_" + key);
  const hipL = joint("hip_L"), hipR = joint("hip_R");
  const shoulderL = joint("shoulder_L"), shoulderR = joint("shoulder_R");
  const start = new Vector3(), finish = new Vector3(), center = new Vector3();
  const x = new Vector3(), y = new Vector3(), z = new Vector3(), axis = new Vector3();
  let previous = -1;
  function update(frame: number, poses: Pose[]) {
    if (frame === previous) return;
    previous = frame;
    const p = poses[pelvis], c = poses[chest];
    if (!p.visible || !c.visible) return;
    // 마커 중심과 실제 고관절 중심의 차이로 허벅지가 분리되지 않도록 관절에 고정한다.
    start.set(...poses[hipL].origin).lerp(axis.set(...poses[hipR].origin), .5)
      .addScaledVector(axis.set(...p.y), -.082*size);
    finish.set(...c.origin).addScaledVector(axis.set(...c.y), c.scale[1]);
    center.set(...poses[shoulderL].origin).lerp(axis.set(...poses[shoulderR].origin), .5);
    finish.lerp(center, .55).addScaledVector(axis.set(...c.y), .056*size);
    const length = start.distanceTo(finish);
    const lower = MathUtils.clamp(p.scale[0]/.15, size*.89, size*1.13);
    const upper = MathUtils.clamp(c.scale[0]/.19, size*.91, size*1.15);
    for (let i = 0; i < profile.length; i++) {
      const [t, w, d, offset] = profile[i];
      const blend = MathUtils.smoothstep(t, .15, .87);
      // 중앙선 양 끝의 접선을 골반과 흉곽 방향으로 잡는다.
      center.lerpVectors(start, finish, t*t*(3-2*t))
        .addScaledVector(axis.set(...p.y), length*t*(1-t)**2)
        .addScaledVector(axis.set(...c.y), -length*t*t*(1-t));
      y.set(...p.y).lerp(axis.set(...c.y), blend).normalize();
      x.set(...p.x).lerp(axis.set(...c.x), blend);
      z.crossVectors(x,y).normalize();
      x.crossVectors(y,z).normalize();
      const width = w * MathUtils.lerp(lower, upper, blend);
      const depth = d * size;
      center.addScaledVector(z, offset*size);
      for (let j = 0; j < n; j++) {
        const u = ring[j][0]*width, v = ring[j][1]*depth;
        position.setXYZ(i*n+j, center.x+x.x*u+z.x*v, center.y+x.y*u+z.y*v, center.z+x.z*u+z.z*v);
      }
    }
    position.needsUpdate = true;
    surface.computeVertexNormals();
    for (const g of segments.values()) g.computeBoundingSphere();
  }
  return { segments, update, dispose() {
    for (const g of segments.values()) g.dispose();
    surface.dispose();
  } };
}
