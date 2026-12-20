"use client";

// 3D 장면입니다. lib/rig.ts가 만든 사람 형태 부위(근육 윤곽 회전체)를 관절 위치에 맞춰 놓습니다.
// 분절 색: 그 시점의 운동 에너지 ÷ 그 분절의 최고 운동 에너지(파랑 → 노랑 → 빨강).
// 화살표: 지면 반력(체중 배수). 1 BW = 0.35 m 길이입니다.

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, Lightformer, OrbitControls } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import HumanBody from "./HumanBody";
import FlowPath from "./FlowPath";
import SwingPath from "./SwingPath";
import { flowField, thermal, type FlowField } from "@/lib/flow";
import * as THREE from "three";
import { matchFrames, type PoseReference } from "@/lib/poseComparison";
import { frameAtTime, jointAt, markerAt, series, value, type Trial } from "@/lib/trial";
import { COP_ALONG, footPrefix, forceSigns, SOLE_BELOW_MARKER } from "@/lib/grf";
import { buildRig, mid, sides, type Pose, type Shape, type V3 } from "@/lib/rig";

const COLD = new THREE.Color("#3b82f6");
const WARM = new THREE.Color("#f6c445");
const HOT = new THREE.Color("#ef4444");
const UP = new THREE.Vector3(0, 1, 0);
const N_PER_BW = 0.35;

// 에너지 모드 색: 파랑 → 노랑 → 빨강 (힘 전달 모드는 lib/flow.ts thermal 사용)
export function heatColor(ratio: number, out: THREE.Color) {
  const r = Math.min(1, Math.max(0, ratio));
  return r < 0.5 ? out.copy(COLD).lerp(WARM, r * 2) : out.copy(WARM).lerp(HOT, (r - 0.5) * 2);
}

const SKIN = new THREE.Color("#cdbba7");
const JOINT = new THREE.Color("#52525b");
// 지면 반력 모드: 몸은 무채색으로 낮추고 반력 화살표만 강조
export const GRF_BODY = new THREE.Color("#5c5c70");

type Profile = [number, number][];
const PROFILES: Record<Shape, Profile> = {
  pelvis: [[0, 0], [0.7, 0.05], [0.95, 0.3], [1, 0.6], [0.85, 0.9], [0, 1]],
  abdomen: [[0, 0], [0.95, 0.04], [0.88, 0.5], [0.95, 0.96], [0, 1]],
  chest: [[0, 0], [0.8, 0.02], [0.88, 0.2], [1, 0.6], [0.95, 0.85], [0.7, 0.97], [0, 1]],
  neck: [[0, 0], [1, 0.02], [0.9, 0.5], [1, 0.98], [0, 1]],
  head: [[0, 0], [0.45, 0.02], [0.62, 0.14], [0.74, 0.3], [1, 0.55], [0.95, 0.8], [0.6, 0.96], [0, 1]],
  clavicle: [[0, 0], [0.9, 0.05], [1, 0.5], [0.9, 0.95], [0, 1]],
  upper_arm: [[0, 0], [0.75, 0.03], [0.95, 0.15], [1, 0.4], [0.85, 0.75], [0.7, 0.95], [0, 1]],
  forearm: [[0, 0], [0.8, 0.03], [1, 0.2], [0.85, 0.55], [0.6, 0.9], [0.5, 0.98], [0, 1]],
  hand: [[0, 0], [0.7, 0.05], [1, 0.3], [0.95, 0.7], [0.6, 0.95], [0, 1]],
  thigh: [[0, 0], [0.8, 0.03], [1, 0.12], [0.98, 0.35], [0.82, 0.7], [0.66, 0.92], [0.45, 0.99], [0, 1]],
  shank: [[0, 0], [0.7, 0.02], [0.9, 0.1], [1, 0.28], [0.8, 0.55], [0.55, 0.85], [0.45, 0.97], [0, 1]],
  foot: [[0, 0], [0.7, 0.05], [0.9, 0.2], [1, 0.6], [0.85, 0.9], [0, 1]],
  joint: [],
  bat: [[0, 0], [0.02, 0.001], [0.02, 0.02], [0.012, 0.05], [0.012, 0.3], [0.018, 0.5], [0.03, 0.75], [0.033, 0.95], [0.03, 0.999], [0, 1]],
};

