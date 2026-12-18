"use client";

// 3D 장면입니다. 몸 분절을 관절 사이에 놓은 원기둥으로 그립니다.
// 분절 색: 그 시점의 운동 에너지 ÷ 그 분절의 최고 운동 에너지(파랑 → 노랑 → 빨강).
// 화살표: 지면 반력(체중 배수). 1 BW = 0.35 m 길이입니다.

import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Grid, OrbitControls } from "@react-three/drei";
import { useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { jointAt, series, value, type Trial } from "@/lib/trial";

const RADIUS: Record<string, number> = {
  pelvis: 0.09,
  torso: 0.13,
  thigh: 0.07,
  shank: 0.05,
  upper_arm: 0.045,
  forearm: 0.038,
  hand: 0.032,
  bat: 0.022,
};

const COLD = new THREE.Color("#3b82f6");
const WARM = new THREE.Color("#facc15");
const HOT = new THREE.Color("#ef4444");
const NEUTRAL = new THREE.Color("#a1a1aa");
const UP = new THREE.Vector3(0, 1, 0);
const N_PER_BW = 0.35;

export function heatColor(ratio: number, out: THREE.Color) {
  const r = Math.min(1, Math.max(0, ratio));
  return r < 0.5 ? out.copy(COLD).lerp(WARM, r * 2) : out.copy(WARM).lerp(HOT, (r - 0.5) * 2);
}

type V3 = [number, number, number];

function mid(...pts: (V3 | null)[]): V3 | null {
  if (pts.length === 0 || pts.some((p) => !p)) return null;
  const n = pts.length;
  return (pts as V3[]).reduce<V3>((acc, p) => [acc[0] + p[0] / n, acc[1] + p[1] / n, acc[2] + p[2] / n], [0, 0, 0]);
}

function place(
  obj: THREE.Object3D,
  a: [number, number, number],
  b: [number, number, number],
  radius: number,
) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  if (len < 1e-6) {
    obj.visible = false;
    return;
  }
  obj.visible = true;
  obj.position.copy(va).add(vb).multiplyScalar(0.5);
  obj.quaternion.setFromUnitVectors(UP, dir.divideScalar(len));
  obj.scale.set(radius, len, radius);
}

type Props = {
  trial: Trial;
  frameRef: RefObject<number>;
};

function Body({ trial, frameRef }: Props) {
  const segs = trial.header.segments;
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const head = useRef<THREE.Mesh>(null);
  const arrows = useRef<(THREE.Group | null)[]>([]);
  const color = useMemo(() => new THREE.Color(), []);

  // 분절별 최고 운동 에너지(색 기준값)입니다.
  const keMax = useMemo(
    () =>
      segs.map((s) => {
        const ke = series(trial, `ke_${s.name}`);
        if (!ke) return 0;
        let m = 0;
        for (const v of ke) if (!Number.isNaN(v) && v > m) m = v;
        return m;
      }),
    [trial, segs],
  );
  const keCol = useMemo(() => segs.map((s) => trial.col(`ke_${s.name}`)), [trial, segs]);
  const plates = useMemo(
    () =>
      (["rear", "lead"] as const).map((side) => ({
        joint: `${side}_ankle`,
        col: trial.col(`${side}_force_x_bw`),
      })),
    [trial],
  );

  const shoulders = useMemo(
    () => Object.keys(trial.header.joints).filter((j) => j.endsWith("_shoulder")),
    [trial],
  );

  useFrame(() => {
    const f = Math.round(frameRef.current ?? 0);
    // 몸통은 두 엉덩관절 중점 → 두 어깨 중점으로 그립니다(원본 thorax 축은 가슴 부분만 덮습니다).
    const hipMid = mid(jointAt(trial, f, "lead_hip"), jointAt(trial, f, "rear_hip"));
    const shoulderMid = mid(...shoulders.map((j) => jointAt(trial, f, j)));
    segs.forEach((s, i) => {
      const m = meshes.current[i];
      if (!m) return;
      const torso = s.mesh === "torso" && hipMid && shoulderMid;
      const a = torso ? hipMid : jointAt(trial, f, s.from);
      const b = torso ? shoulderMid : jointAt(trial, f, s.to);
      if (!a || !b) {
        m.visible = false;
        return;
      }
      place(m, a, b, RADIUS[s.mesh] ?? 0.04);
      const mat = m.material as THREE.MeshStandardMaterial;
      if (keCol[i] >= 0 && keMax[i] > 0) {
        const ratio = value(trial, f, keCol[i]) / keMax[i];
        heatColor(Number.isNaN(ratio) ? 0 : ratio, color);
        mat.color.copy(color);
        mat.emissive.copy(color).multiplyScalar(0.35 * Math.max(0, ratio));
      } else {
        mat.color.copy(NEUTRAL);
        mat.emissive.setRGB(0, 0, 0);
      }
    });

    // 머리: 어깨 중점에서 몸통 방향으로 0.22 m 위에 둡니다(추정 위치).
    if (head.current && hipMid && shoulderMid) {
      const p = new THREE.Vector3(...shoulderMid);
      const d = p.clone().sub(new THREE.Vector3(...hipMid)).normalize();
      head.current.position.copy(p.add(d.multiplyScalar(0.22)));
      head.current.visible = true;
    }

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
      {segs.map((s, i) => (
        <mesh
          key={s.name}
          ref={(el) => {
            meshes.current[i] = el;
          }}
          castShadow
        >
          <cylinderGeometry args={[1, 1, 1, 20]} />
          <meshStandardMaterial roughness={0.45} metalness={0.05} />
        </mesh>
      ))}
      <mesh ref={head} visible={false} castShadow>
        <sphereGeometry args={[0.1, 24, 16]} />
        <meshStandardMaterial color="#d4d4d8" roughness={0.5} />
      </mesh>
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
            <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.4} />
          </mesh>
          <mesh position={[0, 0.9, 0]}>
            <coneGeometry args={[0.1, 0.2, 16]} />
            <meshStandardMaterial color="#22c55e" emissive="#16a34a" emissiveIntensity={0.4} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// 카메라 중심: 전체 프레임의 무게중심 평균입니다. 동작 전체가 화면에 들어옵니다.
function useCenter(trial: Trial): V3 {
  return useMemo(() => {
    let x = 0, z = 0, n = 0;
    for (let f = 0; f < trial.header.frames; f += 5) {
      const c = jointAt(trial, f, "com") ?? jointAt(trial, f, "lead_hip");
      if (!c) continue;
      x += c[0];
      z += c[2];
      n++;
    }
    return n ? [x / n, 0.95, z / n] : [0, 0.95, 0];
  }, [trial]);
}

export default function TrialScene({ trial, frameRef }: Props) {
  const center = useCenter(trial);
  return (
    <Canvas
      shadows
      camera={{ position: [center[0] + 1.4, 1.5, center[2] + 4.6], fov: 38 }}
      dpr={[1, 2]}
    >
      <color attach="background" args={["#0b0b0f"]} />
      <hemisphereLight args={["#ffffff", "#1f2937", 0.6]} />
      <directionalLight position={[4, 6, 3]} intensity={1.6} castShadow shadow-mapSize={[1024, 1024]} />
      <Body trial={trial} frameRef={frameRef} />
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
      <OrbitControls target={center} enableDamping makeDefault />
    </Canvas>
  );
}
