// 시행 목록 공통 타입과 수준 이름입니다(서버·브라우저 모두 씁니다).

import type { MotionType } from "./trial";

export type TrialRow = {
  id: string;
  athlete: string;
  motion: MotionType;
  hand: "L" | "R" | null;
  mph: number | null;
  level: string | null;
  force: boolean;
  frames: number;
};

export const LEVEL_LABELS: Record<string, string> = {
  high_school: "고교",
  college: "대학",
  independent: "독립리그",
  milb: "마이너리그",
};
export const LEVEL_ORDER = ["high_school", "college", "independent", "milb"];