function makeGeometry(shape: Shape): THREE.BufferGeometry {
  if (shape === "joint") return new THREE.SphereGeometry(1, 20, 14);
  const pts = PROFILES[shape].map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, shape === "bat" ? 16 : 28);
}

const tmpM = new THREE.Matrix4();
const vx = new THREE.Vector3();
const vy = new THREE.Vector3();
const vz = new THREE.Vector3();

function apply(obj: THREE.Object3D, p: Pose) {
  obj.visible = p.visible;
  if (!p.visible) return;
  vx.set(...p.x);
  vy.set(...p.y);
  vz.set(...p.z);
  tmpM.makeBasis(vx, vy, vz);
  obj.quaternion.setFromRotationMatrix(tmpM);
  obj.position.set(...p.origin);
  obj.scale.set(...p.scale);
}

// grf = 지면 반력 강조(몸 회색 · 화살표 굵게)
export type ColorMode = "energy" | "flow" | "grf" | "plain";
export type BodyModel = "human" | "mannequin";
export type CameraView = "side" | "front" | "back" | "top" | "upper";

// 카메라 위치(중심 기준). 선수는 +x 방향(포수 → 투수 또는 투수 쪽)으로 움직입니다.
const VIEW_OFFSET: Record<CameraView, V3> = {
  side: [0.9, 0.5, 4.4],
  front: [4.6, 0.45, 0.35],
  back: [-4.6, 0.6, 0.35],
  top: [0.0, 5.6, 0.7],
  upper: [1.45, 0.18, 1.85],
};

type Controls = { target: THREE.Vector3; update: () => void };

// 카메라 프리셋으로 부드럽게 옮기고(0.6초), "따라가기"면 무게중심을 따라 함께 움직입니다.
function CameraRig({ trial, frameRef, view, nonce, follow, center }: {
  trial: Trial;
  frameRef: RefObject<number>;
  view: CameraView;
  nonce: number;
  follow: boolean;
  center: V3;
}) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const anim = useRef<{ from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number } | null>(null);
  const lastTarget = useRef<THREE.Vector3 | null>(null);
  const targets = useMemo(() => cameraTargets(trial, view, center[1]), [trial, view, center]);

  useEffect(() => {
    if (!controls) return;
    const f = Math.round(frameRef.current ?? 0);
    const point = follow || view === "upper" ? targets[f] : null;
    const base = new THREE.Vector3(...(point ?? center));
    const o = VIEW_OFFSET[view];
    startAnim(anim, camera.position, controls.target, base, o);
    lastTarget.current = follow && point ? base.clone() : null;
  }, [view, nonce, follow, controls, camera, center, targets, frameRef]);

  useFrame((_, dt) => {
    if (!controls) return;
    if (follow) {
      const point = targets[Math.round(frameRef.current ?? 0)];
      if (point) {
        const now = new THREE.Vector3(...point);
        if (lastTarget.current) {
          const delta = now.clone().sub(lastTarget.current);
          if (anim.current) {
            // 프리셋으로 이동하는 동안에도 재생 중인 선수의 위치를 반영한다.
            anim.current.to.add(delta);
            anim.current.tTo.add(delta);
          } else {
            camera.position.add(delta);
            controls.target.add(delta);
            controls.update();
          }
        }
        lastTarget.current = now;
      }
    }
    stepCamera(anim, camera, controls, dt);
  });
  return null;
}

