"use client";

// 절차적 유니폼·장비·비틀림 보조 뼈가 포함된 사람 모델(public/models/player.glb)을 실측 관절로 구동함
// 뼈 위치는 실측 관절에 고정하고, 비틀림 보조 뼈·손가락 굽힘·야구공/글러브 위치는 추정치로 보완함

import { surfaceFinish } from "@/lib/playerFinish";
import { fitRatio, poseSurface, prepareSurface, type BodyFit, type PoseWeights, type Surface } from "@/lib/playerShape";
import { cleatLaces, fieldGlove, headwear, jerseyCollar } from "@/lib/playerGear";
import { useGLTF } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import { frameAtTime, jointAt, markerAt, series, value, type Trial } from "@/lib/trial";
import { add, avg, batPose, cross, dot, estimateFoot, len, mid, mul, norm, ortho, sides, sub, type V3 } from "@/lib/rig";
import { GRF_BODY, heatColor, type ColorMode } from "./TrialScene";
import { thermal, type FlowField } from "@/lib/flow";

const URL = "/models/player.glb?v=aed25791";
// 불러오기 실패 시 재시도에서 캐시를 지울 주소(TrialScene)
export const PLAYER_GLB = URL;

type Spec = { dir: V3; ref: V3; restBasis?: THREE.Quaternion } | null;

type HeatMeshEntry = {
  mesh: THREE.SkinnedMesh;
  skinBoneNames: string[];
};

type HeatMatEntry = {
  mat: THREE.MeshStandardMaterial;
  origSheen: number;
  origMetalness: number;
};

type HandFrame = {
  fwd: THREE.Vector3;
  rad: THREE.Vector3;
  palmN: THREE.Vector3;
};

type Rest = {
  bones: THREE.Bone[];
  boneIndex: Map<string, number>;
  head: Map<string, THREE.Vector3>;
  tail: Map<string, THREE.Vector3>;
  localT: Map<string, THREE.Vector3>;
  basisInv: Map<string, THREE.Quaternion>;
  heatMeshes: HeatMeshEntry[];
  heatMats: HeatMatEntry[];
  allMeshes: THREE.Object3D[];
  glove: THREE.Mesh;
  cap: THREE.Mesh;
  crown: THREE.MeshStandardMaterial;
  surfaces: Surface[];
  helmet: THREE.Mesh;
  laces: THREE.Mesh[];
  ball: THREE.Object3D | null;
  bat: THREE.Object3D | null;
  curlAxis: Map<string, THREE.Vector3>;
  thumbAxis: Map<string, THREE.Vector3>;
  handFrame: Record<"l" | "r", HandFrame>;
  uHeatMix: { value: number };
  uGlow: { value: number };
  uBaseKeep: { value: number };
};

const v3 = (p: V3) => new THREE.Vector3(p[0], p[1], p[2]);
const arr = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

// 길이 방향(y)과 기준 방향(z)으로 회전 쿼터니언 생성함
function basisQuat(dir: V3, ref: V3): THREE.Quaternion {
  const y = v3(norm(dir));
  const z = v3(ortho(ref, arr(y)));
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// 쉬는 자세(A 자세, 앞 +z, 왼쪽 +x) 뼈별 기준 축 반환함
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

// 다중 프리미티브 glTF 메시의 논리적 그룹 이름 조회함
function groupNameOf(o: THREE.Object3D): string {
  let cur: THREE.Object3D | null = o;
  while (cur && cur.parent && cur.parent.name !== "Armature" && cur.parent.type !== "Scene") {
    cur = cur.parent;
  }
  return cur?.name ?? o.name;
}

// 캐시 원본을 직접 장면에 붙이면 다음 뷰어가 이전 뷰어의 선수를 가져간다.
// 변형되는 정점·재질과 뼈대는 장면별로 소유하고 원본 텍스처만 공유한다.
function playerInstance(source: THREE.Object3D) {
  const scene = cloneSkeleton(source);
  scene.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry = o.geometry.clone();
    o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
  });
  return scene;
}

function disposePlayer(scene: THREE.Object3D, glove: THREE.Mesh) {
  const release = (o: THREE.Object3D) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) mat.dispose();
    if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
  };
  scene.traverse(release);
  if (!glove.parent) release(glove);
}

