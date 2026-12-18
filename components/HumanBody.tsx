"use client";

// 실제 사람 형태 모델(public/models/human.glb, MakeHuman CC0)을 측정 관절로 움직입니다.
// 방법: 뼈마다 "쉬는 자세의 기준 축(길이 방향 + 기준 방향)"을 "측정한 축"으로 돌리는 회전을 구합니다.
//   - 길이 방향: 관절 → 다음 관절(예: 어깨 → 팔꿈치).
//   - 기준 방향: 굽힘 면(무릎·팔꿈치), 손목 마커(손·아래팔 비틀림), 발목 마커(발), 머리·가슴·골반 마커(몸통).
// 뼈 시작점은 측정 관절 위치에 놓습니다. 그래서 모델 팔다리 길이가 선수와 달라도 관절이 정확히 맞습니다.

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, type RefObject } from "react";
import * as THREE from "three";
import { jointAt, markerAt, series, value, type Trial } from "@/lib/trial";
import { add, avg, cross, dot, len, mid, mul, norm, ortho, sides, sub, type V3 } from "@/lib/rig";
import { heatColor, type ColorMode } from "./TrialScene";
import { thermal, type FlowField } from "@/lib/flow";

const URL = "/models/human.glb";
const CURL_SIGN = -1;

type Spec = { dir: V3; ref: V3 } | null;

type Rest = {
  bones: THREE.Bone[];
  head: Map<string, THREE.Vector3>;
  tail: Map<string, THREE.Vector3>;
  localT: Map<string, THREE.Vector3>;
  basisInv: Map<string, THREE.Quaternion>; // 쉬는 자세 기준 축 회전의 역
  colors: Float32Array;
  mesh: THREE.SkinnedMesh;
  curlAxis: Map<string, THREE.Vector3>; // 손가락 굽힘 축(쉬는 자세 기준)
  glow: { value: number }; // 정점 색을 빛(자체 발광)으로도 더하는 세기. 힘 전달·에너지 모드에서 켬
};

const v3 = (p: V3) => new THREE.Vector3(p[0], p[1], p[2]);
const arr = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

