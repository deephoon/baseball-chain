// 기록(trial) 파일 읽기 및 프레임별 값 추출 유틸리티
// 파일 형식: {id}.json(헤더) + {id}.bin(float32, little-endian, frames × columns, 행 우선)
// 좌표계 변환: 원본 z-up(m) → three.js y-up (x, y, z) → (x, z, -y)

export type MotionType = "pitch" | "swing";

export type SegmentDef = {
  name: string;
  mesh: string;
  from: string;
  to: string;
};

export type TrialHeader = {
  id: string;
  source_id: string;
  motion: string;
  handedness: string;
  columns: string[];
  frames: number;
  sample_hz: number;
  events_ms: Record<string, number>;
  joints: Record<string, string>;
  markers?: string[];
  segments: SegmentDef[];
  units: Record<string, string>;
  evidence: Record<string, string>;
  body_mass_kg: number;
  license: string;
};

export type Trial = {
  header: TrialHeader;
  data: Float32Array;
  motionType: MotionType;
  source: "storage" | "sample";
  col: (name: string) => number;
};

export const SAMPLE_TRIALS: { id: string; label: string; mph: number; level: string }[] = [
  { id: "pitch-1031_2", label: "투구 기록 샘플 · 90.4 mph", mph: 90.4, level: "college" },
  { id: "swing-103_1", label: "타격 기록 샘플 · 타구 속도 97.2 mph", mph: 97.2, level: "high_school" },
];

export function motionOf(id: string): MotionType {
  return id.startsWith("swing-") ? "swing" : "pitch";
}

function storageBase(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return url ? `${url.replace(/\/$/, "")}/storage/v1/object/public/trials` : null;
}

async function fetchPair(base: string, motion: MotionType, id: string) {
  const [h, b] = await Promise.all([
    fetch(`${base}/${motion}/${id}.json`),
    fetch(`${base}/${motion}/${id}.bin`),
  ]);
  if (!h.ok || !b.ok) throw new Error(`기록 파일을 찾지 못했습니다: ${id}`);
  const header = (await h.json()) as TrialHeader;
  const data = new Float32Array(await b.arrayBuffer());
  if (data.length !== header.frames * header.columns.length) {
    throw new Error(`기록 파일 크기가 헤더와 다릅니다: ${id}`);
  }
  return { header, data };
}

// Storage를 먼저 읽습니다. 실패하면 앱에 포함된 샘플을 읽습니다.
export async function loadTrial(id: string): Promise<Trial> {
  const motionType = motionOf(id);
  const base = storageBase();
  let pair: { header: TrialHeader; data: Float32Array } | null = null;
  let source: Trial["source"] = "storage";
  if (base) {
    try {
      pair = await fetchPair(base, motionType, id);
    } catch {
      pair = null;
    }
  }
  if (!pair) {
    pair = await fetchPair("/samples", motionType, id);
    source = "sample";
  }
  const index = new Map(pair.header.columns.map((c, i) => [c, i]));
  return {
    ...pair,
    motionType,
    source,
    col: (name) => index.get(name) ?? -1,
  };
}

export function value(trial: Trial, frame: number, column: number): number {
  return trial.data[frame * trial.header.columns.length + column];
}

// 관절 이름(헤더의 joints 키)으로 three.js 좌표를 돌려줍니다. 결측이면 null입니다.
export function jointAt(
  trial: Trial,
  frame: number,
  joint: string,
): [number, number, number] | null {
  const base = trial.header.joints[joint];
  if (!base) return null;
  const ix = trial.col(`${base}_x`);
  if (ix < 0) return null;
  const x = value(trial, frame, ix);
  const y = value(trial, frame, ix + 1);
  const z = value(trial, frame, ix + 2);
  if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) return null;
  return [x, z, -y];
}

// 원시 마커(C3D, 실측) 좌표입니다. 없거나 가려진 프레임이면 null입니다.
export function markerAt(trial: Trial, frame: number, name: string): [number, number, number] | null {
  const ix = trial.col(`mk_${name}_x`);
  if (ix < 0) return null;
  const x = value(trial, frame, ix);
  const y = value(trial, frame, ix + 1);
  const z = value(trial, frame, ix + 2);
  if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) return null;
  return [x, z, -y];
}

export function series(trial: Trial, column: string): Float32Array | null {
  const c = trial.col(column);
  if (c < 0) return null;
  const n = trial.header.frames;
  const w = trial.header.columns.length;
  const out = new Float32Array(n);
  for (let f = 0; f < n; f++) out[f] = trial.data[f * w + c];
  return out;
}

export function frameAtTime(trial: Trial, tMs: number): number {
  const t = series(trial, "t_ms");
  if (!t) return 0;
  let best = 0;
  for (let f = 0; f < t.length; f++) {
    if (Math.abs(t[f] - tMs) < Math.abs(t[best] - tMs)) best = f;
  }
  return best;
}

