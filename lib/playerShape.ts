import * as T from "three";

// 관절 간격이 피부 너비와 같지는 않다. 모델과의 차이 일부만 표면에 적용한다.
export function fitRatio(samples: number[], baseline: number, gain: number, limit: number) {
  const valid = samples.filter(v => Number.isFinite(v) && v > 0).sort((a,b) => a - b);
  if (valid.length < 3 || !(baseline > 0)) return 0;
  const median = (valid[(valid.length - 1) >> 1] + valid[valid.length >> 1]) / 2;
  return T.MathUtils.clamp((median / baseline - 1) * gain, -limit, limit);
}

export type BodyFit = { chest: number; hips: number; trunk: number };
type Side = "l" | "r";
type Flex = "arm" | "leg" | "reach";
export type PoseWeights = Record<Flex, Record<Side, number>>;
type Channel = "chest" | "hips" | `${Flex}_${Side}`;
export type Surface = { mesh: T.SkinnedMesh; channels: Channel[] };

const bell = (d: number, width: number) => Math.exp(-((d / width) ** 2));
const smooth = T.MathUtils.smoothstep;

// player.glb의 기본 자세(미터). 메시마다 필요한 상대 변형만 만들고 재생 중엔 가중치만 바꾼다.
// 의상 테두리도 같은 식으로 옮겨 소매, 단추, 옆선이 벌어지지 않게 한다.
export function prepareSurface(mesh: T.SkinnedMesh, group: string): Surface | null {
  const channels: Channel[] = [];
  if (group === "jersey") channels.push("chest", "hips", "reach_l", "reach_r", "arm_l", "arm_r");
  if (group === "pants") channels.push("hips", "leg_l", "leg_r");
  if (group === "belt") channels.push("hips");
  if (group === "body_skin") channels.push("arm_l", "arm_r", "reach_l", "reach_r");
  if (!channels.length) return null;
  const g = mesh.geometry;
  const pos = g.getAttribute("position"), normals = g.getAttribute("normal");
  const pelvis = mesh.skeleton?.bones.findIndex(b => b.name === "pelvis") ?? -1;
  const { skinWeight, skinIndex } = g.attributes;
  const offsets = channels.map(() => new Float32Array(pos.count * 3));
  const n = new T.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(x), side = x >= 0 ? "l" : "r";
    n.fromBufferAttribute(normals, i);
    const waist = smooth(y, -0.13, 0.09) * (1 - smooth(y, 0.17, 0.36));
    const chest = smooth(y, 0.18, 0.48) * (1 - smooth(ax, 0.15, 0.31)) * (1 - smooth(y, 0.54, 0.65));
    const shoulder = bell(ax-0.2, 0.082) * bell(y-0.55, 0.081);
    const forearm = bell(ax-0.39, 0.058) * bell(y-0.33, 0.062) * bell(z-0.066, 0.085);
    const elbow = bell(ax-0.352, 0.054) * bell(y-0.371, 0.051) * bell(z-0.016, 0.084);
    const knee = bell(ax-0.151, 0.103) * bell(y+0.314, 0.072);
    // 등 위쪽과 전완의 기본 볼륨, 허리·허벅지의 짧은 원단 접힘.
    let d = 0;
    if (group === "body_skin") d = 0.004 * forearm;
    if (group === "jersey") {
      d = 0.006 * shoulder + 0.004 * chest;
      d += 0.003 * bell(y-0.25, 0.074) * Math.sin(128*y+21*ax+10*z) * smooth(ax,0.035,0.094);
    }
    if (group === "pants") d = 0.003 * bell(y+0.245,0.078) * Math.sin(129*y+29*x+8*z);
    // 벨트·바지 상단·셔츠 밑단이 같은 골반 회전을 받도록 경계의 가중치를 점진적으로 통일한다.
    const seam = group === "belt" ? 1 : group === "pants" || group === "jersey"
      ? smooth(y,0.005,0.122) * (1-smooth(y,0.18,0.302)) : 0;
    if (seam && pelvis >= 0) {
      let slot = 0;
      for (let j = 0; j < 4; j++) {
        if (skinIndex.getComponent(i,j) === pelvis) { slot = j; break; }
        if (skinWeight.getComponent(i,j) < skinWeight.getComponent(i,slot)) slot = j;
      }
      const existing = skinIndex.getComponent(i,slot) === pelvis ? skinWeight.getComponent(i,slot) : 0;
      if (existing || skinWeight.getComponent(i,slot) < 0.02 || seam === 1) {
        skinIndex.setComponent(i,slot,pelvis);
        let remaining = 1;
        for (let j = 0; j < 4; j++) {
          if (j === slot) continue;
          const weight = (1-seam)*skinWeight.getComponent(i,j);
          skinWeight.setComponent(i,j,weight);
          remaining -= weight;
        }
        skinWeight.setComponent(i,slot,Math.max(0,remaining));
      }
    }
    // 허리 안쪽 빈 공간을 줄이고, 셔츠와 바지는 벨트 안쪽에 넣는다.
    const taper = group === "jersey" ? 1 + 0.035*seam : group === "pants" ? 1 - 0.009*seam : 1;
    pos.setXYZ(i, x*taper+n.x*d, y+n.y*d, (z-0.024)*taper+0.024+n.z*d);
    for (let j = 0; j < channels.length; j++) {
      const ch = channels[j], out = offsets[j], k = i*3;
      if (ch === "chest" || ch === "hips") {
        const w = ch === "chest" ? chest : waist;
        out[k] = x*w;
        out[k+2] = (z-0.025)*w*0.35;
      } else if (ch.endsWith(side)) {
        let amount = 0;
        if (ch === `reach_${side}`) amount = shoulder * 0.012;
        if (ch === `arm_${side}`) amount = 0.009*elbow + 0.004*forearm;
        if (ch === `leg_${side}`) {
          amount = knee * (0.013 + 0.004*Math.cos(126*y+11*z));
          amount += 0.009 * bell(y-0.035, 0.088) * smooth(-z, 0, 0.09);
        }
        out[k] = n.x*amount;
        out[k+1] = n.y*amount;
        out[k+2] = n.z*amount;
      }
    }
  }
  pos.needsUpdate = true;
  g.morphTargetsRelative = true;
  g.morphAttributes.position = offsets.map((array,i) => {
    const attr = new T.BufferAttribute(array, 3);
    attr.name = channels[i];
    return attr;
  });
  mesh.updateMorphTargets();
  return { mesh, channels };
}

export function poseSurface(surface: Surface, fit: BodyFit, flex: PoseWeights) {
  const weights = surface.mesh.morphTargetInfluences!;
  for (let i = 0; i < surface.channels.length; i++) {
    const ch = surface.channels[i];
    if (ch === "chest" || ch === "hips") weights[i] = fit[ch];
    else {
      const side = ch.endsWith("_l") ? "l" : "r";
      weights[i] = flex[ch.startsWith("reach") ? "reach" : ch.startsWith("arm") ? "arm" : "leg"][side];
    }
  }
}