// 최초 1회 쉬는 자세 뼈대·재질 셰이더·손가락 굽힘 축 초기화함
function getRest(scene: THREE.Object3D, tails: Record<string, number[]>): Rest {

  scene.updateMatrixWorld(true);
  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  const allMeshes: THREE.Object3D[] = [];

  let ball: THREE.Object3D | null = null;
  let bat: THREE.Object3D | null = null;

  scene.traverse((o) => {
    // GLB의 구형 글러브는 숨기고 손 좌표계에 새 글러브를 장착한다.
    if (o.name.startsWith("prop_glove_")) {
      o.visible = false;
      return;
    }
    if (o.name === "prop_baseball") ball = o;
    if (o.name === "prop_bat") bat = o;
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.frustumCulled = false;
      // 클릭 판정에 첫 자세에서만 계산된 경계 구가 남지 않도록 전체 동작 범위를 포함한다.
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
        (m as THREE.SkinnedMesh).boundingSphere = new THREE.Sphere(new THREE.Vector3(), 12);
      }
      m.castShadow = true;
      m.receiveShadow = true;
      allMeshes.push(m);
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
        skinnedMeshes.push(m as THREE.SkinnedMesh);
      }
    }
  });

  // 뼈를 부모 -> 자식 위상 순서로 정렬함
  const rawBones = skinnedMeshes[0]?.skeleton.bones ?? [];
  const boneSet = new Set(rawBones);
  const bones: THREE.Bone[] = [];
  const visited = new Set<THREE.Bone>();
  const visit = (b: THREE.Bone) => {
    if (visited.has(b)) return;
    if (b.parent && boneSet.has(b.parent as THREE.Bone)) visit(b.parent as THREE.Bone);
    visited.add(b);
    bones.push(b);
  };
  for (const b of rawBones) visit(b);
  const boneIndex = new Map(bones.map((b, i) => [b.name, i]));

  const head = new Map<string, THREE.Vector3>();
  const tail = new Map<string, THREE.Vector3>();
  const localT = new Map<string, THREE.Vector3>();
  for (const b of bones) {
    head.set(b.name, new THREE.Vector3().setFromMatrixPosition(b.matrixWorld));
    const t = tails[b.name];
    tail.set(b.name, t ? new THREE.Vector3(t[0], t[1], t[2]) : head.get(b.name)!.clone().add(new THREE.Vector3(0, 0.1, 0)));
    localT.set(b.name, b.position.clone());
  }

  const basisInv = new Map<string, THREE.Quaternion>();
  for (const b of bones) {
    if (b.name.includes("_twist_")) continue;
    let dir = arr(tail.get(b.name)!.clone().sub(head.get(b.name)!));
    if (b.name.startsWith("hand_")) {
      const m = head.get(`middle_01_${b.name.slice(-1)}`);
      if (m) dir = arr(m.clone().sub(head.get(b.name)!));
    }
    if (b.name === "spine_03") dir = arr(head.get("neck_01")!.clone().sub(head.get("spine_03")!));
    if (b.name === "neck_01") {
      const hc = head.get("head")!.clone().add(tail.get("head")!).multiplyScalar(0.5);
      dir = arr(hc.sub(head.get("neck_01")!));
    }
    // 머리는 목의 기울기 대신 모델의 수직 축을 기준으로 삼는다.
    if (b.name === "head") dir = [0, 1, 0];

    const ref = restRef(b.name, head, dir);
    if (ref && len(dir) > 1e-6) basisInv.set(b.name, basisQuat(dir, ref).invert());
  }

  // 피부·의류 메시에 열지도 혼합 셰이더 패치 적용함 (소품·눈 제외)
  const uHeatMix = { value: 0 };
  const uGlow = { value: 0 };
  const uBaseKeep = { value: 0 };
  const heatMeshes: HeatMeshEntry[] = [];
  const seenMats = new Set<THREE.Material>();
  const heatMats: HeatMatEntry[] = [];

  // 작은 의복 디테일은 열지도에서도 경계가 보이도록 원래 재질을 유지한다.
  const surfaces: Surface[] = [];
  const details = new Set([
    "mat_belt", "mat_buckle", "mat_button", "mat_jersey_trim", "mat_pants_stripe",
    "mat_sock_stripe", "mat_cleat_sole", "mat_cleat_accent",
  ]);
  for (const sm of skinnedMeshes) {
    const gname = groupNameOf(sm);
    const mat = sm.material as THREE.MeshStandardMaterial;
    const surface = prepareSurface(sm, gname);
    if (surface) surfaces.push(surface);
    if (["mat_cap", "mat_cleat_upper", "mat_jersey_trim", "mat_sock", "mat_pants_stripe"].includes(mat.name)) {
      mat.color.setHex(0x162945);
    }
    if (mat.name === "mat_sock_stripe") mat.color.setHex(0xc7493a);
    if (gname.startsWith("prop_") || ["eyes", "hair", "cap"].includes(gname) || details.has(mat.name)) continue;
    const posAttr = sm.geometry.getAttribute("position");
    // 얼굴은 몸통 열을 상속하지 않는다. 목 경계에서는 스키닝 가중치로 전환한다.
    const mask = new Float32Array(posAttr.count).fill(1);
    const headIndex = sm.skeleton.bones.findIndex((b) => b.name === "head");
    const { skinIndex, skinWeight } = sm.geometry.attributes;
    for (let i = 0; i < mask.length; i++) {
      for (let k = 0; k < 4; k++) {
        if (skinIndex.getComponent(i, k) === headIndex) mask[i] -= skinWeight.getComponent(i, k);
      }
    }
    sm.geometry.setAttribute("heatMask", new THREE.BufferAttribute(mask, 1));
    const colArr = new Float32Array(posAttr.count * 3);
    colArr.fill(1);
    const colAttr = new THREE.BufferAttribute(colArr, 3);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    sm.geometry.setAttribute("color", colAttr);
    heatMeshes.push({
      mesh: sm,
      skinBoneNames: sm.skeleton.bones.map((b) => b.name),
    });

    if (!seenMats.has(mat)) {
      const finish = surfaceFinish(mat.name);
      seenMats.add(mat);
      const phys = mat as THREE.MeshPhysicalMaterial;
      const origSheen = typeof phys.sheen === "number" ? phys.sheen : 0;
      const origMetalness = mat.metalness;
      mat.vertexColors = true;
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uHeatMix = uHeatMix;
        sh.uniforms.uGlow = uGlow;
        sh.uniforms.uBaseKeep = uBaseKeep;
        sh.vertexShader = sh.vertexShader.replace(
          "void main() {",
          "attribute float heatMask;\nvarying vec3 vRest;\nvarying float vHeatMask;\nvoid main() {\n vRest = position; vHeatMask = heatMask;",
        );
        sh.fragmentShader = sh.fragmentShader
          .replace("void main() {", "varying vec3 vRest;\nvarying float vHeatMask;\nuniform float uHeatMix;\nuniform float uGlow;\nuniform float uBaseKeep;\nvoid main() {")
          .replace(
            "#include <color_fragment>",
            `#ifdef USE_COLOR
              vec3 bcOrig = diffuseColor.rgb;
              ${finish}
              float bcPeak = max(vColor.r, max(vColor.g, vColor.b));
              vec3 bcHeat = vColor.rgb + bcOrig * uBaseKeep * (1.0 - bcPeak);
              diffuseColor.rgb = mix(bcOrig, bcHeat, uHeatMix * vHeatMask);
            #endif`,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `#include <emissivemap_fragment>
            #ifdef USE_COLOR
              totalEmissiveRadiance += vColor.rgb * uGlow * vHeatMask;
            #endif`,
          );
      };
      mat.customProgramCacheKey = () => `bc-player-heat-${finish ? mat.name : "base"}`;
      mat.needsUpdate = true;
      heatMats.push({ mat, origSheen, origMetalness });
    }
  }

  // 손가락 굽힘 축 및 손 로컬 좌표계 계산함 (추정 파지 자세용)
  const curlAxis = new Map<string, THREE.Vector3>();
  const thumbAxis = new Map<string, THREE.Vector3>();
  const handFrame = {} as Record<"l" | "r", HandFrame>;
  for (const s of ["l", "r"] as const) {
    const h = head.get(`hand_${s}`)!;
    const m1 = head.get(`middle_01_${s}`)!;
    const t1 = head.get(`thumb_01_${s}`)!;
    const t2 = head.get(`thumb_02_${s}`)!;
    const t3 = head.get(`thumb_03_${s}`)!;
    const p1 = head.get(`pinky_01_${s}`)!;
    const fwd = m1.clone().sub(h).normalize();
    const radRaw = t1.clone().sub(p1);
    const rad = radRaw.sub(fwd.clone().multiplyScalar(radRaw.dot(fwd))).normalize();
    const palmN = new THREE.Vector3().crossVectors(fwd, rad).normalize();
    if (s === "r") palmN.negate();
    handFrame[s] = { fwd, rad, palmN };

    // 엄지와 새끼손가락을 잇는 대각선 대신 손바닥에 직교하는 굽힘 평면을 사용한다.
    const axis = fwd.clone().cross(palmN).normalize();
    for (const b of bones) {
      if (/^(index|middle|ring|pinky)_0[123]_/.test(b.name) && b.name.endsWith(s)) {
        curlAxis.set(b.name, axis);
      }
    }
    // 엄지 맞섬(thumb_01) 및 안쪽 굽힘(thumb_02/03) 축 계산함
    const oppAxis = fwd.clone().multiplyScalar(s === "l" ? 1 : -1);
    thumbAxis.set(`thumb_01_${s}`, oppAxis);
    const tDir = t3.clone().sub(t1).normalize();
    const inward = palmN.clone().addScaledVector(rad, -0.55).normalize();
    const flexAxis = new THREE.Vector3().crossVectors(tDir, inward).normalize();
    thumbAxis.set(`thumb_02_${s}`, flexAxis.lengthSq() > 1e-6 ? flexAxis : oppAxis);
    const tTipDir = tail.get(`thumb_03_${s}`)!.clone().sub(t2).normalize();
    const flexTip = new THREE.Vector3().crossVectors(tTipDir, inward).normalize();
    thumbAxis.set(`thumb_03_${s}`, flexTip.lengthSq() > 1e-6 ? flexTip : flexAxis);
  }

  const crown = skinnedMeshes.map(m => m.material as THREE.MeshStandardMaterial).find(m => m.name === "mat_cap")!;
  const cap = headwear(false), helmet = headwear(true), glove = fieldGlove();
  bones[boneIndex.get("head")!].add(cap, helmet);
  const collar = jerseyCollar();
  const neck = bones[boneIndex.get("neck_01")!];
  collar.quaternion.copy(neck.getWorldQuaternion(new THREE.Quaternion())).invert();
  neck.add(collar);
  allMeshes.push(collar);
  const lace = cleatLaces();
  const laces = [lace, lace.clone()];
  bones[boneIndex.get("foot_l")!].add(laces[0]);
  bones[boneIndex.get("foot_r")!].add(laces[1]);
  laces[1].scale.x = -1;
  const rest: Rest = {
    bones,
    boneIndex,
    head,
    tail,
    localT,
    basisInv,
    heatMeshes,
    heatMats,
    allMeshes,
    glove, cap, helmet, laces, crown, surfaces,
    ball,
    bat,
    curlAxis,
    thumbAxis,
    handFrame,
    uHeatMix,
    uGlow,
    uBaseKeep,
  };
  return rest;
}