function cameraTargets(trial: Trial, view: CameraView, height: number): (V3 | null)[] {
  const out: (V3 | null)[] = [];
  const { armL, armR } = sides(trial);
  for (let f = 0; f < trial.header.frames; f++) {
    if (view === "upper") {
      const left = jointAt(trial, f, `${armL}_shoulder`);
      const right = jointAt(trial, f, `${armR}_shoulder`);
      out.push(left && right ? mid(left, right) : jointAt(trial, f, "thorax_prox"));
    } else {
      const c = jointAt(trial, f, "com") ?? jointAt(trial, f, "lead_hip");
      out.push(c && [c[0], height, c[2]]);
    }
  }
  return out;
}

type Anim = { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number };
function startAnim(anim: RefObject<Anim | null>, pos: THREE.Vector3, target: THREE.Vector3, base: THREE.Vector3, o: V3) {
  anim.current = {
    from: pos.clone(),
    to: base.clone().add(new THREE.Vector3(...o)),
    tFrom: target.clone(),
    tTo: base.clone(),
    t: 0,
  };
}
function stepCamera(anim: RefObject<Anim | null>, camera: THREE.Camera, controls: Controls, dt: number) {
  const a = anim.current;
  if (!a) return;
  a.t = Math.min(1, a.t + dt / 0.6);
  const k = 1 - Math.pow(1 - a.t, 3);
  camera.position.lerpVectors(a.from, a.to, k);
  controls.target.lerpVectors(a.tFrom, a.tTo, k);
  controls.update();
  if (a.t >= 1) anim.current = null;
}


type Props = {
  trial: Trial;
  frameRef: RefObject<number>;
  mode: ColorMode;
};