// 길이 방향(y)과 기준 방향(z)으로 회전을 만듭니다.
function basisQuat(dir: V3, ref: V3): THREE.Quaternion {
  const y = v3(norm(dir));
  const z = v3(ortho(ref, arr(y)));
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// 쉬는 자세(A 자세, 몸 앞 +z, 몸 왼쪽 +x)에서 뼈마다 쓰는 기준 방향입니다.
function restRef(name: string, head: Map<string, THREE.Vector3>, dir: V3): V3 | null {
  const s = name.slice(-1);
  const sgn = s === "l" ? 1 : -1;
  const radial = () => {
    const t = head.get(`thumb_01_${s}`), p = head.get(`pinky_01_${s}`);
    return t && p ? ortho(arr(t.clone().sub(p)), dir) : null;
  };
  if (name === "pelvis" || name === "spine_03" || name === "neck_01" || name === "head") return [1, 0, 0];
  if (name.startsWith("clavicle_")) return [0, 1, 0];
  if (name.startsWith("upperarm_")) return [0, 0, 1];
  if (name.startsWith("lowerarm_") || name.startsWith("hand_")) return radial();
  if (name.startsWith("thigh_") || name.startsWith("calf_")) return [0, 0, -1];
  if (name.startsWith("foot_")) return [sgn, 0, 0];
  return null;
}

const restCache = new WeakMap<THREE.Object3D, Rest>();

// 처음 한 번, 아무것도 움직이기 전에 쉬는 자세를 기록합니다.
function getRest(scene: THREE.Object3D, tails: Record<string, number[]>): Rest {
  {
    const hit = restCache.get(scene);
    if (hit) return hit;
    scene.updateMatrixWorld(true);
    let mesh: THREE.SkinnedMesh | null = null;
    scene.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
    });
    const sm = mesh as unknown as THREE.SkinnedMesh;
    const bones = sm.skeleton.bones;
    const head = new Map<string, THREE.Vector3>();
    const tail = new Map<string, THREE.Vector3>();
    const localT = new Map<string, THREE.Vector3>();
    for (const b of bones) {
      head.set(b.name, new THREE.Vector3().setFromMatrixPosition(b.matrixWorld));
      tail.set(b.name, new THREE.Vector3(...(tails[b.name] as [number, number, number])));
      localT.set(b.name, b.position.clone());
    }
    const basisInv = new Map<string, THREE.Quaternion>();
    for (const b of bones) {
      let dir = arr(tail.get(b.name)!.clone().sub(head.get(b.name)!));
      if (b.name.startsWith("hand_")) {
        const m = head.get(`middle_01_${b.name.slice(-1)}`);
        if (m) dir = arr(m.clone().sub(head.get(b.name)!));
      }
      // 몸통·목·머리는 "다음 지점을 겨누는" 방향으로 정의합니다(마커 축과 모델 축의 기울기 차이를 없앱니다).
      if (b.name === "spine_03") dir = arr(head.get("neck_01")!.clone().sub(head.get("spine_03")!));
      if (b.name === "neck_01" || b.name === "head") {
        const hc = head.get("head")!.clone().add(tail.get("head")!).multiplyScalar(0.5);
        dir = arr(hc.sub(head.get("neck_01")!));
      }
      const ref = restRef(b.name, head, dir);
      if (ref) basisInv.set(b.name, basisQuat(dir, ref).invert());
    }
    const mat = sm.material as THREE.MeshStandardMaterial;
    mat.vertexColors = true;
    const glow = { value: 0 };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uGlow = glow;
      sh.fragmentShader = sh.fragmentShader
        .replace("void main() {", "uniform float uGlow;\nvoid main() {")
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance += vColor.rgb * uGlow;\n#endif",
        );
    };
    mat.customProgramCacheKey = () => "bc-glow";
    mat.needsUpdate = true;
    const colors = (sm.geometry.getAttribute("color").array as Float32Array).slice();
    sm.frustumCulled = false;
    sm.castShadow = true;
    // 손가락 굽힘 축: 손바닥 쪽으로 접히도록 손의 엄지–새끼 방향을 축으로 씁니다.
    const curlAxis = new Map<string, THREE.Vector3>();
    for (const s of ["l", "r"]) {
      const t = head.get(`thumb_01_${s}`)!, p = head.get(`pinky_01_${s}`)!;
      const axis = t.clone().sub(p).normalize().multiplyScalar(s === "l" ? CURL_SIGN : -CURL_SIGN);
      for (const b of bones) if (/^(index|middle|ring|pinky)_0[123]_/.test(b.name) && b.name.endsWith(s)) curlAxis.set(b.name, axis);
    }
    const rest: Rest = { bones, head, tail, localT, basisInv, colors, mesh: sm, curlAxis, glow };
    restCache.set(scene, rest);
    return rest;
  }
}

type Ctx = {
  trial: Trial;
  sd: ReturnType<typeof sides>;
  rest: Rest;
  mode: ColorMode;
  segStats: { name: string; col: number; max: number }[];
  boneSegIdx: number[];
  flow: FlowField;
  boneFlowIdx: number[]; // 뼈 → flow.segs 번호(-1 = 없음)
  vJoint: { idx: Uint16Array; w: Float32Array; start: Uint32Array }; // 정점별 관절 열 가중치(희소)
  tmp: { q: THREE.Quaternion; qi: THREE.Quaternion; p: THREE.Vector3; c: THREE.Color };
};