type VJointSparse = { idx: Uint16Array; w: Float32Array; start: Uint32Array };

type MeshPaintMap = {
  mesh: THREE.SkinnedMesh;
  skinSegIdx: Int16Array;
  skinFlowIdx: Int16Array;
  vJoint: VJointSparse;
};

type Ctx = {
  trial: Trial;
  sd: ReturnType<typeof sides>;
  rest: Rest;
  mode: ColorMode;
  segStats: { name: string; col: number; max: number }[];
  flow: FlowField;
  paintMaps: MeshPaintMap[];
  tMs: Float32Array | null;
  releaseMs: number;
  releaseFrame: number;
  tmp: { q: THREE.Quaternion; qi: THREE.Quaternion; p: THREE.Vector3; c: THREE.Color };
};

// 추정 손가락 굽힘 각도 반환함 (투구: 릴리스 전 공 파지 -> 릴리스 후 이완 / 타격: 양손 배트 파지)
function fingerCurlAmount(
  boneName: string,
  trial: Trial,
  sd: ReturnType<typeof sides>,
  tMs: number,
  releaseMs: number,
): number {
  const isR = boneName.endsWith("_r");
  const armSide = isR ? sd.armR : sd.armL;
  const isThumb = boneName.startsWith("thumb_");
  const isRingPinky = boneName.startsWith("ring_") || boneName.startsWith("pinky_");
  const phalanx = boneName.includes("_01_") ? 1 : boneName.includes("_02_") ? 2 : 3;

  if (trial.motionType === "swing") {
    // 타격: 양손 배트 손잡이 단단히 감쌈 (추정)
    if (isThumb) return phalanx === 1 ? 0.78 : phalanx === 2 ? 0.65 : 0.48;
    return phalanx === 1 ? 1.15 : phalanx === 2 ? 1.30 : 0.92;
  }

  // 투구 글러브 손: 글러브 내부 곡면에 맞춰 자연스럽게 오므림 (추정)
  if (armSide === "glove") {
    if (isThumb) return phalanx === 1 ? 0.14 : 0.12;
    return phalanx === 1 ? 0.16 : phalanx === 2 ? 0.24 : 0.18;
  }

  // 투구 던지는 손: 릴리스 직전 공 감싸기 -> 릴리스 후 자연 이완 (추정)
  const relax = Math.min(1, Math.max(0, (tMs - (releaseMs - 25)) / 50));
  let grip: number;
  let open: number;
  if (isThumb) {
    grip = phalanx === 1 ? 0.56 : phalanx === 2 ? 0.46 : 0.36;
    open = phalanx === 1 ? 0.14 : 0.10;
  } else if (isRingPinky) {
    grip = phalanx === 1 ? 0.92 : phalanx === 2 ? 1.05 : 0.72;
    open = phalanx === 1 ? 0.22 : phalanx === 2 ? 0.28 : 0.18;
  } else {
    grip = phalanx === 1 ? 0.54 : phalanx === 2 ? 0.70 : 0.52;
    open = phalanx === 1 ? 0.15 : phalanx === 2 ? 0.20 : 0.14;
  }
  return grip * (1 - relax) + open * relax;
}

