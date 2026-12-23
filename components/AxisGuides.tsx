"use client";

// 3D 골반선 · 머리 안내선(모든 시각화 모드 · 두 몸 모델 공용)
// - 골반선: 양 고관절을 잇는 실선을 양쪽으로 조금 늘림. 점선 = 같은 방향의 수평선(재는 기준선)
// - 머리: 착지 이벤트 때 머리 자리(고리), 거기서 끝 이벤트까지의 길(한 번만 만듦), 지금 자리(점)
// 숫자와 맞도록 원본 좌표 사용. 몸을 뚫고 보이도록 깊이 검사를 끔
// 재생 중에는 물체의 위치 · 방향만 바꿈(React 상태 · 새 객체 없음)

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { AXIS_COLOR, type AxisResult } from "@/lib/axis";
import { headTube, placeHead, placeHip } from "@/lib/axisguides";

const DASHES = 9;
const rod = new THREE.CylinderGeometry(1, 1, 1, 8);
const ball = new THREE.SphereGeometry(1, 16, 12);
const ring = new THREE.TorusGeometry(0.06, 0.006, 8, 40);

function Paint({ color, opacity = 1 }: { color: string; opacity?: number }) {
  return <meshBasicMaterial color={color} transparent opacity={opacity} depthTest={false} depthWrite={false} toneMapped={false} />;
}

export default function AxisGuides({ axis, frameRef, hip, head }: { axis: AxisResult; frameRef: RefObject<number>; hip: boolean; head: boolean }) {
  const line = useRef<THREE.Mesh>(null);
  const level = useRef<THREE.Group>(null);
  const start = useRef<THREE.Mesh>(null);
  const dot = useRef<THREE.Mesh>(null);
  const tube = useMemo(() => headTube(axis), [axis]);
  useEffect(() => () => tube?.dispose(), [tube]);

  useFrame(({ camera }) => {
    const f = Math.max(0, Math.min(axis.t.length - 1, Math.round(frameRef.current || 0)));
    if (line.current && level.current) placeHip(axis, f, line.current, level.current);
    if (dot.current) placeHead(axis, f, dot.current);
    // 고리는 어느 보기에서나 둥글게 보이도록 카메라를 향함
    start.current?.quaternion.copy(camera.quaternion);
  });

  const foot = axis.frames ? axis.frames.foot * 3 : 0;
  return (
    <>
      {hip && (
        <>
          <group ref={level} visible={false}>
            {Array.from({ length: DASHES }, (_, i) => (
              <mesh key={i} geometry={rod} position={[0, (i + 0.5) / DASHES - 0.5, 0]} scale={[0.0035, 0.55 / DASHES, 0.0035]} renderOrder={20}>
                <Paint color="#ffffff" opacity={0.75} />
              </mesh>
            ))}
          </group>
          <mesh ref={line} visible={false} renderOrder={21}>
            <cylinderGeometry args={[0.009, 0.009, 1, 10]} />
            <Paint color={AXIS_COLOR.hip} />
          </mesh>
        </>
      )}
      {head && tube && (
        <>
          <mesh geometry={tube} renderOrder={20}>
            <Paint color={AXIS_COLOR.head} opacity={0.7} />
          </mesh>
          <mesh ref={start} geometry={ring} position={[axis.head[foot], axis.head[foot + 1], axis.head[foot + 2]]} renderOrder={21}>
            <Paint color={AXIS_COLOR.head} />
          </mesh>
          <mesh ref={dot} geometry={ball} scale={0.022} visible={false} renderOrder={22}>
            <Paint color={AXIS_COLOR.head} />
          </mesh>
        </>
      )}
    </>
  );
}