// 한 프레임의 자세를 뼈대에 적용합니다(렌더 밖에서 three.js 객체를 바꿉니다).
// 한 프레임의 뼈 월드 회전(outQ, 뼈마다 xyzw)과 월드 위치(outP, 뼈마다 xyz)를 구합니다.
function solve(ctx: Ctx, f: number, S: number, outQ: Float32Array, outP: Float32Array): boolean {
  const { trial, sd, rest, tmp } = ctx;
    const J = (n: string) => jointAt(trial, f, n);
    const M = (n: string) => markerAt(trial, f, n);

    const hipR = J(`${sd.legR}_hip`), hipL = J(`${sd.legL}_hip`);
    const shR = J(`${sd.armR}_shoulder`), shL = J(`${sd.armL}_shoulder`);
    const tp = J("thorax_prox"), td = J("thorax_dist");
    if (!hipR || !hipL || !shR || !shL || !tp || !td) return false;

    // 가슴 좌표(마커 우선)
    const c7 = M("C7"), clav = M("CLAV"), t10 = M("T10"), strn = M("STRN");
    const top = avg(c7, clav), low = avg(t10, strn);
    let cUp = norm(sub(tp, td));
    let cRight = ortho(sub(shR, shL), cUp);
    if (top && low && c7 && clav && t10 && strn) {
      cUp = norm(sub(top, low));
      const fw = ortho(sub(add(clav, strn), add(c7, t10)), cUp);
      cRight = cross(fw, cUp);
    }
    const cFwd = cross(cUp, cRight);
    // 골반 좌표(마커 우선)
    let pRight = norm(sub(hipR, hipL));
    let pUp = ortho(cUp, pRight);
    const lasi = M("LASI"), rasi = M("RASI"), lpsi = M("LPSI"), rpsi = M("RPSI");
    const asi = avg(lasi, rasi), psi = avg(lpsi, rpsi);
    if (asi && psi && lasi && rasi) {
      pRight = norm(sub(rasi, lasi));
      const fw = ortho(sub(asi, psi), pRight);
      pUp = cross(pRight, fw);
    }
    const pFwd = cross(pUp, pRight);

    // 측정 목표
    const target: Record<string, Spec> = {};
    const pos: Record<string, V3 | null> = {};
    target.pelvis = { dir: pUp, ref: mul(pRight, -1) };
    // 몸통 위 끝(목 아래): C7·CLAV 중점. 없으면 흉곽 위 끝.
    const neckBase = top ?? tp;
    pos.__neckBase = neckBase;
    target.spine_03 = { dir: [NaN, 0, 0], ref: mul(cRight, -1) }; // 방향은 현재 위치 → 목 아래로 계산
    const lf = M("LFHD"), rf = M("RFHD"), lb = M("LBHD"), rb = M("RBHD");
    const hcen = avg(lf, rf, lb, rb);
    if (hcen && lf && rf && lb && rb) {
      const hr = norm(sub(add(rf, rb), add(lf, lb)));
      const nh = sub(hcen, neckBase);
      target.neck_01 = { dir: nh, ref: mul(cRight, -1) };
      target.head = { dir: nh, ref: mul(hr, -1) };
    }

    for (const s of ["l", "r"] as const) {
      const armSide = s === "r" ? sd.armR : sd.armL;
      const legSide = s === "r" ? sd.legR : sd.legL;
      const P = s.toUpperCase();
      const sh = s === "r" ? shR : shL;
      const el = J(`${armSide}_elbow`), wr = J(`${armSide}_wrist`), hd = J(`${armSide}_hand`);
      const wa = M(`${P}WRA`), wb = M(`${P}WRB`), fin = M(`${P}FIN`);
      const wc = wa && wb ? mid(wa, wb) : wr;
      pos[`upperarm_${s}`] = sh;
      pos[`lowerarm_${s}`] = el;
      pos[`hand_${s}`] = wc;
      target[`clavicle_${s}`] = sh ? { dir: [NaN, 0, 0], ref: cUp } : null; // 방향은 아래에서 현재 위치로 계산
      if (sh && el && wr) {
        const up = norm(sub(el, sh));
        const fo = norm(sub(wr, el));
        const bend = sub(fo, mul(up, dot(fo, up)));
        const w = Math.min(1, len(bend) / 0.25);
        const ref = norm(add(mul(norm(bend), w), mul(cFwd, 1 - w)));
        target[`upperarm_${s}`] = { dir: up, ref };
        const radial = wa && wb ? sub(wa, wb) : null;
        target[`lowerarm_${s}`] = radial ? { dir: fo, ref: radial } : null;
        const tip = fin ?? hd;
        if (tip && wc) target[`hand_${s}`] = { dir: sub(tip, wc), ref: radial ?? ortho(ref, fo) };
      }

      const hp = s === "r" ? hipR : hipL;
      const kn = J(`${legSide}_knee`), an = J(`${legSide}_ankle`);
      pos[`thigh_${s}`] = hp;
      pos[`calf_${s}`] = kn;
      pos[`foot_${s}`] = an;
      if (kn && an) {
        const th = norm(sub(kn, hp));
        const sk = norm(sub(an, kn));
        const bend = sub(sk, mul(th, dot(sk, th)));
        const w = Math.min(1, len(bend) / 0.2);
        const ref = norm(add(mul(norm(bend), w), mul(pFwd, -(1 - w))));
        target[`thigh_${s}`] = { dir: th, ref };
        target[`calf_${s}`] = { dir: sk, ref };
        const toe = M(`${P}TOE`), lat = M(`${P}ANK`), med = M(`${P}MANK`);
        if (toe) {
          const side = lat && med ? sub(lat, med) : mul(pRight, s === "r" ? 1 : -1);
          target[`foot_${s}`] = { dir: sub(toe, an), ref: side };
        }
      }
    }

    // 뼈대를 부모 → 자식 순서로 맞춥니다.
    const wq = new Map<string, THREE.Quaternion>();
    const wp = new Map<string, THREE.Vector3>();
    const hipMid = mid(hipR, hipL);
    for (let bi = 0; bi < rest.bones.length; bi++) {
      const b = rest.bones[bi];
      const parent = b.parent as THREE.Bone;
      const pq = (parent && wq.get(parent.name)) || new THREE.Quaternion();
      const pp = (parent && wp.get(parent.name)) || new THREE.Vector3();
      const n = b.name;

      // 위치(모델 전체를 선수 크기 S배로 키웁니다)
      let P = pp.clone().add(rest.localT.get(n)!.clone().multiplyScalar(S).applyQuaternion(pq));
      if (n === "pelvis") {
        // 골반 뼈 시작점: 측정 엉덩관절 중점 + 쉬는 자세에서의 차이(골반 회전 적용)
        const restHipMid = rest.head.get("thigh_l")!.clone().add(rest.head.get("thigh_r")!).multiplyScalar(0.5);
        const off = rest.head.get("pelvis")!.clone().sub(restHipMid).multiplyScalar(S);
        const q = target.pelvis ? basisQuat(target.pelvis.dir, target.pelvis.ref).multiply(rest.basisInv.get("pelvis")!) : pq;
        P = v3(hipMid).add(off.applyQuaternion(q));
      } else if (pos[n]) {
        P = v3(pos[n]!);
      }

      // 회전
      let Q = pq.clone();
      const spec = target[n];
      const inv = rest.basisInv.get(n);
      if (n.startsWith("clavicle_") && spec) {
        const sh = pos[`upperarm_${n.slice(-1)}`]!;
        Q = basisQuat(sub(sh, arr(P)), spec.ref).multiply(inv!);
      } else if (n === "spine_03" && spec && pos.__neckBase) {
        Q = basisQuat(sub(pos.__neckBase, arr(P)), spec.ref).multiply(inv!);
      } else if (spec && inv && spec.dir.every(Number.isFinite) && len(spec.dir) > 1e-6) {
        Q = basisQuat(spec.dir, spec.ref).multiply(inv);
        if (n.startsWith("lowerarm_")) {
          // 아래팔 비틀림 나누기: 실제 몸에서는 비틀림이 아래팔 전체에 퍼집니다(요골·척골).
          // 아래팔 뼈는 비틀림의 절반만 받고, 손 뼈가 나머지를 받습니다. 팔꿈치 피부 꼬임을 줄입니다.
          const restDir = rest.tail.get(n)!.clone().sub(rest.head.get(n)!).normalize().applyQuaternion(pq);
          const aim = new THREE.Quaternion().setFromUnitVectors(restDir, v3(norm(spec.dir))).multiply(pq);
          if (aim.dot(Q) < 0) aim.set(-aim.x, -aim.y, -aim.z, -aim.w);
          Q = aim.slerp(Q, 0.5);
        }
      } else if (n === "spine_01" || n === "spine_02" || n === "neck_01") {
        const a = wq.get("pelvis") ?? pq;
        const sp = target.spine_03;
        const cq = sp ? basisQuat(sp.dir, sp.ref).multiply(rest.basisInv.get("spine_03")!) : a;
        if (n === "neck_01") {
          const h = target.head;
          const hq = h ? basisQuat(h.dir, h.ref).multiply(rest.basisInv.get("head")!) : cq;
          Q = cq.clone().slerp(hq, 0.5);
        } else {
          Q = a.clone().slerp(cq, n === "spine_01" ? 0.33 : 0.66);
        }
      } else if (n === "head" && !spec) {
        Q = wq.get("spine_03")?.clone() ?? pq.clone();
      } else if (rest.curlAxis.has(n)) {
        // 손가락(측정값 없음, 추정): 타격은 배트를 쥔 모양, 투구는 공·글러브를 쥔 모양으로 굽힙니다.
        const isR = n.endsWith("_r");
        const armSide = isR ? sd.armR : sd.armL;
        const amt = trial.motionType === "swing" ? 1.05 : armSide === "throw" ? 0.55 : 0.4;
        Q = pq.clone().multiply(tmp.q.setFromAxisAngle(rest.curlAxis.get(n)!, amt));
      } else if (!inv || !spec) {
        // 측정값이 없는 뼈(손가락·발가락, 마커 없는 손·발): 시작점과 다음 관절 방향만 맞춥니다.
        const nextName = n.startsWith("lowerarm_") ? `hand_${n.slice(-1)}` : n.startsWith("hand_") ? null : null;
        const next = nextName ? pos[nextName] : null;
        if (next) {
          const restDir = rest.tail.get(n)!.clone().sub(rest.head.get(n)!).normalize().applyQuaternion(pq);
          const want = v3(norm(sub(next, arr(P))));
          Q = new THREE.Quaternion().setFromUnitVectors(restDir, want).multiply(pq);
        }
      }

      wq.set(n, Q);
      wp.set(n, P);
      outQ.set([Q.x, Q.y, Q.z, Q.w], bi * 4);
      outP.set([P.x, P.y, P.z], bi * 3);
    }

    return true;
}

