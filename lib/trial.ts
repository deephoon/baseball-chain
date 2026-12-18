// 시행(trial) 파일을 읽고, 프레임별 값을 꺼내는 도구입니다.
// 파일 형식: {id}.json(헤더) + {id}.bin(float32, little-endian, frames × columns, 행 우선).
// 좌표계: 원본은 z가 위쪽(m)입니다. three.js는 y가 위쪽이므로 (x, y, z) → (x, z, -y)로 바꿉니다.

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
  { id: "pitch-1031_2", label: "투구 샘플 · 90.4 mph", mph: 90.4, level: "college" },
  { id: "swing-103_1", label: "타격 샘플 · 타구 속도 97.2 mph", mph: 97.2, level: "high_school" },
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
  if (!h.ok || !b.ok) throw new Error(`시행 파일을 찾지 못했습니다: ${id}`);
  const header = (await h.json()) as TrialHeader;
  const data = new Float32Array(await b.arrayBuffer());
  if (data.length !== header.frames * header.columns.length) {
    throw new Error(`시행 파일 크기가 헤더와 다릅니다: ${id}`);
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
  peak_knee_height: "다리 최고점",
  foot_contact: "앞발 착지",
  foot_plant: "앞발 고정",
  max_external_rotation: "최대 외회전",
  ball_release: "릴리스",
  max_internal_rotation: "최대 내회전",
  front_foot_contact: "앞발 착지",
  front_foot_plant: "앞발 고정",
  contact: "임팩트",
};

export const SEGMENT_LABELS: Record<string, string> = {
  pelvis: "골반",
  torso: "몸통",
  thigh_lead: "앞다리 허벅지",
  shank_lead: "앞다리 정강이",
  thigh_rear: "뒷다리 허벅지",
  shank_rear: "뒷다리 정강이",
  upper_arm_throw: "던지는 팔 위팔",
  forearm_throw: "던지는 팔 아래팔",
  hand_throw: "던지는 손",
  upper_arm_glove: "글러브 팔 위팔",
  forearm_glove: "글러브 팔 아래팔",
  hand_glove: "글러브 손",
  upper_arm_lead: "앞팔 위팔",
  forearm_lead: "앞팔 아래팔",
  hand_lead: "앞손",
  upper_arm_rear: "뒷팔 위팔",
  forearm_rear: "뒷팔 아래팔",
  hand_rear: "뒷손",
  bat: "배트",
};

// 힘 전달 사슬(몸 중심 → 끝)입니다. 순서대로 운동 에너지 최고점이 오면 전달이 좋습니다.
export function chainSegments(motion: MotionType): string[] {
  return motion === "pitch"
    ? ["pelvis", "torso", "upper_arm_throw", "forearm_throw", "hand_throw"]
    : ["pelvis", "torso", "upper_arm_lead", "forearm_lead", "hand_lead"];
}

export type ChainPeak = { segment: string; tMs: number; peak: number };

// 동작 구간(첫 착지 300 ms 전 ~ 기준 이벤트 50 ms 후) 안에서 최고점을 찾습니다.
// 동작 뒤 팔로스루의 큰 값은 제외합니다.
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
