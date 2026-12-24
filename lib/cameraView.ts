// 3D 무대의 카메라 자리. components/TrialScene.tsx가 쓰는 값
// 장면 부품은 Node에서 못 읽어 따로 둠. 시험(scripts/axis.test.ts)이 같은 자리로 투영함

import { Vector3 } from "three";
import { mid, sides, type V3 } from "./rig";
import { jointAt, series, type Trial } from "./trial";

// hipSide · hipFront = 골반 높이에서 봄. 기울기 장면 버튼용
export type CameraView = "side" | "front" | "back" | "top" | "upper" | "hipSide" | "hipFront";

// 카메라 위치(중심 기준). 선수는 +x 방향(투수는 홈 쪽, 타자는 투수 쪽)으로 움직임
export const VIEW_OFFSET: Record<CameraView, V3> = {
  side: [-1.35, 0.45, 4.15],
  front: [4.6, 0.45, 0.35],
  back: [-4.6, 0.6, 0.35],
  top: [0.0, 5.6, 0.7],
  upper: [1.45, 0.18, 1.85],
  // 높이 차 0: 골반 중앙과 같은 높이라 수평선이 화면에서도 수평. 높이 차가 있으면 비스듬히 열린 골반의 기울기가 뒤집혀 보임
  // 정옆. side처럼 비스듬하면 우투수 착지의 골반선이 짧게 보임
  hipSide: [0, 0, 4.36],
  hipFront: [4.6, 0, 0.35],
};

export const isHipView = (view: CameraView) => view === "hipSide" || view === "hipFront";

// 카메라를 내릴 수 있는 한계(위에서 잰 각도). 보통은 바닥 밑으로 안 가게 수평 직전까지, 골반 높이 보기는 정확히 수평까지
export const maxPolar = (view: CameraView) => (isHipView(view) ? Math.PI / 2 : Math.PI * 0.495);

// 골반 높이 보기는 "선수 따라가기"를 꺼도 늘 따라감. 시점을 옮겨도 카메라가 골반과 같은 높이라 점선이 수평으로 남음
export const followsPlayer = (view: CameraView, follow: boolean) => follow || isHipView(view);

// 골반선 가운데. 골반 높이 보기가 겨냥하는 점
export function hipCenter(trial: Trial, f: number): V3 | null {
  const a = jointAt(trial, f, "lead_hip"), b = jointAt(trial, f, "rear_hip");
  return a && b && [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
}

// 카메라 중심: 주요 동작 구간(기준 이벤트 250 ms 전 ~ 50 ms 후)의 무게중심 평균
// 힘 전달이 일어나는 순간이 화면 가운데에 옴
export function sceneCenter(trial: Trial): V3 {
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
}

// 프레임마다 카메라가 겨냥하는 점. upper = 어깨 가운데, 골반 높이 보기 = 골반선 가운데, 나머지 = 무게중심(높이 고정)
function cameraTargets(trial: Trial, view: CameraView, height: number): (V3 | null)[] {
  const out: (V3 | null)[] = [];
  const { armL, armR } = sides(trial);
  for (let f = 0; f < trial.header.frames; f++) {
    if (view === "upper") {
      const left = jointAt(trial, f, `${armL}_shoulder`);
      const right = jointAt(trial, f, `${armR}_shoulder`);
      out.push(left && right ? mid(left, right) : jointAt(trial, f, "thorax_prox"));
    } else if (isHipView(view)) {
      out.push(hipCenter(trial, f));
    } else {
      const c = jointAt(trial, f, "com") ?? jointAt(trial, f, "lead_hip");
      out.push(c && [c[0], height, c[2]]);
    }
  }
  return out;
}

export type CameraPose = { position: Vector3; target: Vector3 };

// 보기를 바꿀 때 카메라가 옮겨 가는 시간(초)
const MOVE_S = 0.6;

// 보기 하나의 카메라 움직임. start = 그 보기 자리로 출발, step = 한 프레임 진행(pose를 직접 고치고, 고쳤으면 true)
// tracks면 겨냥점이 움직인 만큼 카메라도 옮김. 옮겨 가는 중이면 도착 자리를 옮김
export function cameraMotion(trial: Trial, view: CameraView, tracks: boolean, center: V3) {
  const targets = cameraTargets(trial, view, center[1]);
  let move: { from: CameraPose; to: CameraPose; t: number } | null = null;
  let last: Vector3 | null = null;
  return {
    start(pose: CameraPose, f: number) {
      const point = tracks || view === "upper" ? targets[f] : null;
      const target = new Vector3(...(point ?? center));
      move = {
        from: { position: pose.position.clone(), target: pose.target.clone() },
        to: { position: target.clone().add(new Vector3(...VIEW_OFFSET[view])), target },
        t: 0,
      };
      last = tracks && point ? target.clone() : null;
    },
    step(pose: CameraPose, f: number, dt: number): boolean {
      const point = tracks ? targets[f] : null;
      let changed = false;
      if (point) {
        const now = new Vector3(...point);
        if (last) {
          const delta = now.clone().sub(last);
          const to = move ? move.to : pose;
          to.position.add(delta);
          to.target.add(delta);
          changed = true;
        }
        last = now;
      }
      if (move) {
        move.t = Math.min(1, move.t + dt / MOVE_S);
        const k = 1 - Math.pow(1 - move.t, 3);
        pose.position.lerpVectors(move.from.position, move.to.position, k);
        pose.target.lerpVectors(move.from.target, move.to.target, k);
        if (move.t >= 1) move = null;
        changed = true;
      }
      return changed;
    },
  };
}