// 에너지 색: 정점 색 = 스킨 가중치로 섞은 분절 에너지 색
function paint(ctx: Ctx, f: number) {
  const { trial, rest, mode, segStats, boneSegIdx, tmp } = ctx;
    if (mode === "energy") {
      const ratios = segStats.map((s) => {
        if (s.col < 0 || s.max <= 0) return -1;
        const r = value(trial, f, s.col) / s.max;
        return Number.isNaN(r) ? 0 : r;
      });
      const geo = rest.mesh.geometry;
      const si = geo.getAttribute("skinIndex") as THREE.BufferAttribute;
      const sw = geo.getAttribute("skinWeight") as THREE.BufferAttribute;
      const col = geo.getAttribute("color") as THREE.BufferAttribute;
      const out = col.array as Float32Array;
      const n = col.count;
      for (let i = 0; i < n; i++) {
        let r = 0, g = 0, bl = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w <= 0) continue;
          const ratio = ratios[boneSegIdx[si.getComponent(i, k)]];
          if (ratio < 0) {
            r += w * rest.colors[i * 3];
            g += w * rest.colors[i * 3 + 1];
            bl += w * rest.colors[i * 3 + 2];
          } else {
            heatColor(ratio, tmp.c);
            r += w * tmp.c.r;
            g += w * tmp.c.g;
            bl += w * tmp.c.b;
          }
        }
        out[i * 3] = r;
        out[i * 3 + 1] = g;
        out[i * 3 + 2] = bl;
      }
      col.needsUpdate = true;
    } else if (mode === "flow") {
      const { flow, boneFlowIdx, vJoint } = ctx;
      const ns = flow.segs.length, nj = flow.joints.length;
      const geo = rest.mesh.geometry;
      const si = geo.getAttribute("skinIndex") as THREE.BufferAttribute;
      const sw = geo.getAttribute("skinWeight") as THREE.BufferAttribute;
      const col = geo.getAttribute("color") as THREE.BufferAttribute;
      const out = col.array as Float32Array;
      const c = { r: 0, g: 0, b: 0 };
      for (let i = 0; i < col.count; i++) {
        let hs = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w <= 0) continue;
          const j = boneFlowIdx[si.getComponent(i, k)];
          if (j >= 0) hs += w * flow.seg[f * ns + j];
        }
        let hj = 0;
        for (let q = vJoint.start[i]; q < vJoint.start[i + 1]; q++) hj = Math.max(hj, vJoint.w[q] * flow.joint[f * nj + vJoint.idx[q]]);
        // 중간값을 눌러(제곱 1.6) 뜨거운 부위만 두드러지게 합니다.
        const h = Math.pow(1 - (1 - 0.85 * hs) * (1 - 0.8 * hj), 1.6);
        thermal(h, c);
        const keep = 0.3 * (1 - h); // 낮은 열에서는 원래 옷 색을 어둡게 비춰 몸 윤곽을 남깁니다.
        out[i * 3] = c.r * (1 - keep) + rest.colors[i * 3] * 0.4 * keep;
        out[i * 3 + 1] = c.g * (1 - keep) + rest.colors[i * 3 + 1] * 0.4 * keep;
        out[i * 3 + 2] = c.b * (1 - keep) + rest.colors[i * 3 + 2] * 0.4 * keep;
      }
      col.needsUpdate = true;
    }
}

