"use client";

// 스윙 궤도: 배트 sweet spot(실측 마커 기반 관절) 경로를 임팩트 250 ms 전 ~ 50 ms 후까지 관으로 그림
// 색: 그 순간 sweet spot 속력 ÷ 구간 최고 속력(파랑 → 노랑 → 빨강). 임팩트 위치는 흰 점
// 경로는 시행 전체에서 한 번만 만듦(재생 중 다시 계산 안 함)

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { frameAtTime, jointAt, series, type Trial } from "@/lib/trial";

const BEFORE_MS = -250;
const AFTER_MS = 50;
const RADIUS = 0.007;
const RADIAL = 6;
const COLD = new THREE.Color("#3b82f6");
const WARM = new THREE.Color("#facc15");
const HOT = new THREE.Color("#ef4444");

function speedColor(r: number, out: THREE.Color) {
  return r < 0.5 ? out.copy(COLD).lerp(WARM, r * 2) : out.copy(WARM).lerp(HOT, (r - 0.5) * 2);
}

type Path = { tube: THREE.TubeGeometry; contact: THREE.Vector3 | null };

function buildPath(trial: Trial): Path | null {
  const t = series(trial, "t_ms");
  if (!t || !trial.header.joints.bat_sweet_spot) return null;
  const pts: THREE.Vector3[] = [];
  for (let f = 0; f < t.length; f++) {
    if (t[f] < BEFORE_MS || t[f] > AFTER_MS) continue;
    const p = jointAt(trial, f, "bat_sweet_spot");
    // 가려진 프레임은 건너뜀(짧은 결측은 곡선이 이어 줌)
    if (p) pts.push(new THREE.Vector3(...p));
  }
  if (pts.length < 4) return null;
  const hz = trial.header.sample_hz;
  const speed = pts.map((p, i) => (i === 0 ? 0 : p.distanceTo(pts[i - 1]) * hz));
  speed[0] = speed[1];
  const max = Math.max(...speed) || 1;
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = pts.length - 1;
  const tube = new THREE.TubeGeometry(curve, segs, RADIUS, RADIAL, false);
  // 관 꼭짓점은 고리(segs + 1개) × 둘레(RADIAL + 1개) 순서
  const colors = new Float32Array((segs + 1) * (RADIAL + 1) * 3);
  const c = new THREE.Color();
  for (let i = 0; i <= segs; i++) {
    speedColor(speed[Math.min(i, speed.length - 1)] / max, c);
    for (let j = 0; j <= RADIAL; j++) c.toArray(colors, (i * (RADIAL + 1) + j) * 3);
  }
  tube.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const cp = jointAt(trial, frameAtTime(trial, 0), "bat_sweet_spot");
  return { tube, contact: cp ? new THREE.Vector3(...cp) : null };
}

export default function SwingPath({ trial }: { trial: Trial }) {
  const path = useMemo(() => buildPath(trial), [trial]);
  useEffect(() => () => path?.tube.dispose(), [path]);
  if (!path) return null;
  return (
    <group>
      <mesh geometry={path.tube}>
        <meshBasicMaterial vertexColors transparent opacity={0.9} toneMapped={false} />
      </mesh>
      {path.contact && (
        <mesh position={path.contact}>
          <sphereGeometry args={[0.02, 16, 12]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}