// 한 프레임의 뼈 월드 회전(outQ)과 월드 위치(outP) 계산함
function solve(ctx: Ctx, f: number, S: number, fit: BodyFit, outQ: Float32Array, outP: Float32Array): boolean {
  const { trial, sd, rest, tmp, tMs, releaseMs } = ctx;
  const J = (n: string) => jointAt(trial, f, n);
  const M = (n: string) => markerAt(trial, f, n);

  const hipR = J(`${sd.legR}_hip`), hipL = J(`${sd.legL}_hip`);
  const shR = J(`${sd.armR}_shoulder`), shL = J(`${sd.armL}_shoulder`);
  const tp = J("thorax_prox"), td = J("thorax_dist");
  if (!hipR || !hipL || !shR || !shL || !tp || !td) return false;

  // 가슴 좌표(실측 마커 우선)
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

  // 골반 좌표(실측 마커 우선)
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

  const target: Record<string, Spec> = {};
  const pos: Record<string, V3 | null> = {};
  const fullForearmSpec: Record<string, Spec> = {};
  const limbDir: Record<string, V3> = {};

  target.pelvis = { dir: pUp, ref: mul(pRight, -1) };
  const neckBase = top ?? tp;
  // spine_01/02 보간에 실제 가슴 축(cUp) 사용함 (기존 NaN 폴백 버그 수정)
  const chestTarget: Spec = { dir: cUp, ref: mul(cRight, -1) };
  target.spine_03 = chestTarget;

  const lf = M("LFHD"), rf = M("RFHD"), lb = M("LBHD"), rb = M("RBHD");
  const hcen = avg(lf, rf, lb, rb);
  if (hcen && lf && rf && lb && rb) {
    const hr = norm(sub(add(rf, rb), add(lf, lb)));
    const nh = sub(hcen, neckBase);
    // 목 회전은 몸통과 머리 중간 방향으로 배분해 목 비틀림 완화함
    const neckRef = norm(add(mul(cRight, -1), mul(hr, -1)));
    target.neck_01 = { dir: nh, ref: neckRef };
    // 고개 숙임은 목의 기울기와 분리해 앞·뒤 마커가 만드는 평면에서 구한다.
    const up = cross(hr, sub(mid(lf, rf), mid(lb, rb)));
    // 마커 부착 각도가 선수마다 달라 목→머리 중심 축과 절반씩 섞어 추정한다.
    const headUp = len(up) > 1e-5 ? add(norm(up), norm(nh)) : nh;
    // 마커 평면의 위쪽 경사를 그대로 시선에 적용하면 투구 때 턱이 들린다.
    // 좌우 방향과 옆 기울기는 유지하고 위쪽 경사만 완만하게 감쇠한다.
    const forward = norm(cross(headUp, hr));
    const lift = Math.asin(THREE.MathUtils.clamp(forward[1], 0, 1));
    const correction = 0.85 * (lift - 0.08 * Math.tanh(lift / 0.08));
    const adjusted = add(mul(norm(headUp), Math.cos(correction)), mul(forward, Math.sin(correction)));
    target.head = { dir: adjusted, ref: mul(hr, -1) };
  }

  const bh = trial.motionType === "swing" ? J("bat_handle") : null;
  const bs = trial.motionType === "swing" ? J("bat_sweet_spot") : null;
  const batAxis = bh && bs && len(sub(bs, bh)) > 0.05 ? { h: bh, d: norm(sub(bs, bh)) } : null;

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
    if (el && wc) pos[`lowerarm_twist_01_${s}`] = mid(el, wc);
    if (sh && el && wr) {
      const up = norm(sub(el, sh));
      const fo = norm(sub(wr, el));
      limbDir[`upperarm_${s}`] = up;
      limbDir[`lowerarm_${s}`] = fo;
      const bend = sub(fo, mul(up, dot(fo, up)));
      const w = Math.min(1, len(bend) / 0.25);
      const ref = norm(add(mul(norm(bend), w), mul(cFwd, 1 - w)));
      target[`upperarm_${s}`] = { dir: up, ref };
      const radial = wa && wb ? sub(wa, wb) : null;
      const foSpec = radial ? { dir: fo, ref: radial } : null;
      target[`lowerarm_${s}`] = foSpec;
      fullForearmSpec[s] = foSpec;
      const tip = fin ?? hd;
      if (tip && wc) target[`hand_${s}`] = { dir: sub(tip, wc), ref: radial ?? ortho(ref, fo) };
      // 타격 손(추정): 실측 배트 축을 손바닥 쪽으로 감싸도록 손 방향 맞춤
      // 손목 → 배트 축 수직 방향을 손가락 방향으로, 배트 끝 방향을 엄지 쪽으로 둠
      if (batAxis && wc) {
        const toAxis = sub(add(batAxis.h, mul(batAxis.d, dot(sub(wc, batAxis.h), batAxis.d))), wc);
        const dist = len(toAxis);
        if (dist > 0.01 && dist < 0.25) {
          // 손잡이 반지름과 손바닥 두께만큼 중심축에서 물러나 손등 관통을 줄인다.
          const aim = norm(toAxis);
          const palm = mul(cross(aim, batAxis.d), s === "l" ? 1 : -1);
          const angle = Math.asin(Math.min(0.5, (0.032 * S) / dist));
          const grip = sub(mul(aim, Math.cos(angle)), mul(palm, Math.sin(angle)));
          target[`hand_${s}`] = { dir: grip, ref: batAxis.d };
        }
      }
    }

    const hp = s === "r" ? hipR : hipL;
    const kn = J(`${legSide}_knee`), an = J(`${legSide}_ankle`);
    pos[`thigh_${s}`] = hp;
    pos[`calf_${s}`] = kn;
    pos[`foot_${s}`] = an;
    if (kn && an) {
      const th = norm(sub(kn, hp));
      const sk = norm(sub(an, kn));
      limbDir[`thigh_${s}`] = th;
      const bend = sub(sk, mul(th, dot(sk, th)));
      const w = Math.min(1, len(bend) / 0.2);
      const ref = norm(add(mul(norm(bend), w), mul(pFwd, -(1 - w))));
      target[`thigh_${s}`] = { dir: th, ref };
      // 허벅지 축에서 정강이 축으로 기준 방향도 함께 회전시켜 90° 굴곡에서 반전을 막는다.
      const kneeRotation = new THREE.Quaternion().setFromUnitVectors(v3(th), v3(sk));
      const calfRef = v3(ortho(ref, th)).applyQuaternion(kneeRotation);
      target[`calf_${s}`] = { dir: sk, ref: arr(calfRef) };
      const toe = M(`${P}TOE`), lat = M(`${P}ANK`), med = M(`${P}MANK`);
      // 뒤꿈치→발끝은 발등 뼈와 달리 신발의 전방 축에 대응한다.
      const shoeRest = () => basisQuat([0, 0, 1], [s === "l" ? 1 : -1, 0, 0]).invert();
      if (toe) {
        const side = lat && med ? sub(lat, med) : mul(pRight, s === "r" ? 1 : -1);
        const heel = M(`${P}HEE`);
        if (heel && len(sub(toe, heel)) > 0.05) {
          target[`foot_${s}`] = { dir: sub(toe, heel), ref: side, restBasis: shoeRest() };
        } else {
          target[`foot_${s}`] = { dir: sub(toe, an), ref: side };
        }
      } else {
        // 발 마커 없음(시각화용 추정): 심플 모형과 같은 규칙으로 발 앞 방향 추정
        // 추정이 없으면 발이 정강이 기울기를 그대로 따라 발끝이 바닥을 향함(swing-268_* 팔로스루)
        const est = estimateFoot(hp, kn, an, pFwd, S);
        target[`foot_${s}`] = { dir: sub(est.toe, est.heel), ref: mul(pRight, s === "r" ? 1 : -1), restBasis: shoeRest() };
      }
    }
  }

  const nowMs = tMs ? tMs[f] ?? 0 : 0;
  const wq = new Map<string, THREE.Quaternion>();
  const wp = new Map<string, THREE.Vector3>();
  const forearmSwing = new Map<string, THREE.Quaternion>();
  const forearmFull = new Map<string, THREE.Quaternion>();
  const hipMid = mid(hipR, hipL);

  for (let bi = 0; bi < rest.bones.length; bi++) {
    const b = rest.bones[bi];
    const parent = b.parent as THREE.Bone;
    const pq = (parent && wq.get(parent.name)) || new THREE.Quaternion();
    const pp = (parent && wp.get(parent.name)) || new THREE.Vector3();
    const n = b.name;

    // 위치 계산 (실측 관절은 그대로 배치함)
    const offset = rest.localT.get(n)!.clone().multiplyScalar(S);
    // 척추를 따라 추정하는 길이만 보정하고 실측 관절은 그대로 둔다.
    if (n.startsWith("spine_") || n.startsWith("clavicle_") || n === "neck_01") offset.y *= 1 + fit.trunk;
    let P = pp.clone().add(offset.applyQuaternion(pq));
    if (n === "pelvis") {
      const restHipMid = rest.head.get("thigh_l")!.clone().add(rest.head.get("thigh_r")!).multiplyScalar(0.5);
      const off = rest.head.get("pelvis")!.clone().sub(restHipMid).multiplyScalar(S);
      const q = target.pelvis ? basisQuat(target.pelvis.dir, target.pelvis.ref).multiply(rest.basisInv.get("pelvis")!) : pq;
      P = v3(hipMid).add(off.applyQuaternion(q));
    } else if (n === "head" && hcen && target.head) {
      // 머리뼈 원점은 마커 중심보다 아래에 있다. 목 길이 보정은 3 cm 이내로 제한한다.
      const anchor = v3(hcen).addScaledVector(v3(norm(target.head.dir)), -0.065 * S);
      P.add(anchor.sub(P).multiplyScalar(0.55).clampLength(0, 0.03 * S));
    } else if (pos[n]) {
      P = v3(pos[n]!);
    }

    // 회전 계산
    let Q = pq.clone();
    // 쇄골 시작점은 흉곽 회전이 적용된 뒤에만 알 수 있다.
    const spec = n.startsWith("clavicle_")
      ? { dir: sub(n.endsWith("_r") ? shR : shL, arr(P)), ref: cUp }
      : target[n];
    const inv = spec?.restBasis ?? rest.basisInv.get(n);

    if (n.startsWith("upperarm_twist_01_")) {
      // 어깨 비틀림 분산(추정): 쇄골 기준 스윙에 상완 축 비틀림 35%만 적용해 캔디래퍼 방지함
      const s = n.slice(-1);
      const clavQ = wq.get(`clavicle_${s}`) ?? pq;
      const upperQ = wq.get(`upperarm_${s}`) ?? pq;
      const uDir = limbDir[`upperarm_${s}`];
      if (uDir) {
        const restDir = rest.tail.get(`upperarm_${s}`)!.clone().sub(rest.head.get(`upperarm_${s}`)!).normalize().applyQuaternion(clavQ);
        const swing = new THREE.Quaternion().setFromUnitVectors(restDir, v3(uDir)).multiply(clavQ);
        if (swing.dot(upperQ) < 0) swing.set(-swing.x, -swing.y, -swing.z, -swing.w);
        Q = swing.slerp(upperQ, 0.35);
      } else {
        Q = upperQ.clone();
      }
    } else if (n.startsWith("lowerarm_twist_01_")) {
      // 아래팔 비틀림 분산(추정): 전완 중간에서 회내/회외 60% 적용해 팔꿈치·손목 꼬임 완화함
      const s = n.slice(-1);
      const sw = forearmSwing.get(s);
      const fl = forearmFull.get(s);
      if (sw && fl) {
        Q = sw.clone().slerp(fl, 0.60);
      } else {
        Q = pq.clone();
      }
    } else if (n.startsWith("thigh_twist_01_")) {
      // 고관절 비틀림 분산(추정): 골반 기준 스윙에 대퇴 축 비틀림 35%만 적용함
      const s = n.slice(-1);
      const pelvQ = wq.get("pelvis") ?? pq;
      const thighQ = wq.get(`thigh_${s}`) ?? pq;
      const tDir = limbDir[`thigh_${s}`];
      if (tDir) {
        const restDir = rest.tail.get(`thigh_${s}`)!.clone().sub(rest.head.get(`thigh_${s}`)!).normalize().applyQuaternion(pelvQ);
        const swing = new THREE.Quaternion().setFromUnitVectors(restDir, v3(tDir)).multiply(pelvQ);
        if (swing.dot(thighQ) < 0) swing.set(-swing.x, -swing.y, -swing.z, -swing.w);
        Q = swing.slerp(thighQ, 0.35);
      } else {
        Q = thighQ.clone();
      }
    } else if (n === "spine_03" && spec) {
      Q = basisQuat(sub(neckBase, arr(P)), spec.ref).multiply(inv!);
    } else if (spec && inv && spec.dir.every(Number.isFinite) && len(spec.dir) > 1e-6) {
      Q = basisQuat(spec.dir, spec.ref).multiply(inv);
      if (n.startsWith("lowerarm_")) {
        const s = n.slice(-1);
        const restDir = rest.tail.get(n)!.clone().sub(rest.head.get(n)!).normalize().applyQuaternion(pq);
        const aim = new THREE.Quaternion().setFromUnitVectors(restDir, v3(norm(spec.dir))).multiply(pq);
        if (aim.dot(Q) < 0) aim.set(-aim.x, -aim.y, -aim.z, -aim.w);
        forearmSwing.set(s, aim.clone());
        forearmFull.set(s, Q.clone());
        // 팔꿈치 쪽 아래팔 본은 비틀림 15%만 받아 팔꿈치 접힘 왜곡 최소화함
        Q = aim.slerp(Q, 0.15);
      }
    } else if (n === "spine_01" || n === "spine_02" || n === "neck_01") {
      const a = wq.get("pelvis") ?? pq;
      const cq = basisQuat(chestTarget.dir, chestTarget.ref).multiply(rest.basisInv.get("spine_03")!);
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
      const amt = fingerCurlAmount(n, trial, sd, nowMs, releaseMs);
      Q = pq.clone().multiply(tmp.q.setFromAxisAngle(rest.curlAxis.get(n)!, amt));
    } else if (rest.thumbAxis.has(n)) {
      const amt = fingerCurlAmount(n, trial, sd, nowMs, releaseMs);
      Q = pq.clone().multiply(tmp.q.setFromAxisAngle(rest.thumbAxis.get(n)!, amt));
    } else if (!inv || !spec) {
      const nextName = n.startsWith("lowerarm_") ? `hand_${n.slice(-1)}` : null;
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

// 에너지 모드는 heatColor(파랑→노랑→빨강), 힘 전달 모드는 lib/flow.ts thermal(), 지면 반력 모드는 회색 한 가지로 피부·의류 메시를 칠함
function paint(ctx: Ctx, f: number) {
  const { trial, mode, segStats, flow, paintMaps } = ctx;
  if (mode === "plain") return;

  if (mode === "grf") {
    // 지면 반력 모드: 온몸 한 가지 회색(화살표 강조용)
    for (const pm of paintMaps) {
      const col = pm.mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
      const out = col.array as Float32Array;
      for (let i = 0; i < col.count; i++) {
        out[i * 3] = GRF_BODY.r;
        out[i * 3 + 1] = GRF_BODY.g;
        out[i * 3 + 2] = GRF_BODY.b;
      }
      col.needsUpdate = true;
    }
  } else if (mode === "energy") {
    const ratios = segStats.map((s) => {
      if (s.col < 0 || s.max <= 0) return -1;
      const r = value(trial, f, s.col) / s.max;
      return Number.isNaN(r) ? 0 : r;
    });
    const c = new THREE.Color();
    for (const pm of paintMaps) {
      const geo = pm.mesh.geometry;
      const si = geo.getAttribute("skinIndex") as THREE.BufferAttribute;
      const sw = geo.getAttribute("skinWeight") as THREE.BufferAttribute;
      const col = geo.getAttribute("color") as THREE.BufferAttribute;
      const out = col.array as Float32Array;
      const map = pm.skinSegIdx;
      const n = col.count;
      for (let i = 0; i < n; i++) {
        let r = 0, g = 0, bl = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w <= 0) continue;
          const idx = map[si.getComponent(i, k)];
          const ratio = idx >= 0 ? ratios[idx] : -1;
          if (ratio < 0) {
            r += w * 0.22;
            g += w * 0.22;
            bl += w * 0.22;
          } else {
            heatColor(ratio, c);
            r += w * c.r;
            g += w * c.g;
            bl += w * c.b;
          }
        }
        out[i * 3] = r;
        out[i * 3 + 1] = g;
        out[i * 3 + 2] = bl;
      }
      col.needsUpdate = true;
    }
  } else if (mode === "flow") {
    const ns = flow.segs.length;
    const nj = flow.joints.length;
    const c = { r: 0, g: 0, b: 0 };
    for (const pm of paintMaps) {
      const geo = pm.mesh.geometry;
      const si = geo.getAttribute("skinIndex") as THREE.BufferAttribute;
      const sw = geo.getAttribute("skinWeight") as THREE.BufferAttribute;
      const col = geo.getAttribute("color") as THREE.BufferAttribute;
      const out = col.array as Float32Array;
      const fMap = pm.skinFlowIdx;
      const vj = pm.vJoint;
      const n = col.count;
      for (let i = 0; i < n; i++) {
        let hs = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w <= 0) continue;
          const j = fMap[si.getComponent(i, k)];
          if (j >= 0) hs += w * flow.seg[f * ns + j];
        }
        let hj = 0;
        for (let q = vj.start[i]; q < vj.start[i + 1]; q++) {
          hj = Math.max(hj, vj.w[q] * flow.joint[f * nj + vj.idx[q]]);
        }
        const h = Math.pow(1 - (1 - 0.85 * hs) * (1 - 0.8 * hj), 1.6);
        thermal(h, c);
        out[i * 3] = c.r;
        out[i * 3 + 1] = c.g;
        out[i * 3 + 2] = c.b;
      }
      col.needsUpdate = true;
    }
  }
}