// 색 모드가 바뀔 때: 발광 세기를 정하고, 기본 모습이면 원래 색으로 되돌립니다.
function setLook(rest: Rest, mode: ColorMode) {
  // 단색 열지도 대비 확보용 발광 (힘 전달 0.55, 에너지 0.35)
  rest.glow.value = mode === "flow" ? 0.55 : mode === "energy" ? 0.35 : 0;
  if (mode === "plain") {
    const c = rest.mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
    (c.array as Float32Array).set(rest.colors);
    c.needsUpdate = true;
  }
}

// 관절 키(데이터) → 모델 뼈 이름입니다. 관절 열의 중심 위치로 씁니다.
function boneOfJoint(key: string, sd: ReturnType<typeof sides>): string | null {
  const [pre, ...rest_] = key.split("_");
  const part = rest_.join("_");
  if (key === "thorax_prox") return "spine_02";
  if (key === "thorax_dist") return "neck_01";
  const legS = sd.legR === pre ? "r" : sd.legL === pre ? "l" : null;
  const armS = sd.armR === pre ? "r" : sd.armL === pre ? "l" : null;
  if (part === "hip" && legS) return `thigh_${legS}`;
  if (part === "knee" && legS) return `calf_${legS}`;
  if (part === "ankle" && legS) return `foot_${legS}`;
  if (part === "shoulder" && armS) return `upperarm_${armS}`;
  if (part === "elbow" && armS) return `lowerarm_${armS}`;
  if (part === "wrist" && armS) return `hand_${armS}`;
  if (part === "hand" && armS) return `middle_01_${armS}`;
  return null;
}