export const EVENT_LABELS: Record<string, string> = {
  peak_knee_height: "다리 들기",
  foot_contact: "앞발 닿음",
  foot_plant: "앞발 체중 실림",
  max_external_rotation: "팔 뒤로 젖힘",
  ball_release: "공 놓는 순간",
  max_internal_rotation: "팔 안쪽 회전",
  front_foot_contact: "앞발 닿음",
  front_foot_plant: "앞발 체중 실림",
  contact: "공 맞힌 순간",
};

// 이벤트 버튼·눈금 hover 설명 및 기술 용어 병기용
export const EVENT_HINTS: Record<string, string> = {
  peak_knee_height: "다리를 가장 높이 든 순간",
  foot_contact: "앞발이 닿은 순간 (앞발 착지)",
  foot_plant: "앞발에 체중이 실린 순간 (앞발 고정)",
  max_external_rotation: "팔이 가장 뒤로 젖혀진 순간 (최대 외회전)",
  ball_release: "공 놓는 순간 (릴리스)",
  max_internal_rotation: "팔이 가장 안쪽으로 돈 순간 (최대 내회전)",
  front_foot_contact: "앞발이 닿은 순간 (앞발 착지)",
  front_foot_plant: "앞발에 체중이 실린 순간 (앞발 고정)",
  contact: "공을 맞힌 순간 (임팩트)",
};

// 그래프 점선 겹침 방지용 축약 이벤트 라벨
export const EVENT_SHORT_LABELS: Record<string, string> = {
  peak_knee_height: "다리 들기",
  foot_contact: "앞발 닿음",
  foot_plant: "체중 실림",
  max_external_rotation: "팔 젖힘",
  ball_release: "공 놓음",
  max_internal_rotation: "안쪽 회전",
  front_foot_contact: "앞발 닿음",
  front_foot_plant: "체중 실림",
  contact: "공 맞힘",
};

export const SEGMENT_LABELS: Record<string, string> = {
  pelvis: "골반",
  torso: "몸통",
  thigh_lead: "앞다리 허벅지",
  shank_lead: "앞다리 정강이",
  thigh_rear: "뒷다리 허벅지",
  shank_rear: "뒷다리 정강이",
  upper_arm_throw: "던지는 쪽 위팔",
  forearm_throw: "던지는 쪽 아래팔",
  hand_throw: "던지는 손",
  upper_arm_glove: "글러브 쪽 위팔",
  forearm_glove: "글러브 쪽 아래팔",
  hand_glove: "글러브 손",
  upper_arm_lead: "앞쪽 위팔",
  forearm_lead: "앞쪽 아래팔",
  hand_lead: "앞쪽 손",
  upper_arm_rear: "뒤쪽 위팔",
  forearm_rear: "뒤쪽 아래팔",
  hand_rear: "뒤쪽 손",
  bat: "배트",
};

// 좁은 순서 타임라인 표시용 축약 부위명
export const SEGMENT_SHORT_LABELS: Record<string, string> = {
  pelvis: "골반",
  torso: "몸통",
  upper_arm_throw: "위팔",
  forearm_throw: "아래팔",
  hand_throw: "손",
  upper_arm_lead: "위팔",
  forearm_lead: "아래팔",
  hand_lead: "손",
};

// 힘 전달 사슬 순서(몸 중심 → 끝) 반환
export function chainSegments(motion: MotionType): string[] {
  return motion === "pitch"
    ? ["pelvis", "torso", "upper_arm_throw", "forearm_throw", "hand_throw"]
    : ["pelvis", "torso", "upper_arm_lead", "forearm_lead", "hand_lead"];
}

export type ChainPeak = { segment: string; tMs: number; peak: number };

// 동작 구간(첫 착지 300 ms 전 ~ 기준 이벤트 50 ms 후) 내 정점 탐색 (팔로스루 제외)
export function chainPeaks(trial: Trial): ChainPeak[] {
  const t = series(trial, "t_ms");
  if (!t) return [];
  const ev = Object.values(trial.header.events_ms).filter((v) => v <= 0);
  const start = Math.min(...ev, 0) - 300;
  const end = 50;
  return chainSegments(trial.motionType).flatMap((seg) => {
    const ke = series(trial, `ke_${seg}`);
    if (!ke) return [];
    let best = -1;
    for (let f = 0; f < ke.length; f++) {
      if (t[f] < start || t[f] > end || Number.isNaN(ke[f])) continue;
      if (best < 0 || ke[f] > ke[best]) best = f;
    }
    return best < 0 ? [] : [{ segment: seg, tMs: t[best], peak: ke[best] }];
  });
}
