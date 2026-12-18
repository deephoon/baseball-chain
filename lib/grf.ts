// 지면 반력(GRF) 화살표의 방향 보정과 작용점 추정입니다.
//
// 근거 (2026-12-18 검증, 원본 C3D 힘판 1,080Hz vs OBP force_plate.csv, 전 시행 비교):
//  - 투구 앞발 x 부호가 모든 시행에서 반대입니다. 좌투수는 앞발 y도 반대입니다.
//  - 타격은 우타자의 y 부호가 양발 모두 반대입니다.
//  - 힘판 압력 중심(COP)은 뒤꿈치→발끝 선의 약 65~75% 지점입니다(앞발 중앙값 0.65~0.77).
//    발목 관절 중심에 그리면 실제 COP와 평균 9~12 cm 차이가 납니다. 70% 지점은 평균 4~5 cm입니다.
//  - 신발 마커는 바닥면보다 약 6.5 cm 위에 있습니다(발끝 마커 − COP 높이 중앙값 0.064~0.070 m).
import type { TrialHeader } from "@/lib/trial";

export type Plate = "rear" | "lead";
type Signs = [number, number, number];

const ONE: Signs = [1, 1, 1];

// 원본 축 부호 배수입니다. 파이프라인에서 이미 고친 파일(force_signs_fixed)이면 그대로 둡니다.
export function forceSigns(header: TrialHeader, plate: Plate): Signs {
  if (header.force_signs_fixed) return ONE;
  if (header.motion === "pitch") return plate === "lead" ? [-1, header.handedness === "L" ? -1 : 1, 1] : ONE;
  return header.handedness === "R" ? [1, -1, 1] : ONE;
}

// 앞발·뒷발의 마커 접두어입니다. 우타자·우투수는 왼발이 앞발입니다.
export function footPrefix(header: TrialHeader, plate: Plate): "L" | "R" {
  const leadLeft = header.handedness !== "L";
  return (plate === "lead") === leadLeft ? "L" : "R";
}

export const COP_ALONG = 0.7; // 뒤꿈치→발끝 비율
export const SOLE_BELOW_MARKER = 0.065; // m
