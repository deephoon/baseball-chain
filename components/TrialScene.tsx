"use client";

// 3D 장면입니다. Blender에서 만든 부위별 메시를 관절 위치에 맞춰 놓습니다.
// 분절 색: 그 시점의 운동 에너지 ÷ 그 분절의 최고 운동 에너지(파랑 → 노랑 → 빨강).
// 화살표: 지면 반력(체중 배수). 1 BW = 0.35 m 길이입니다.

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import HumanBody, { PLAYER_GLB } from "./HumanBody";
import FlowPath from "./FlowPath";
import SwingPath from "./SwingPath";
import AxisGuides from "./AxisGuides";
import type { AxisResult } from "@/lib/axis";
import { flowField, thermal, type FlowField } from "@/lib/flow";
import * as THREE from "three";
import { matchFrames, type PoseReference } from "@/lib/poseComparison";
import { frameAtTime, jointAt, markerAt, series, value, type Trial } from "@/lib/trial";
import { COP_ALONG, footPrefix, forceSigns, SOLE_BELOW_MARKER } from "@/lib/grf";
import { buildRig, mid, sides, type Pose, type Shape, type V3 } from "@/lib/rig";
import { visualTrial } from "@/lib/trialClean";
import { createTorso } from "@/lib/torso";
import { hasWebGL } from "@/lib/webgl";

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

const IVORY = new THREE.Color("#e4ebf5");
const SLATE = new THREE.Color("#8295b1");
const NAVY = new THREE.Color("#385377");
const ACCENT = new THREE.Color("#ff984b");

function plainColor(key: string, throwingSide: string | null) {
  if (key === "cap" || key.startsWith("foot_")) return NAVY;
  if (key === "bat" || (throwingSide && key.endsWith(throwingSide) &&
      /^(upper_arm|forearm|hand|joint_(shoulder|elbow|wrist))_/.test(key))) return ACCENT;
  return key.startsWith("joint_ankle") ? NAVY : IVORY;
}
// 지면 반력 모드: 몸은 무채색으로 낮추고 반력 화살표만 강조
export const GRF_BODY = new THREE.Color("#5c5c70");

// 기본 모델과 비교 모델의 형상은 공유하고 색상과 위치만 따로 관리한다.
const jointGeometry = new THREE.SphereGeometry(1, 24, 16);
const MANNEQUIN_GLB = "/models/mannequin.glb?v=cap1";
type Geometry = (shape: Shape) => THREE.BufferGeometry;

// GLB 없이 그리는 기본 도형(모형 파일을 불러오는 중이거나 끝내 못 불러온 경우)
// 부위 좌표(아래 끝 y = 0, 길이 y = 1, 반폭 x, 반두께 z)에 맞춘 타원체와 배트 원기둥
const ellipsoid = new THREE.SphereGeometry(1, 20, 14).scale(1, 0.5, 1).translate(0, 0.5, 0);
const batRod = new THREE.CylinderGeometry(0.03, 0.018, 1, 12).translate(0, 0.5, 0);
const emptyCap = new THREE.BufferGeometry();
const basicGeometry: Geometry = (shape) => shape === "cap" ? emptyCap : (shape === "joint" ? jointGeometry : shape === "bat" ? batRod : ellipsoid);