// 정점마다 가까운 관절의 열 가중치(가우시안, 반지름 7 cm)를 미리 구합니다.
function jointWeights(rest: Rest, flow: FlowField, sd: ReturnType<typeof sides>) {
  const pos = rest.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  const centers = flow.joints.map((j) => {
    const b = boneOfJoint(j.key, sd);
    return b ? rest.head.get(b) ?? null : null;
  });
  const r2 = 2 * 0.07 * 0.07;
  const idx: number[] = [], w: number[] = [];
  const start = new Uint32Array(pos.count + 1);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    start[i] = idx.length;
    p.fromBufferAttribute(pos, i);
    centers.forEach((c, j) => {
      if (!c) return;
      const g = Math.exp(-p.distanceToSquared(c) / r2);
      if (g > 0.05) {
        idx.push(j);
        w.push(g);
      }
    });
  }
  start[pos.count] = idx.length;
  return { idx: Uint16Array.from(idx), w: Float32Array.from(w), start };
}

type Motion = { S: number; Q: Float32Array; P: Float32Array; ok: Uint8Array; nb: number };

// 모든 프레임의 자세를 미리 구하고, 시간 방향으로 부드럽게(가우시안, σ = 2프레임 = 5.6 ms) 만듭니다.
// 측정 잡음 때문에 생기는 프레임 간 떨림과 비틀림 흔들림을 없앱니다.
function precompute(ctx: Ctx): Motion {
  const { trial, rest, sd } = ctx;
  const n = trial.header.frames;
  const nb = rest.bones.length;
  // 선수 크기 배율: 측정 다리 길이(엉덩–무릎–발목) ÷ 모델 다리 길이.
  const legLen = (h: V3 | null, k: V3 | null, a: V3 | null) => (h && k && a ? len(sub(h, k)) + len(sub(k, a)) : NaN);
  const model = rest.head.get("thigh_l")!.distanceTo(rest.head.get("calf_l")!) + rest.head.get("calf_l")!.distanceTo(rest.head.get("foot_l")!);
  const samples: number[] = [];
  for (let f = 0; f < n; f += 10) {
    for (const side of [sd.legL, sd.legR]) {
      const L = legLen(jointAt(trial, f, `${side}_hip`), jointAt(trial, f, `${side}_knee`), jointAt(trial, f, `${side}_ankle`));
      if (Number.isFinite(L)) samples.push(L);
    }
  }
  samples.sort((a, b) => a - b);
  const S = samples.length ? Math.min(1.3, Math.max(0.85, samples[samples.length >> 1] / model)) : 1;

  const rawQ = new Float32Array(n * nb * 4);
  const rawP = new Float32Array(n * nb * 3);
  const ok = new Uint8Array(n);
  for (let f = 0; f < n; f++) {
    ok[f] = solve(ctx, f, S, rawQ.subarray(f * nb * 4, (f + 1) * nb * 4), rawP.subarray(f * nb * 3, (f + 1) * nb * 3)) ? 1 : 0;
  }
  const sigma = 2;
  const R = 5;
  const w = Array.from({ length: 2 * R + 1 }, (_, k) => Math.exp(-((k - R) ** 2) / (2 * sigma * sigma)));
  const Q = new Float32Array(rawQ.length);
  const P = new Float32Array(rawP.length);
  for (let f = 0; f < n; f++) {
    if (!ok[f]) continue;
    for (let b = 0; b < nb; b++) {
      const c = (f * nb + b) * 4;
      let qx = 0, qy = 0, qz = 0, qw = 0, px = 0, py = 0, pz = 0, ws = 0;
      for (let k = -R; k <= R; k++) {
        const g = f + k;
        if (g < 0 || g >= n || !ok[g]) continue;
        const wk = w[k + R];
        const o = (g * nb + b) * 4;
        // 쿼터니언 부호를 가운데 프레임과 맞춘 뒤 평균합니다.
        const sgn = rawQ[o] * rawQ[c] + rawQ[o + 1] * rawQ[c + 1] + rawQ[o + 2] * rawQ[c + 2] + rawQ[o + 3] * rawQ[c + 3] < 0 ? -1 : 1;
        qx += sgn * wk * rawQ[o]; qy += sgn * wk * rawQ[o + 1]; qz += sgn * wk * rawQ[o + 2]; qw += sgn * wk * rawQ[o + 3];
        const op = (g * nb + b) * 3;
        px += wk * rawP[op]; py += wk * rawP[op + 1]; pz += wk * rawP[op + 2];
        ws += wk;
      }
      const qn = Math.hypot(qx, qy, qz, qw) || 1;
      Q.set([qx / qn, qy / qn, qz / qn, qw / qn], c);
      P.set([px / ws, py / ws, pz / ws], (f * nb + b) * 3);
    }
  }
  return { S, Q, P, ok, nb };
}