// 색 모드 전환 시 셰이더 유니폼 및 원단 sheen·금속성 토글함
function setLook(rest: Rest, mode: ColorMode) {
  rest.uHeatMix.value = mode === "plain" ? 0 : 1;
  rest.uGlow.value = mode === "flow" ? 0.32 : 0;
  // 지면 반력 모드는 회색 위에 유니폼 결을 조금 남김
  rest.uBaseKeep.value = mode === "flow" ? 0.14 : mode === "grf" ? 0.3 : 0;
  for (const hm of rest.heatMats) {
    const phys = hm.mat as THREE.MeshPhysicalMaterial;
    if (typeof phys.sheen === "number") {
      phys.sheen = mode === "plain" ? hm.origSheen : 0;
    }
    hm.mat.metalness = mode === "plain" ? hm.origMetalness : 0;
  }
}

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

// 메시 정점별 근접 관절 가우시안 열 가중치 사전 계산함
function meshJointWeights(mesh: THREE.SkinnedMesh, rest: Rest, flow: FlowField, sd: ReturnType<typeof sides>): VJointSparse {
  const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
  const centers = flow.joints.map((j) => {
    const b = boneOfJoint(j.key, sd);
    return b ? rest.head.get(b) ?? null : null;
  });
  const r2 = 2 * 0.08 * 0.08;
  const idx: number[] = [];
  const w: number[] = [];
  const start = new Uint32Array(pos.count + 1);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    start[i] = idx.length;
    p.fromBufferAttribute(pos, i);
    for (let j = 0; j < centers.length; j++) {
      const c = centers[j];
      if (!c) continue;
      const g = Math.exp(-p.distanceToSquared(c) / r2);
      if (g > 0.05) {
        idx.push(j);
        w.push(g);
      }
    }
  }
  start[pos.count] = idx.length;
  return { idx: Uint16Array.from(idx), w: Float32Array.from(w), start };
}

