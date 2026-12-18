"use client";

// 몸 안 힘 전달 흐름선입니다. 관절 중심을 잇는 선 위에 빛나는 점을 놓습니다.
// - 점 색·크기: 그 구간 분절의 열(lib/flow.ts). 밝을수록 그 부위로 에너지가 빠르게 들어옵니다.
// - 점 밝기 물결: 땅 → 골반 → 몸통 → 팔 → 손 방향으로 움직입니다(흐름 방향 표시, 값이 아닙니다).
// - 관절 빛: 관절 열(투구 = 관절 에너지 전달량, 타격 = 먼 쪽 분절 열).
// 몸을 뚫고 보이도록 깊이 검사를 끕니다.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, type RefObject } from "react";
import * as THREE from "three";
import { jointAt, type Trial } from "@/lib/trial";
import { thermal, type FlowField } from "@/lib/flow";
import { mid, type V3 } from "@/lib/rig";

const PER_EDGE = 9;
const WAVE_SPEED = 1.6; // 초당 물결 이동(구간 단위)

type Props = { trial: Trial; frameRef: RefObject<number>; flow: FlowField };

function nodeAt(trial: Trial, f: number, key: string): V3 | null {
  if (key === "pelvis_c") {
    const a = jointAt(trial, f, "lead_hip"), b = jointAt(trial, f, "rear_hip");
    return a && b ? mid(a, b) : null;
  }
  return jointAt(trial, f, key);
}

type Edge = { a: string; b: string; seg: number; order: number };

function layout(flow: FlowField): Edge[] {
  const edges: Edge[] = [];
  flow.pathHeat.forEach((p, pi) => {
    // 뒷다리는 골반에서 만나므로, 물결 순서를 앞다리와 같은 높이로 맞춥니다.
    const offset = pi === 0 ? 0 : flow.pathHeat[0].findIndex((n) => n.node === "pelvis_c") - (p.length - 1);
    for (let i = 0; i < p.length - 1; i++) {
      edges.push({ a: p[i].node, b: p[i + 1].node, seg: p[i].seg ? flow.segs.indexOf(p[i].seg!) : -1, order: i + offset });
    }
  });
  return edges;
}

// 부드러운 빛 점 텍스처(가운데 밝고 가장자리로 사라짐)
function glowTexture(): THREE.Texture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / (size / 2);
      const a = Math.max(0, 1 - r) ** 2.2;
      const o = (y * size + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = Math.round(a * 255);
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.needsUpdate = true;
  return t;
}

const cv = new THREE.Color();

function draw(beads: THREE.Points, glows: THREE.Points, trial: Trial, flow: FlowField, edges: Edge[], f: number, time: number) {
  const ns = flow.segs.length;
  const nodes = new Map<string, V3 | null>();
  const at = (k: string) => {
    if (!nodes.has(k)) nodes.set(k, nodeAt(trial, f, k));
    return nodes.get(k)!;
  };
  const bp = beads.geometry.getAttribute("position") as THREE.BufferAttribute;
  const bc = beads.geometry.getAttribute("color") as THREE.BufferAttribute;
  let n = 0;
  for (const e of edges) {
    const a = at(e.a), b = at(e.b);
    const h = e.seg >= 0 ? flow.seg[f * ns + e.seg] : 0;
    for (let k = 0; k < PER_EDGE; k++) {
      const u = k / PER_EDGE;
      if (a && b) bp.setXYZ(n, a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
      else bp.setXYZ(n, 0, -10, 0);
      const wave = 0.5 + 0.5 * Math.sin((2 * Math.PI * (e.order + u - time * WAVE_SPEED)) / 3);
      const lum = 0.18 + h * (0.4 + 0.6 * wave);
      thermal(0.2 + 0.8 * h, cv);
      bc.setXYZ(n, cv.r * lum, cv.g * lum, cv.b * lum);
      n++;
    }
  }
  bp.needsUpdate = true;
  bc.needsUpdate = true;

  const gp = glows.geometry.getAttribute("position") as THREE.BufferAttribute;
  const gc = glows.geometry.getAttribute("color") as THREE.BufferAttribute;
  const nj = flow.joints.length;
  flow.joints.forEach((j, i) => {
    const p = at(j.key);
    const h = flow.joint[f * nj + i];
    if (p) gp.setXYZ(i, p[0], p[1], p[2]);
    else gp.setXYZ(i, 0, -10, 0);
    thermal(0.35 + 0.65 * h, cv);
    const lum = 0.9 * h * h;
    gc.setXYZ(i, cv.r * lum, cv.g * lum, cv.b * lum);
  });
  gp.needsUpdate = true;
  gc.needsUpdate = true;
}

function points(count: number, size: number, map: THREE.Texture): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const m = new THREE.PointsMaterial({
    size,
    map,
    vertexColors: true,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 10;
  return p;
}

export default function FlowPath({ trial, frameRef, flow }: Props) {
  const edges = useMemo(() => layout(flow), [flow]);
  const objs = useMemo(() => {
    const tex = glowTexture();
    return {
      beads: points(edges.length * PER_EDGE, 0.2, tex),
      glows: points(Math.max(1, flow.joints.length), 0.7, tex),
    };
  }, [edges, flow]);
  useEffect(
    () => () => {
      for (const o of [objs.beads, objs.glows]) {
        o.geometry.dispose();
        (o.material as THREE.PointsMaterial).map?.dispose();
        (o.material as THREE.Material).dispose();
      }
    },
    [objs],
  );

  useFrame((state) => {
    draw(objs.beads, objs.glows, trial, flow, edges, Math.round(frameRef.current ?? 0), state.clock.elapsedTime);
  });

  return (
    <group>
      <primitive object={objs.glows} />
      <primitive object={objs.beads} />
    </group>
  );
}