// 미리 구한 월드 자세를 뼈의 부모 기준 값으로 바꿔 넣습니다.
function apply(ctx: Ctx, motion: Motion, f: number) {
  const { rest } = ctx;
  if (!motion.ok[f]) {
    rest.mesh.visible = false;
    return;
  }
  rest.mesh.visible = true;
  const { Q, P, nb, S } = motion;
  const q = new THREE.Quaternion(), pq = new THREE.Quaternion(), p = new THREE.Vector3(), pp = new THREE.Vector3();
  const index = new Map(rest.bones.map((b, i) => [b, i]));
  for (let bi = 0; bi < nb; bi++) {
    const b = rest.bones[bi];
    const o = (f * nb + bi);
    q.fromArray(Q, o * 4);
    p.fromArray(P, o * 3);
    const pi = index.get(b.parent as THREE.Bone);
    if (pi === undefined) {
      b.quaternion.copy(q);
      b.position.copy(p);
      b.scale.setScalar(S);
      continue;
    }
    const po = f * nb + pi;
    pq.fromArray(Q, po * 4).invert();
    pp.fromArray(P, po * 3);
    b.quaternion.copy(pq).multiply(q);
    b.position.copy(p.sub(pp).applyQuaternion(pq).divideScalar(S));
  }
}