function segmentOfBone(name: string, sd: ReturnType<typeof sides>): string {
  const arm = (s: "l" | "r") => (s === "r" ? sd.armR : sd.armL);
  const leg = (s: "l" | "r") => (s === "r" ? sd.legR : sd.legL);
  const s = name.slice(-1) as "l" | "r";
  if (name === "pelvis" || name === "spine_01" || name === "Root") return "pelvis";
  if (name.startsWith("spine") || name.startsWith("neck") || name === "head" || name.startsWith("clavicle")) return "torso";
  if (name.startsWith("thigh_")) return `thigh_${leg(s)}`;
  if (name.startsWith("calf_") || name.startsWith("foot_") || name.startsWith("ball_")) return `shank_${leg(s)}`;
  if (name.startsWith("upperarm_")) return `upper_arm_${arm(s)}`;
  if (name.startsWith("lowerarm_")) return `forearm_${arm(s)}`;
  return `hand_${arm(s)}`;
}

type Motion = { fit: BodyFit; S: number; Q: Float32Array; P: Float32Array; ok: Uint8Array; nb: number };

// 전체 프레임 자세를 사전 계산하고 가우시안 시간 평활화 적용함
function precompute(ctx: Ctx): Motion {
  const { trial, rest, sd } = ctx;
  const n = trial.header.frames;
  const nb = rest.bones.length;
  const legLen = (h: V3 | null, k: V3 | null, a: V3 | null) => (h && k && a ? len(sub(h, k)) + len(sub(k, a)) : NaN);
  const model =
    rest.head.get("thigh_l")!.distanceTo(rest.head.get("calf_l")!) +
    rest.head.get("calf_l")!.distanceTo(rest.head.get("foot_l")!);
  const samples: number[] = [], chest: number[] = [], hips: number[] = [], trunk: number[] = [];
  for (let f = 0; f < n; f += 10) {
    const hl = jointAt(trial, f, "lead_hip"), hr = jointAt(trial, f, "rear_hip");
    const sl = jointAt(trial, f, `${sd.armL}_shoulder`), sr = jointAt(trial, f, `${sd.armR}_shoulder`);
    const neck = jointAt(trial, f, "thorax_prox");
    if (hl && hr) {
      hips.push(len(sub(hl,hr)));
      if (neck) trunk.push(len(sub(neck,mid(hl,hr))));
    }
    if (sl && sr) chest.push(len(sub(sl,sr)));
    for (const side of [sd.legL, sd.legR]) {
      const L = legLen(jointAt(trial, f, `${side}_hip`), jointAt(trial, f, `${side}_knee`), jointAt(trial, f, `${side}_ankle`));
      if (Number.isFinite(L)) samples.push(L);
    }
  }
  samples.sort((a, b) => a - b);
  const S = samples.length ? Math.min(1.3, Math.max(0.85, samples[samples.length >> 1] / model)) : 1;

  const width = (bone: string) => rest.head.get(bone+"_l")!.distanceTo(rest.head.get(bone+"_r")!) * S;
  const hipCenter = rest.head.get("thigh_l")!.clone().lerp(rest.head.get("thigh_r")!, 0.5);
  const fit: BodyFit = {
    chest: fitRatio(chest, width("upperarm"), 0.16, 0.045),
    hips: fitRatio(hips, width("thigh"), 0.08, 0.025),
    trunk: fitRatio(trunk, hipCenter.distanceTo(rest.head.get("neck_01")!) * S, 0.7, 0.08),
  };
  const rawQ = new Float32Array(n * nb * 4);
  const rawP = new Float32Array(n * nb * 3);
  const ok = new Uint8Array(n);
  for (let f = 0; f < n; f++) {
    ok[f] = solve(ctx, f, S, fit, rawQ.subarray(f * nb * 4, (f + 1) * nb * 4), rawP.subarray(f * nb * 3, (f + 1) * nb * 3)) ? 1 : 0;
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
        const sgn =
          rawQ[o] * rawQ[c] + rawQ[o + 1] * rawQ[c + 1] + rawQ[o + 2] * rawQ[c + 2] + rawQ[o + 3] * rawQ[c + 3] < 0 ? -1 : 1;
        qx += sgn * wk * rawQ[o];
        qy += sgn * wk * rawQ[o + 1];
        qz += sgn * wk * rawQ[o + 2];
        qw += sgn * wk * rawQ[o + 3];
        const op = (g * nb + b) * 3;
        px += wk * rawP[op];
        py += wk * rawP[op + 1];
        pz += wk * rawP[op + 2];
        ws += wk;
      }
      const qn = Math.hypot(qx, qy, qz, qw) || 1;
      Q.set([qx / qn, qy / qn, qz / qn, qw / qn], c);
      P.set([px / ws, py / ws, pz / ws], (f * nb + b) * 3);
    }
  }
  return { fit, S, Q, P, ok, nb };
}