function Body({ trial, frameRef, mode, showParts, flow }: Props & { showParts: boolean; flow: FlowField }) {
  const rig = useMemo(() => buildRig(trial), [trial]);
  const geos = useMemo(() => {
    const m = new Map<Shape, THREE.BufferGeometry>();
    for (const p of rig.parts) if (!m.has(p.shape)) m.set(p.shape, makeGeometry(p.shape));
    return m;
  }, [rig]);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const poses = useMemo<Pose[]>(() => new Array(rig.parts.length), [rig]);
  const arrows = useRef<(THREE.Group | null)[]>([]);
  const color = useMemo(() => new THREE.Color(), []);

  // 분절별 운동 에너지 열과 최고값(색 기준)입니다.
  const ke = useMemo(() => {
    const m = new Map<string, { col: number; max: number }>();
    for (const p of rig.parts) {
      if (!p.keSegment || m.has(p.keSegment)) continue;
      const sr = series(trial, `ke_${p.keSegment}`);
      if (!sr) continue;
      let max = 0;
      for (const v of sr) if (!Number.isNaN(v) && v > max) max = v;
      m.set(p.keSegment, { col: trial.col(`ke_${p.keSegment}`), max });
    }
    return m;
  }, [rig, trial]);
  const plates = useMemo(
    () =>
      (["rear", "lead"] as const).map((side) => ({
        joint: `${side}_ankle`,
        col: trial.col(`${side}_force_x_bw`),
        signs: forceSigns(trial.header, side),
        foot: footPrefix(trial.header, side),
      })),
    [trial],
  );

  useFrame(() => {
    const f = Math.round(frameRef.current ?? 0);
    rig.pose(f, poses);
    rig.parts.forEach((part, i) => {
      const m = meshes.current[i];
      if (!m) return;
      apply(m, poses[i]);
      // 사람 모델 표시 시 관절 인형과 단순 선반 배트 숨김 (관절 인형 모드는 기존 유지)
      if (!showParts) m.visible = false;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (part.shape === "bat") return;
      if (part.shape === "joint") {
        mat.color.copy(JOINT);
        return;
      }
      const k = part.keSegment ? ke.get(part.keSegment) : undefined;
      const fj = part.keSegment ? flow.segs.indexOf(part.keSegment) : -1;
      if (mode === "flow") {
        const h = fj >= 0 ? flow.seg[f * flow.segs.length + fj] : 0;
        thermal(h, color);
        mat.color.copy(color);
        mat.emissive.copy(color).multiplyScalar(0.5);
      } else if (mode === "grf") {
        mat.color.copy(GRF_BODY);
        mat.emissive.setRGB(0, 0, 0);
      } else if (mode === "energy" && k && k.max > 0) {
        const ratio = value(trial, f, k.col) / k.max;
        const clamped = Number.isNaN(ratio) ? 0 : Math.min(1, Math.max(0, ratio));
        heatColor(clamped, color);
        mat.color.copy(color);
        mat.emissive.copy(color).multiplyScalar(0.3 * clamped);
      } else {
        mat.color.copy(SKIN);
        mat.emissive.setRGB(0, 0, 0);
      }
    });

    plates.forEach((pl, i) => {
      const g = arrows.current[i];
      if (!g) return;
      const ankle = jointAt(trial, f, pl.joint);
      if (pl.col < 0 || !ankle) {
        g.visible = false;
        return;
      }
      const fx = pl.signs[0] * value(trial, f, pl.col);
      const fy = pl.signs[1] * value(trial, f, pl.col + 1);
      const fz = pl.signs[2] * value(trial, f, pl.col + 2);
      const v = new THREE.Vector3(fx, fz, -fy);
      const mag = v.length();
      if (Number.isNaN(mag) || mag < 0.05) {
        g.visible = false;
        return;
      }
      g.visible = true;
      // 작용점: 발 마커가 있으면 뒤꿈치→발끝 70% 지점, 발바닥 높이(추정). 없으면 발목 아래 바닥.
      const heel = markerAt(trial, f, `${pl.foot}HEE`);
      const toe = markerAt(trial, f, `${pl.foot}TOE`);
      if (heel && toe) {
        g.position.set(
          heel[0] + COP_ALONG * (toe[0] - heel[0]),
          toe[1] - SOLE_BELOW_MARKER,
          heel[2] + COP_ALONG * (toe[2] - heel[2]),
        );
      } else {
        g.position.set(ankle[0], 0, ankle[2]);
      }
      g.quaternion.setFromUnitVectors(UP, v.clone().divideScalar(mag));
      g.scale.setScalar(mag * N_PER_BW);
    });
  });

  return (
    <group>
      {rig.parts.map((p, i) => (
        <mesh
          key={p.key}
          ref={(el) => {
            meshes.current[i] = el;
          }}
          geometry={geos.get(p.shape)}
          visible={false}
          castShadow
        >
          <meshStandardMaterial
            color={p.shape === "bat" ? "#b08355" : "#cdbba7"}
            roughness={p.shape === "bat" ? 0.35 : 0.55}
            metalness={0.02}
          />
        </mesh>
      ))}
      {plates.map((pl, i) => (
        <group
          key={pl.joint}
          ref={(el) => {
            arrows.current[i] = el;
          }}
          visible={false}
        >
          {/* 지면 반력 화살표 (초록) */}
          {/* 반력은 다리 안쪽을 지나므로 몸에 가리지 않게 맨 위에 그립니다. 지면 반력 모드에서는 굵게 */}
          <mesh position={[0, 0.4, 0]} renderOrder={10} scale={mode === "grf" ? [1.7, 1, 1.7] : 1}>
            <cylinderGeometry args={[0.04, 0.04, 0.8, 12]} />
            <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.4} transparent opacity={0.88} depthTest={false} />
          </mesh>
          <mesh position={[0, 0.9, 0]} renderOrder={10} scale={mode === "grf" ? [1.4, 1, 1.4] : 1}>
            <coneGeometry args={[0.1, 0.2, 16]} />
            <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.4} transparent opacity={0.88} depthTest={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// 카메라 중심: 주요 동작 구간(기준 이벤트 250 ms 전 ~ 50 ms 후)의 무게중심 평균입니다.
// 힘 전달이 일어나는 순간이 화면 가운데에 옵니다.
function useCenter(trial: Trial): V3 {
  return useMemo(() => {
    const t = series(trial, "t_ms");
    let x = 0, z = 0, n = 0;
    for (let f = 0; f < trial.header.frames; f += 2) {
      if (t && (t[f] < -250 || t[f] > 50)) continue;
      const c = jointAt(trial, f, "com") ?? jointAt(trial, f, "lead_hip");
      if (!c) continue;
      x += c[0];
      z += c[2];
      n++;
    }
    return n ? [x / n, 0.9, z / n] : [0, 0.9, 0];
  }, [trial]);
}

// 선수 중심을 겨냥하는 그림자 키 라이트 구성함
function StudioLights({ center }: { center: V3 }) {
  const keyRef = useRef<THREE.DirectionalLight | null>(null);
  const targetObj = useMemo(() => new THREE.Object3D(), []);
  useEffect(() => {
    targetObj.position.set(center[0], 0.9, center[2]);
    targetObj.updateMatrixWorld();
    if (keyRef.current) keyRef.current.target = targetObj;
  }, [center, targetObj]);

  return (
    <>
      <primitive object={targetObj} />
      <hemisphereLight args={["#ffffff", "#1f2937", 0.55]} />
      <directionalLight
        ref={keyRef}
        position={[center[0] + 3.2, 5.4, center[2] + 3.6]}
        intensity={2.0}
        color="#ffffff"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-2.6}
        shadow-camera-right={2.6}
        shadow-camera-top={2.8}
        shadow-camera-bottom={-1.2}
        shadow-camera-near={0.5}
        shadow-camera-far={14}
        shadow-bias={-0.0004}
        shadow-normalBias={0.018}
      />
      {/* 보조 필 라이트: 무채색 라이트 그레이로 그림자 쪽 윤곽 보강함 */}
      <directionalLight position={[center[0] - 3.6, 2.6, center[2] + 2.8]} intensity={0.72} color="#e4e4e7" />
      {/* 뒤쪽 림 라이트: 푸른 보라 톤으로 어두운 배경에서 실루엣 분리함 */}
      <directionalLight position={[center[0] - 2.4, 3.4, center[2] - 3.8]} intensity={1.15} color="#a5b4fc" />
      {/* 절차적 스튜디오 환경광 */}
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.1} color="#ffffff" position={[0, 4.5, 2]} scale={[6, 2.5, 1]} />
        <Lightformer form="rect" intensity={1.1} color="#f4f4f5" position={[4, 2.0, 2]} rotation-y={-Math.PI / 3} scale={[4, 2.5, 1]} />
        <Lightformer form="rect" intensity={0.85} color="#93c5fd" position={[-4, 1.8, 0]} rotation-y={Math.PI / 2} scale={[4, 2.2, 1]} />
        <Lightformer form="ring" intensity={0.45} color="#3f3f46" position={[0, -2, 0]} rotation-x={-Math.PI / 2} scale={[6, 6, 1]} />
      </Environment>
    </>
  );
}

// 비교용 반투명 모델은 별도 뼈대만 사용한다. 실측 좌표와 주 모델의 색상은 변경하지 않는다.
function ReferencePose({ trial, frameRef, reference }: Pick<Props, "trial" | "frameRef"> & { reference: PoseReference }) {
  const { trial: other, event, fixed } = reference;
  const rig = useMemo(() => buildRig(other), [other]);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const last = useRef(-2);
  const poses = useMemo<Pose[]>(() => [], []);
  const geometry = useMemo(() => {
    const geos = new Map<Shape, THREE.BufferGeometry>();
    for (const p of rig.parts) if (!geos.has(p.shape)) geos.set(p.shape, makeGeometry(p.shape));
    return geos;
  }, [rig]);
  const alignment = useMemo(() => {
    if (fixed !== undefined) return { frames: null, offset: [0,0,0] as V3 };
    const a = trial.header.events_ms[event], b = other.header.events_ms[event];
    const ta = series(trial,"t_ms"), tb = series(other,"t_ms");
    if (!ta || !tb || !Number.isFinite(a) || !Number.isFinite(b)) return null;
    const ankleA = jointAt(trial,frameAtTime(trial,a),"rear_ankle");
    const ankleB = jointAt(other,frameAtTime(other,b),"rear_ankle");
    if (!ankleA || !ankleB) return null;
    const offset: V3 = [ankleA[0]-ankleB[0],0,ankleA[2]-ankleB[2]];
    return { frames: matchFrames(ta,tb,b-a), offset };
  }, [trial,other,event,fixed]);

  useFrame(() => {
    const f = fixed ?? alignment?.frames?.[Math.round(frameRef.current)] ?? -1;
    if (last.current === f) return;
    last.current = f;
    if (f >= 0) rig.pose(f,poses);
    meshes.current.forEach((mesh,i) => {
      if (!mesh) return;
      if (f < 0) mesh.visible = false;
      else apply(mesh,poses[i]);
    });
  });
  if (!alignment) return null;
  return (
    <group position={alignment.offset}>
      {rig.parts.map((part,i) => (
        <mesh key={part.key} ref={el => { meshes.current[i] = el; }} geometry={geometry.get(part.shape)} renderOrder={2}>
          <meshBasicMaterial color={part.shape === "joint" ? "#e4fbff" : "#58dbea"}
            transparent opacity={part.shape === "joint" ? 0.65 : 0.23} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

export default function TrialScene({
  trial,
  frameRef,
  mode,
  model,
  view = "side",
  viewNonce = 0,
  follow = false,
  reference,
  onPick,
}: Props & { onPick: (segment: string) => void; reference?: PoseReference | null; model: BodyModel; view?: CameraView; viewNonce?: number; follow?: boolean }) {
  const center = useCenter(trial);
  const flow = useMemo(() => flowField(trial), [trial]);
  return (
    // 바탕은 투명: 무대 틀(TrialViewer)의 붉은 빛 그라디언트가 선수 뒤에 보이게 함
    <Canvas
      shadows="percentage"
      gl={{ antialias: true, alpha: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      camera={{ position: [center[0] + 0.9, 1.4, center[2] + 4.4], fov: 38 }}
      dpr={[1, 2]}
    >
      <StudioLights center={center} />
      <Body trial={trial} frameRef={frameRef} mode={mode} showParts={model === "mannequin"} flow={flow} />
      {model === "human" && (
        // 사람 모델(GLB) 로딩 중에는 뼈대 모델을 대신 표시함 (빈 화면 방지)
        <Suspense fallback={<Body trial={trial} frameRef={frameRef} mode={mode} showParts flow={flow} />}>
          <HumanBody onPick={onPick} trial={trial} frameRef={frameRef} mode={mode} flow={flow} />
        </Suspense>
      )}
      {reference && <ReferencePose key={`${reference.trial.header.id}-${reference.event}-${reference.fixed}`}
        trial={trial} frameRef={frameRef} reference={reference} />}
      {mode === "flow" && <FlowPath trial={trial} frameRef={frameRef} flow={flow} />}
      {trial.motionType === "swing" && <SwingPath trial={trial} />}
      {/* 바닥 그림자 수신 평면 + 접지 부드러운 그림자 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], 0.0005, center[2]]} receiveShadow>
        <planeGeometry args={[12, 12]} />
        <shadowMaterial transparent opacity={0.38} />
      </mesh>
      <ContactShadows position={[center[0], 0.001, center[2]]} resolution={256} scale={8} blur={2.4} opacity={0.45} far={2.5} />
      <Grid
        position={[center[0], 0, center[2]]}
        args={[10, 10]}
        cellSize={0.25}
        sectionSize={1}
        cellColor="#27272a"
        sectionColor="#3f3f46"
        fadeDistance={14}
        infiniteGrid
      />
      <OrbitControls target={center} enableDamping makeDefault minDistance={1.2} maxDistance={14} maxPolarAngle={Math.PI * 0.495} />
      <CameraRig trial={trial} frameRef={frameRef} view={view} nonce={viewNonce} follow={follow} center={center} />
    </Canvas>
  );
}