function useMannequinGeometry(): Geometry {
  const { nodes } = useGLTF(MANNEQUIN_GLB);
  return (shape: Shape): THREE.BufferGeometry => {
    if (shape === "joint") return jointGeometry;
    const mesh = nodes[shape];
    if (!(mesh instanceof THREE.Mesh)) throw new Error(`모델에 ${shape} 부위가 없습니다.`);
    return mesh.geometry;
  };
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
  side: [-1.35, 0.45, 4.15],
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

type BodyProps = Props & { showParts: boolean; flow: FlowField; onPick: (segment: string) => void };

function useTorso(rig: ReturnType<typeof buildRig>) {
  const torso = useMemo(() => createTorso(rig.parts, rig.scale), [rig]);
  useEffect(() => () => torso.dispose(), [torso]);
  return torso;
}

function Body({ trial, frameRef, mode, showParts, flow, onPick, geometry }: BodyProps & { geometry: Geometry }) {
  const rig = useMemo(() => buildRig(trial), [trial]);
  const throwingSide = trial.motionType === "pitch" ? (sides(trial).armR === "throw" ? "_R" : "_L") : null;
  const torso = useTorso(rig);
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
    const f = Math.max(0, Math.min(trial.header.frames - 1, Math.round(frameRef.current || 0)));
    if (showParts) {
      rig.pose(f, poses);
      torso.update(f, poses);
    }
    rig.parts.forEach((part, i) => {
      const m = meshes.current[i];
      if (!m) return;
      if (torso.segments.has(part.shape)) m.visible = poses[i].visible;
      else apply(m, poses[i]);
      if (!m.visible) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mode === "plain" || part.shape === "bat" || part.shape === "joint") {
        mat.color.copy(mode === "plain" ? plainColor(part.key, throwingSide) : part.shape === "bat" ? ACCENT : SLATE);
        mat.emissive.setRGB(0, 0, 0);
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
        mat.color.copy(IVORY);
        mat.emissive.setRGB(0, 0, 0);
      }
    });

    if (mode === "plain") return;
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
      {showParts && rig.parts.map((p, i) => (
        <mesh
          key={p.key}
          ref={(el) => {
            meshes.current[i] = el;
          }}
          geometry={torso.segments.get(p.shape) ?? geometry(p.shape)}
          onClick={(event) => {
            if (!event.object.visible || event.delta > 4) return;
            event.stopPropagation();
            if (p.keSegment && ke.has(p.keSegment)) onPick(p.keSegment);
          }}
          visible={false}
          castShadow
        >
          <meshStandardMaterial
            color={IVORY}
            roughness={p.shape === "bat" ? 0.35 : 0.55}
            metalness={0.02}
          />
        </mesh>
      ))}
      {mode !== "plain" && plates.map((pl, i) => (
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

function MannequinBody(props: BodyProps) {
  const geometry = useMannequinGeometry();
  return <Body {...props} geometry={geometry} />;
}

// 모형 파일(GLB) 오류를 장면 안에서 받아 대체 모형을 그림. 없으면 R3F가 오류를 다시 던져 화면 전체가 멈춤
class ModelBoundary extends Component<{ fallback: ReactNode; onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

// 불러오는 중 표시: 대체 모형과 함께 그려져 있는 동안만 켜짐
function Pending({ name, onStatus }: { name: ModelName; onStatus: StatusFn }) {
  useEffect(() => {
    onStatus(name, "loading");
    return () => onStatus(name, "loaded");
  }, [name, onStatus]);
  return null;
}

type ModelName = "human" | "mannequin";
type StatusFn = (name: ModelName, status: "loading" | "loaded" | "failed") => void;
// 실패 후 다시 시도 간격(ms). 두 번 다 실패하면 대체 모형 유지 + 안내
const RETRY_MS = [1500, 4000];

// GLB 하나를 쓰는 모형: 불러오는 중에는 대체 모형, 실패하면 캐시를 지우고 다시 시도
function SafeModel({ name, url, fallback, onStatus, children }: {
  name: ModelName;
  url: string;
  fallback: ReactNode;
  onStatus: StatusFn;
  children: ReactNode;
}) {
  const [attempt, setAttempt] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onError = () => {
    if (attempt >= RETRY_MS.length) {
      onStatus(name, "failed");
      return;
    }
    onStatus(name, "loading");
    timer.current = window.setTimeout(() => {
      useGLTF.clear(url);
      setAttempt((a) => a + 1);
    }, RETRY_MS[attempt]);
  };
  return (
    <ModelBoundary key={attempt} fallback={fallback} onError={onError}>
      <Suspense fallback={<>{fallback}<Pending name={name} onStatus={onStatus} /></>}>{children}</Suspense>
    </ModelBoundary>
  );
}

// 캔버스 밖(DOM) 마지막 안전망: WebGL을 못 만들거나 장면에서 예상 못 한 오류가 나도 페이지 전체가 멈추지 않게 무대만 안내로 바꿈
class SceneBoundary extends Component<{ onRetry: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <StageAlert
        text="3D 화면을 그리지 못했어요."
        onRetry={() => {
          this.setState({ failed: false });
          this.props.onRetry();
        }}
      />
    );
  }
}

// 3D 자리 안내. 무대 밖 재생 막대 · 그래프 · 옆 패널은 그대로 동작
function StageAlert({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-4 text-center">
      <p className="text-sup text-ink-2">{text}</p>
      {onRetry && (
        <button type="button" className="btn btn-s btn-sm" onClick={onRetry}>
          다시 시도
        </button>
      )}
    </div>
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
type ReferenceProps = Pick<Props, "trial" | "frameRef"> & { reference: PoseReference };

function ReferencePose({ trial, frameRef, reference, geometry }: ReferenceProps & { geometry: Geometry }) {
  const { event, fixed } = reference;
  // 비교 기록도 같은 시각화용 보정 적용
  const other = useMemo(() => visualTrial(reference.trial), [reference.trial]);
  const rig = useMemo(() => buildRig(other), [other]);
  const torso = useTorso(rig);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const last = useRef(-2);
  const poses = useMemo<Pose[]>(() => [], []);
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
    if (f >= 0) {
      rig.pose(f,poses);
      torso.update(f,poses);
    }
    meshes.current.forEach((mesh,i) => {
      if (!mesh) return;
      if (f < 0) mesh.visible = false;
      else if (torso.segments.has(rig.parts[i].shape)) mesh.visible = poses[i].visible;
      else apply(mesh,poses[i]);
    });
  });
  if (!alignment) return null;
  return (
    <group position={alignment.offset}>
      {rig.parts.map((part,i) => (
        <mesh key={part.key} ref={el => { meshes.current[i] = el; }} geometry={torso.segments.get(part.shape) ?? geometry(part.shape)} renderOrder={2}>
          <meshBasicMaterial color={part.shape === "joint" ? "#e4fbff" : "#58dbea"}
            transparent opacity={part.shape === "joint" ? 0.65 : 0.23} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

function MannequinReference(props: ReferenceProps) {
  const geometry = useMannequinGeometry();
  return <ReferencePose {...props} geometry={geometry} />;
}

// 브라우저가 WebGL 컨텍스트를 되살리지 않을 때 새 캔버스를 만드는 대기 시간(ms)
const CONTEXT_WAIT_MS = 3000;
const MAX_LOSSES = 3;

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
  axis,
  hipLine,
  headPath,
}: Props & { axis: AxisResult; hipLine: boolean; headPath: boolean; onPick: (segment: string) => void; reference?: PoseReference | null; model: BodyModel; view?: CameraView; viewNonce?: number; follow?: boolean }) {
  // 3D 장면 전용 복사본(시각화용 보정). 에너지 흐름 · 지표는 원본 trial로 계산
  const vis = useMemo(() => visualTrial(trial), [trial]);
  const center = useCenter(vis);
  const flow = useMemo(() => flowField(trial), [trial]);
  const [status, setStatus] = useState<Partial<Record<ModelName, "loading" | "loaded" | "failed">>>({});
  // "loaded"는 불러오는 중 표시가 사라질 때 옴. 실패 뒤에 오면 실패 상태 유지
  const onStatus = useCallback<StatusFn>(
    (name, s) => setStatus((p) => (s === "loaded" && p[name] !== "loading") || p[name] === s ? p : { ...p, [name]: s }),
    [],
  );
  // WebGL 없음(미지원 · 사용 안 함): 캔버스를 만들지 않고 안내만. 만들면 생성 오류가 화면 전체를 멈춤
  const [webgl] = useState(() => hasWebGL());
  const [canvasKey, setCanvasKey] = useState(0);
  const [lost, setLost] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const lostTimer = useRef<number | undefined>(undefined);
  const lostCount = useRef(0);
  useEffect(() => () => window.clearTimeout(lostTimer.current), []);
  // WebGL 컨텍스트 손실(GPU 리셋 · 탭 메모리 회수): 되살아나거나 3초가 지나면 캔버스를 새로 만들어 GPU 자원을 다시 올림
  const remount = useCallback(() => {
    window.clearTimeout(lostTimer.current);
    setLost(false);
    setCanvasKey((k) => k + 1);
  }, []);
  // 손실이 MAX_LOSSES번 넘게 반복되면 새로 만들기를 멈추고 다시 시도 버튼 안내
  const retry = useCallback(() => {
    if (status.human === "failed") useGLTF.clear(PLAYER_GLB);
    if (status.mannequin === "failed") useGLTF.clear(MANNEQUIN_GLB);
    setStatus({});
    lostCount.current = 0;
    setGaveUp(false);
    remount();
  }, [remount, status]);
  // 화면에서 빠진 옛 캔버스의 이벤트는 무시. R3F가 내릴 때 일부러 컨텍스트를 버려서, 안 거르면 새로 만들기가 끝없이 반복됨
  const onCreated = useCallback(({ gl }: { gl: THREE.WebGLRenderer }) => {
    const el = gl.domElement;
    el.addEventListener("webglcontextlost", () => {
      if (!el.isConnected) return;
      window.clearTimeout(lostTimer.current);
      if (++lostCount.current > MAX_LOSSES) {
        setLost(false);
        setGaveUp(true);
        return;
      }
      setLost(true);
      lostTimer.current = window.setTimeout(remount, CONTEXT_WAIT_MS);
    });
    el.addEventListener("webglcontextrestored", () => {
      if (el.isConnected) remount();
    });
  }, [remount]);

  const body = { onPick, trial: vis, frameRef, mode, flow };
  const basic = <Body {...body} showParts geometry={basicGeometry} />;
  const simple = (
    <SafeModel name="mannequin" url={MANNEQUIN_GLB} fallback={basic} onStatus={onStatus}>
      <MannequinBody {...body} showParts />
    </SafeModel>
  );
  const notice = lost
    ? "3D 화면을 다시 준비하는 중이에요…"
    : model === "human" && status.human === "failed"
      ? "유니폼 모형을 불러오지 못해 간단한 모형으로 보여 드려요."
      : model === "mannequin" && status.mannequin === "failed"
        ? "심플 모형을 불러오지 못해 기본 도형으로 보여 드려요."
        : status[model] === "loading"
          ? "모형을 불러오는 중이에요…"
          : null;

  if (!webgl) return <StageAlert text="이 브라우저에서는 3D를 그릴 수 없어요. 재생 막대와 그래프는 그대로 쓸 수 있어요." />;
  if (gaveUp) return <StageAlert text="3D 화면이 계속 꺼져서 멈췄어요." onRetry={retry} />;

  return (
    <>
      <SceneBoundary onRetry={retry}>
        {/* 바탕은 투명: 무대 틀(TrialViewer)의 그라디언트가 선수 뒤에 보이게 함 */}
        <Canvas
          key={canvasKey}
          shadows="percentage"
          gl={{ antialias: true, alpha: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
          camera={{ position: [center[0] - 1.35, 1.35, center[2] + 4.15], fov: 38 }}
          dpr={[1, 2]}
          onCreated={onCreated}
        >
          <StudioLights center={center} />
          {model === "mannequin" ? simple : (
            <>
              {/* 지면 반력 화살표만 그림(몸은 유니폼 모형) */}
              <Body {...body} showParts={false} geometry={basicGeometry} />
              {/* 유니폼 모형(GLB) 불러오는 중 · 실패 시 심플 모형, 그것도 없으면 기본 도형 표시(빈 무대 방지) */}
              <SafeModel name="human" url={PLAYER_GLB} fallback={simple} onStatus={onStatus}>
                <HumanBody onPick={onPick} trial={vis} frameRef={frameRef} mode={mode} flow={flow} />
              </SafeModel>
            </>
          )}
          {reference && (
            <SafeModel
              key={`${reference.trial.header.id}-${reference.event}-${reference.fixed}`}
              name="mannequin"
              url={MANNEQUIN_GLB}
              fallback={<ReferencePose trial={vis} frameRef={frameRef} reference={reference} geometry={basicGeometry} />}
              onStatus={onStatus}
            >
              <MannequinReference trial={vis} frameRef={frameRef} reference={reference} />
            </SafeModel>
          )}
          {mode === "flow" && <FlowPath trial={vis} frameRef={frameRef} flow={flow} />}
          {mode !== "plain" && trial.motionType === "swing" && <SwingPath trial={vis} />}
          {/* 골반선 · 머리 궤적: 숫자와 같은 원본 좌표. 시각화 모드 · 몸 모델과 상관없이 표시 */}
          <AxisGuides axis={axis} frameRef={frameRef} hip={hipLine} head={headPath} />
          {/* 바닥 그림자 수신 평면 + 접지 부드러운 그림자 */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], 0.0005, center[2]]} receiveShadow>
            <planeGeometry args={[12, 12]} />
            <shadowMaterial transparent opacity={0.38} />
          </mesh>
          <ContactShadows position={[center[0], 0.001, center[2]]} resolution={256} scale={8} blur={2.4} opacity={0.45} far={2.5} />
          <Grid
            position={[center[0], 0, center[2]]}
            args={[10, 10]}
            cellSize={0.5}
            sectionSize={1}
            cellColor="#27272a"
            sectionColor="#3f3f46"
            fadeDistance={6}
            infiniteGrid
          />
          <OrbitControls target={center} enableDamping makeDefault minDistance={1.2} maxDistance={14} maxPolarAngle={Math.PI * 0.495} />
          <CameraRig trial={vis} frameRef={frameRef} view={view} nonce={viewNonce} follow={follow} center={center} />
        </Canvas>
      </SceneBoundary>
      {notice && (
        <p role="status" className="absolute bottom-3 left-1/2 w-max max-w-[95%] -translate-x-1/2 rounded-xl bg-black/75 px-3 py-1 text-center text-sup text-ink-2">
          {notice}
          {!lost && status[model] === "failed" && (
            <button type="button" className="ml-2 underline" onClick={retry}>다시 시도</button>
          )}
        </p>
      )}
    </>
  );
}