const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _pp = new THREE.Vector3();
const _vx = new THREE.Vector3();
const _vy = new THREE.Vector3();
const _vz = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _ballOff = new THREE.Vector3();

// 평활화된 관절 위치로부터 팔·무릎 굽힘과 팔 들림 정도를 구한다. 근활성도와 무관한 시각 보정이다.
function deform(rest: Rest, motion: Motion, f: number) {
  const flex: PoseWeights = { arm: {l:0,r:0}, leg: {l:0,r:0}, reach: {l:0,r:0} };
  const point = (name: string, out: THREE.Vector3) =>
    out.fromArray(motion.P, (f*motion.nb + rest.boneIndex.get(name)!)*3);
  const bend = (a: string, b: string, c: string) => {
    point(b, _vy);
    const cos = point(a, _vx).sub(_vy).normalize().dot(point(c, _vz).sub(_vy).normalize());
    return THREE.MathUtils.smoothstep(cos, -0.96, 0.5);
  };
  for (const side of ["l", "r"] as const) {
    flex.arm[side] = bend("upperarm_"+side, "lowerarm_"+side, "hand_"+side);
    flex.leg[side] = bend("thigh_"+side, "calf_"+side, "foot_"+side);
    const up = point("neck_01", _vx).sub(point("pelvis", _vy)).normalize();
    const arm = point("lowerarm_"+side, _vz).sub(point("upperarm_"+side, _vy)).normalize();
    flex.reach[side] = THREE.MathUtils.smoothstep(up.dot(arm), -0.8, 0.35);
  }
  for (const surface of rest.surfaces) poseSurface(surface, motion.fit, flex);
}

// 사전 계산된 월드 자세를 뼈와 소품(글러브·야구공·배트)에 적용함
function apply(ctx: Ctx, motion: Motion, f: number) {
  const { rest, trial, sd, releaseFrame, tMs, releaseMs } = ctx;
  const visible = Boolean(motion.ok[f]);
  const isPitch = trial.motionType === "pitch";
  const gloveSide = sd.armL === "glove" ? "l" : "r";
  const throwSide = sd.armR === "throw" ? "r" : "l";

  for (const m of rest.allMeshes) m.visible = visible;
  rest.cap.visible = visible && isPitch;
  rest.helmet.visible = visible && !isPitch;
  for (const lace of rest.laces) lace.visible = visible;
  rest.glove.visible = visible && isPitch;
  const hand = rest.bones[rest.boneIndex.get(`hand_${gloveSide}`)!];
  if (isPitch && rest.glove.parent !== hand) {
    const { rad, fwd, palmN } = rest.handFrame[gloveSide];
    hand.add(rest.glove);
    rest.glove.matrixAutoUpdate = false;
    rest.glove.matrix.makeBasis(rad, fwd, palmN);
    rest.glove.matrixWorldNeedsUpdate = true;
  }
  if (rest.ball) rest.ball.visible = false;
  if (rest.bat) rest.bat.visible = false;
  if (!visible) return;

  rest.crown.roughness = isPitch ? 0.8 : 0.29;
  deform(rest, motion, f);
  const { Q, P, nb, S } = motion;

  for (let bi = 0; bi < nb; bi++) {
    const b = rest.bones[bi];
    const o = f * nb + bi;
    _q.fromArray(Q, o * 4);
    _p.fromArray(P, o * 3);
    const pi = b.parent?.isObject3D ? rest.boneIndex.get(b.parent.name) : undefined;
    if (pi === undefined) {
      b.quaternion.copy(_q);
      b.position.copy(_p);
      b.scale.setScalar(S);
      continue;
    }
    const po = f * nb + pi;
    _pq.fromArray(Q, po * 4).invert();
    _pp.fromArray(P, po * 3);
    b.quaternion.copy(_pq).multiply(_q);
    b.position.copy(_p.sub(_pp).applyQuaternion(_pq).divideScalar(S));
  }

  // 야구공(추정 위치): 투구 릴리스 프레임까지 던지는 손바닥·손가락 사이에 배치, 릴리스 이후 숨김
  if (rest.ball && isPitch && f <= releaseFrame) {
    const hi = rest.boneIndex.get(`hand_${throwSide}`);
    if (hi !== undefined) {
      const ho = f * nb + hi;
      _q.fromArray(Q, ho * 4);
      _p.fromArray(P, ho * 3);
      const hf = rest.handFrame[throwSide];
      const nowMs = tMs ? tMs[f] ?? 0 : 0;
      const rollOff = Math.min(1, Math.max(0, (nowMs - (releaseMs - 20)) / 20));
      _ballOff
        .set(0, 0, 0)
        .addScaledVector(hf.fwd, (0.104 + 0.018 * rollOff) * S)
        .addScaledVector(hf.palmN, 0.039 * S)
        .addScaledVector(hf.rad, 0.010 * S)
        .applyQuaternion(_q);
      rest.ball.position.copy(_p).add(_ballOff);
      rest.ball.quaternion.copy(_q);
      rest.ball.scale.setScalar(1);
      rest.ball.visible = true;
    }
  }

  // 배트(실측 bat_handle·bat_sweet_spot 기준 배치)
  if (rest.bat && trial.motionType === "swing") {
    const bp = batPose(trial, f);
    if (bp?.visible) {
      _vx.set(...bp.x);
      _vy.set(...bp.y);
      _vz.set(...bp.z);
      _m4.makeBasis(_vx, _vy, _vz);
      rest.bat.quaternion.setFromRotationMatrix(_m4);
      rest.bat.position.set(...bp.origin);
      rest.bat.scale.set(...bp.scale);
      rest.bat.visible = true;
    }
  }
}

