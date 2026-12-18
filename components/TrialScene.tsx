"use client";

// 3D 장면입니다. lib/rig.ts가 만든 사람 형태 부위(근육 윤곽 회전체)를 관절 위치에 맞춰 놓습니다.
// 분절 색: 그 시점의 운동 에너지 ÷ 그 분절의 최고 운동 에너지(파랑 → 노랑 → 빨강).
// 화살표: 지면 반력(체중 배수). 1 BW = 0.35 m 길이입니다.

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, Lightformer, OrbitControls } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import HumanBody from "./HumanBody";
import FlowPath from "./FlowPath";
import { flowField, thermal, type FlowField } from "@/lib/flow";
import * as THREE from "three";
import { jointAt, series, value, type Trial } from "@/lib/trial";
import { buildRig, type Pose, type Shape, type V3 } from "@/lib/rig";

const COLD = new THREE.Color("#3b82f6");
const WARM = new THREE.Color("#facc15");
const HOT = new THREE.Color("#ef4444");
const UP = new THREE.Vector3(0, 1, 0);
const N_PER_BW = 0.35;

export function heatColor(ratio: number, out: THREE.Color) {
  const r = Math.min(1, Math.max(0, ratio));
  return r < 0.5 ? out.copy(COLD).lerp(WARM, r * 2) : out.copy(WARM).lerp(HOT, (r - 0.5) * 2);
}

const SKIN = new THREE.Color("#cdbba7");
const JOINT = new THREE.Color("#52525b");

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

export type ColorMode = "energy" | "flow" | "plain";
export type BodyModel = "human" | "mannequin";
export type CameraView = "side" | "front" | "back" | "top";

// 카메라 위치(중심 기준). 선수는 +x 방향(포수 → 투수 또는 투수 쪽)으로 움직입니다.
const VIEW_OFFSET: Record<CameraView, V3> = {
  side: [0.9, 0.5, 4.4],
  front: [4.6, 0.45, 0.35],
  back: [-4.6, 0.6, 0.35],
  top: [0.0, 5.6, 0.7],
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
  const lastCom = useRef<THREE.Vector3 | null>(null);
  const com = useMemo(() => comSeries(trial), [trial]);

  useEffect(() => {
    if (!controls) return;
    const f = Math.round(frameRef.current ?? 0);
    const base = follow && com[f] ? new THREE.Vector3(com[f]![0], center[1], com[f]![2]) : new THREE.Vector3(...center);
    const o = VIEW_OFFSET[view];
    startAnim(anim, camera.position, controls.target, base, o);
    lastCom.current = follow && com[f] ? base.clone() : null;
  }, [view, nonce, follow, controls, camera, center, com, frameRef]);

  useFrame((_, dt) => {
    if (!controls) return;
    stepCamera(anim, camera, controls, dt);
    if (follow) followCom(lastCom, com, Math.round(frameRef.current ?? 0), center[1], camera, controls);
  });
  return null;
}

function comSeries(trial: Trial): (V3 | null)[] {
  const out: (V3 | null)[] = [];
  for (let f = 0; f < trial.header.frames; f++) out.push(jointAt(trial, f, "com") ?? jointAt(trial, f, "lead_hip"));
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
function followCom(
  last: RefObject<THREE.Vector3 | null>,
  com: (V3 | null)[],
  f: number,
  y: number,
  camera: THREE.Camera,
  controls: Controls,
) {
  const c = com[f];
  if (!c) return;
  const now = new THREE.Vector3(c[0], y, c[2]);
  if (last.current) {
    const d = now.clone().sub(last.current);
    camera.position.add(d);
    controls.target.add(d);
    controls.update();
  }
  last.current = now;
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
      if (!showParts && part.shape !== "bat") m.visible = false;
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
      } else if (mode === "energy" && k && k.max > 0) {
        const ratio = value(trial, f, k.col) / k.max;
        heatColor(Number.isNaN(ratio) ? 0 : ratio, color);
        mat.color.copy(color);
        mat.emissive.copy(color).multiplyScalar(0.3 * Math.max(0, ratio));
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
      const fx = value(trial, f, pl.col);
      const fy = value(trial, f, pl.col + 1);
      const fz = value(trial, f, pl.col + 2);
      const v = new THREE.Vector3(fx, fz, -fy);
      const mag = v.length();
      if (Number.isNaN(mag) || mag < 0.05) {
        g.visible = false;
        return;
      }
      g.visible = true;
      g.position.set(ankle[0], 0, ankle[2]);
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
          {/* 길이 1 기준 화살표: 몸통 0.8 + 머리 0.2 */}
          <mesh position={[0, 0.4, 0]}>
            <cylinderGeometry args={[0.04, 0.04, 0.8, 12]} />
            <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.4} transparent opacity={0.85} />
          </mesh>
          <mesh position={[0, 0.9, 0]}>
            <coneGeometry args={[0.1, 0.2, 16]} />
            <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.4} transparent opacity={0.85} />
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

export default function TrialScene({
  trial,
  frameRef,
  mode,
  model,
  view = "side",
  viewNonce = 0,
  follow = false,
}: Props & { model: BodyModel; view?: CameraView; viewNonce?: number; follow?: boolean }) {
  const center = useCenter(trial);
  const flow = useMemo(() => flowField(trial), [trial]);
  return (
    <Canvas
      shadows
      camera={{ position: [center[0] + 0.9, 1.4, center[2] + 4.4], fov: 38 }}
      dpr={[1, 2]}
    >
      <color attach="background" args={["#0b0b0f"]} />
      <hemisphereLight args={["#ffffff", "#1f2937", 0.45]} />
      <directionalLight position={[4, 6, 3]} intensity={1.5} castShadow shadow-mapSize={[1024, 1024]} />
      {/* 뒤쪽 테 조명: 어두운 배경에서 몸 윤곽을 살립니다. */}
      <directionalLight position={[-3, 3, -4]} intensity={0.9} color="#a5b4fc" />
      {/* 스튜디오 반사광(외부 파일 없이 장면 안에서 만듭니다): 피부·옷에 부드러운 반사를 줍니다. */}
      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={2} position={[0, 4, 2]} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={1} position={[-4, 1.5, 0]} rotation-y={Math.PI / 2} scale={[4, 2, 1]} />
        <Lightformer form="rect" intensity={0.6} color="#93c5fd" position={[4, 1.5, -2]} rotation-y={-Math.PI / 2} scale={[4, 2, 1]} />
      </Environment>
      <Body trial={trial} frameRef={frameRef} mode={mode} showParts={model === "mannequin"} flow={flow} />
      {model === "human" && (
        <Suspense fallback={null}>
          <HumanBody trial={trial} frameRef={frameRef} mode={mode} flow={flow} />
        </Suspense>
      )}
      {mode === "flow" && <FlowPath trial={trial} frameRef={frameRef} flow={flow} />}
      <ContactShadows position={[center[0], 0.001, center[2]]} scale={8} blur={2.2} opacity={0.55} far={3} />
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