type Props = { trial: Trial; frameRef: RefObject<number>; mode: ColorMode; flow: FlowField };

export default function HumanBody({ trial, frameRef, mode, flow }: Props) {
  const gltf = useGLTF(URL);
  const rest = useMemo(
    () => getRest(gltf.scene, (gltf.parser.json.extras?.bone_tails ?? {}) as Record<string, number[]>),
    [gltf],
  );
  const sd = useMemo(() => sides(trial), [trial]);

  // 뼈 → 운동 에너지 분절(색 기준)
  const boneSeg = useMemo(() => {
    const arm = (s: "l" | "r") => (s === "r" ? sd.armR : sd.armL);
    const leg = (s: "l" | "r") => (s === "r" ? sd.legR : sd.legL);
    return rest.bones.map((b) => {
      const n = b.name;
      const s = n.slice(-1) as "l" | "r";
      if (n === "pelvis" || n === "spine_01" || n === "Root") return "pelvis";
      if (n.startsWith("spine") || n.startsWith("neck") || n === "head" || n.startsWith("clavicle")) return "torso";
      if (n.startsWith("thigh_")) return `thigh_${leg(s)}`;
      if (n.startsWith("calf_") || n.startsWith("foot_") || n.startsWith("ball_")) return `shank_${leg(s)}`;
      if (n.startsWith("upperarm_")) return `upper_arm_${arm(s)}`;
      if (n.startsWith("lowerarm_")) return `forearm_${arm(s)}`;
      return `hand_${arm(s)}`;
    });
  }, [rest, sd]);
  const segStats = useMemo(() => {
    const names = [...new Set(boneSeg)];
    return names.map((n) => {
      const s = series(trial, `ke_${n}`);
      let max = 0;
      if (s) for (const v of s) if (!Number.isNaN(v) && v > max) max = v;
      return { name: n, col: trial.col(`ke_${n}`), max };
    });
  }, [boneSeg, trial]);
  const boneSegIdx = useMemo(() => boneSeg.map((n) => segStats.findIndex((s) => s.name === n)), [boneSeg, segStats]);

  const boneFlowIdx = useMemo(() => boneSeg.map((n) => flow.segs.indexOf(n)), [boneSeg, flow]);
  const vJoint = useMemo(() => jointWeights(rest, flow, sd), [rest, flow, sd]);

  useEffect(() => {
    setLook(rest, mode);
  }, [mode, rest]);

  const tmp = useMemo(
    () => ({ q: new THREE.Quaternion(), qi: new THREE.Quaternion(), p: new THREE.Vector3(), c: new THREE.Color() }),
    [],
  );

  const ctx = useMemo<Ctx>(
    () => ({ trial, sd, rest, mode, segStats, boneSegIdx, flow, boneFlowIdx, vJoint, tmp }),
    [trial, sd, rest, mode, segStats, boneSegIdx, flow, boneFlowIdx, vJoint, tmp],
  );
  // 자세 계산은 색 모드와 무관합니다. 시행이 바뀔 때만 다시 계산합니다.
  const motion = useMemo(
    () => precompute({ trial, sd, rest, mode: "plain", segStats, boneSegIdx, flow, boneFlowIdx, vJoint, tmp }),
    [trial, sd, rest, segStats, boneSegIdx, flow, boneFlowIdx, vJoint, tmp],
  );
  useFrame(() => {
    const f = Math.round(frameRef.current ?? 0);
    apply(ctx, motion, f);
    paint(ctx, f);
  });

  return <primitive object={gltf.scene} />;
}

useGLTF.preload(URL);