type Props = { trial: Trial; frameRef: RefObject<number>; mode: ColorMode; flow: FlowField; onPick: (segment: string) => void };

export default function HumanBody({ trial, frameRef, mode, flow, onPick }: Props) {
  const gltf = useGLTF(URL);
  const { scene, rest } = useMemo(() => {
    const scene = playerInstance(gltf.scene);
    const rest = getRest(scene, (gltf.parser.json.extras?.bone_tails ?? {}) as Record<string, number[]>);
    return { scene, rest };
  }, [gltf]);
  useEffect(() => () => disposePlayer(scene, rest.glove), [scene, rest]);
  const sd = useMemo(() => sides(trial), [trial]);
  const tMs = useMemo(() => series(trial, "t_ms"), [trial]);
  const releaseMs = trial.header.events_ms.ball_release ?? 0;
  const releaseFrame = useMemo(() => frameAtTime(trial, releaseMs), [trial, releaseMs]);

  const segStats = useMemo(() => {
    const names = [...new Set(rest.bones.map((b) => segmentOfBone(b.name, sd)))];
    return names.map((n) => {
      const s = series(trial, `ke_${n}`);
      let max = 0;
      if (s) for (const v of s) if (!Number.isNaN(v) && v > max) max = v;
      return { name: n, col: trial.col(`ke_${n}`), max };
    });
  }, [rest, sd, trial]);

  const paintMaps = useMemo<MeshPaintMap[]>(() => {
    const segIdxByName = new Map(segStats.map((s, i) => [s.name, i]));
    return rest.heatMeshes.map((hm) => {
      const skinSegIdx = new Int16Array(hm.skinBoneNames.length);
      const skinFlowIdx = new Int16Array(hm.skinBoneNames.length);
      for (let i = 0; i < hm.skinBoneNames.length; i++) {
        const seg = segmentOfBone(hm.skinBoneNames[i], sd);
        skinSegIdx[i] = segIdxByName.get(seg) ?? -1;
        skinFlowIdx[i] = flow.segs.indexOf(seg);
      }
      return {
        mesh: hm.mesh,
        skinSegIdx,
        skinFlowIdx,
        vJoint: meshJointWeights(hm.mesh, rest, flow, sd),
      };
    });
  }, [rest, sd, segStats, flow]);

  useEffect(() => {
    setLook(rest, mode);
  }, [mode, rest]);

  const tmp = useMemo(
    () => ({ q: new THREE.Quaternion(), qi: new THREE.Quaternion(), p: new THREE.Vector3(), c: new THREE.Color() }),
    [],
  );

  const ctx = useMemo<Ctx>(
    () => ({ trial, sd, rest, mode, segStats, flow, paintMaps, tMs, releaseMs, releaseFrame, tmp }),
    [trial, sd, rest, mode, segStats, flow, paintMaps, tMs, releaseMs, releaseFrame, tmp],
  );

  // 자세 사전 계산(색 모드와 독립)
  const motion = useMemo(
    () => precompute({ trial, sd, rest, mode: "plain", segStats, flow, paintMaps, tMs, releaseMs, releaseFrame, tmp }),
    [trial, sd, rest, segStats, flow, paintMaps, tMs, releaseMs, releaseFrame, tmp],
  );

  const lastPainted = useRef<{ f: number; mode: ColorMode; motion: Motion | null }>({ f: -1, mode: "plain", motion: null });

  useFrame(() => {
    const f = Math.max(0, Math.min(trial.header.frames - 1, Math.round(frameRef.current ?? 0)));
    const lp = lastPainted.current;
    if (lp.f === f && lp.mode === mode && lp.motion === motion) return;
    // 지면 반력 모드 색은 시간과 무관해 모드가 바뀔 때만 칠함
    const repaint = mode !== "grf" || lp.mode !== mode;
    lp.f = f;
    lp.mode = mode;
    lp.motion = motion;
    apply(ctx, motion, f);
    if (repaint) paint(ctx, f);
  });

  // 화면상의 좌표가 아닌 클릭한 삼각형의 스키닝 가중치로 부위를 결정한다.
  function pick(e: ThreeEvent<MouseEvent>) {
    if (e.delta > 4 || !e.face) return;
    const mesh = e.object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible || !mesh.parent?.visible) return;
    const {skinWeight, skinIndex} = mesh.geometry.attributes;
    const weights = new Map<string, number>();
    for (const i of [e.face.a,e.face.b,e.face.c]) {
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(i,j);
        if (!w) continue;
        const name = mesh.skeleton.bones[skinIndex.getComponent(i,j)].name;
        if (name === "head" || name.startsWith("neck") || name.startsWith("foot_") || name.startsWith("ball_")) continue;
        const key = segmentOfBone(name,sd);
        weights.set(key,(weights.get(key) ?? 0) + w);
      }
    }
    const best = [...weights].sort((a,b) => b[1]-a[1])[0];
    e.stopPropagation();
    if (best && best[1] > 1 && trial.col("ke_"+best[0]) >= 0) onPick(best[0]);
  }

  return <primitive object={scene} onClick={pick} />;
}
