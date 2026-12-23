// 3D 무대의 카메라 자리. components/TrialScene.tsx가 쓰는 값
// 장면 부품은 Node에서 못 읽어 따로 둠. 시험(scripts/axis.test.ts)이 같은 자리로 투영함

import type { V3 } from "./rig";
import { jointAt, series, type Trial } from "./trial";

export type CameraView = "side" | "front" | "back" | "top" | "upper";

// 카메라 위치(중심 기준). 선수는 +x 방향(투수는 홈 쪽, 타자는 투수 쪽)으로 움직임
export const VIEW_OFFSET: Record<CameraView, V3> = {
  side: [-1.35, 0.45, 4.15],
  front: [4.6, 0.45, 0.35],
  back: [-4.6, 0.6, 0.35],
  top: [0.0, 5.6, 0.7],
  upper: [1.45, 0.18, 1.85],
};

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
