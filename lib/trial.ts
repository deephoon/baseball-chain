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
  force_signs_fixed?: boolean;
  license: string;
};

export type Trial = {
  header: TrialHeader;
  data: Float32Array;
  motionType: MotionType;
  source: "storage" | "sample" | "local";
  col: (name: string) => number;
};

export const SAMPLE_TRIALS: { id: string; label: string; mph: number; level: string }[] = [
  { id: "pitch-1031_2", label: "투구 샘플 · 145.5 km/h", mph: 90.4, level: "college" },
  { id: "swing-103_1", label: "타격 샘플 · 타구 156.4 km/h", mph: 97.2, level: "high_school" },
];

// Storage(전체 3D 파일) 연결 여부. 카탈로그도 같은 Supabase 주소를 써서 카탈로그가 열리면 이것도 참
export const hasTrialStorage = () => !!process.env.NEXT_PUBLIC_SUPABASE_URL;

// 3D 파일(관절 · 힘판)을 열 수 있는 기록인지. Storage가 있으면 전부, 없으면(샘플 전용) 앱 내장 샘플만
// /explore 표 · 비슷한 선수 · 영상 분석의 비슷한 측정 선수 링크가 이 판별 하나를 씀
export function canOpenTrial(id: string, storage: boolean = hasTrialStorage()): boolean {
  return storage || SAMPLE_TRIALS.some((s) => s.id === id);
}

export function motionOf(id: string): MotionType {
  return id.startsWith("swing-") ? "swing" : "pitch";
}

function storageBase(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return url ? `${url.replace(/\/$/, "")}/storage/v1/object/public/trials` : null;
}

async function fetchPair(base: string, motion: MotionType, id: string) {
  const signal = AbortSignal.timeout(12000);
  const [h, b] = await Promise.all([
    fetch(`${base}/${motion}/${id}.json`, { signal }),
    fetch(`${base}/${motion}/${id}.bin`, { signal }),
  ]);
  if (!h.ok || !b.ok) throw new Error(`동작 파일을 찾지 못했어요: ${id}`);
  const header = (await h.json()) as TrialHeader;
  const data = new Float32Array(await b.arrayBuffer());
  if (header.id !== id || !Number.isInteger(header.frames) || header.frames < 1 ||
      data.length !== header.frames * header.columns.length) {
    throw new Error(`동작 파일이 기록 정보와 맞지 않아요: ${id}`);
  }
  // 어느 한 축이라도 기록 전체에서 빠졌다면 보간이 불가능하다.
  const shoulders = motion === "pitch" ? ["throw_shoulder", "glove_shoulder"] : ["lead_shoulder", "rear_shoulder"];
  for (const joint of ["lead_hip", "rear_hip", "thorax_prox", "thorax_dist", ...shoulders]) {
    const col = header.columns.indexOf(header.joints[joint] + "_x");
    let valid = false;
    if (col >= 0 && col + 2 < header.columns.length) {
      for (let i = col; i < data.length; i += header.columns.length) {
        if (Number.isFinite(data[i]) && Number.isFinite(data[i+1]) && Number.isFinite(data[i+2])) {
          valid = true;
          break;
        }
      }
    }
    if (!valid) throw new Error("몸통이나 어깨의 위치 정보가 부족해 자세를 표시할 수 없어요.");
  }
  return { header, data };
}

// Storage를 먼저 읽습니다. 실패하면 앱에 포함된 샘플을 읽습니다.
export async function loadTrial(id: string): Promise<Trial> {
  const motionType = motionOf(id);
  const base = storageBase();
  let pair: { header: TrialHeader; data: Float32Array } | null = null;
  let source: Trial["source"] = "storage";
  let storageError: unknown;
  if (base) {
    // 내장 샘플은 즉시 전환하고 나머지는 같은 기록만 한 번 더 요청한다.
    try {
      pair = await fetchPair(base, motionType, id);
    } catch {
      if (!canOpenTrial(id, false)) {
        await new Promise(resolve => setTimeout(resolve, 400));
        try {
          pair = await fetchPair(base, motionType, id);
        } catch (error) {
          storageError = error;
        }
      }
    }
  }
  if (!pair && canOpenTrial(id, false)) {
    pair = await fetchPair("/samples", motionType, id);
    source = "sample";
  }
  if (!pair && process.env.NODE_ENV === "development") {
    pair = await fetchPair("/api/local-trials", motionType, id).catch(() => null);
    source = "local";
  }
  if (!pair) throw storageError ?? new Error("이 기록의 동작 파일에 연결할 수 없어요.");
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
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return [x, z, -y];
}

// 원시 마커(C3D, 실측) 좌표입니다. 없거나 가려진 프레임이면 null입니다.
export function markerAt(trial: Trial, frame: number, name: string): [number, number, number] | null {
  const ix = trial.col(`mk_${name}_x`);
  if (ix < 0) return null;
  const x = value(trial, frame, ix);
  const y = value(trial, frame, ix + 1);
  const z = value(trial, frame, ix + 2);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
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
  peak_knee_height: "레그킥 최고점",
  foot_contact: "앞발 착지",
  foot_plant: "앞발 고정",
  max_external_rotation: "최대 레이백",
  ball_release: "릴리스",
  max_internal_rotation: "팔로스루",
  front_foot_contact: "앞발 착지",
  front_foot_plant: "앞발 고정",
  contact: "임팩트",
};

// 이벤트 hover 설명 (현장 용어 풀이)
export const EVENT_HINTS: Record<string, string> = {
  peak_knee_height: "앞다리를 가장 높이 든 순간",
  foot_contact: "내딛은 앞발이 땅에 닿은 순간",
  foot_plant: "앞발에 체중이 실려 버티기 시작한 순간",
  max_external_rotation: "던지는 팔이 가장 뒤로 젖혀진 순간 (어깨 최대 외회전)",
  ball_release: "공이 손을 떠나는 순간",
  max_internal_rotation: "릴리스 뒤 팔이 안쪽으로 가장 많이 돈 순간 (어깨 최대 내회전)",
  front_foot_contact: "내딛은 앞발이 땅에 닿은 순간",
  front_foot_plant: "앞발에 체중이 실려 버티기 시작한 순간",
  contact: "배트에 공이 맞은 순간",
};

// 그래프 점선 겹침 방지용 축약 이벤트 라벨
export const EVENT_SHORT_LABELS: Record<string, string> = {
  peak_knee_height: "레그킥",
  foot_contact: "앞발 착지",
  foot_plant: "앞발 고정",
  max_external_rotation: "레이백",
  ball_release: "릴리스",
  max_internal_rotation: "팔로스루",
  front_foot_contact: "앞발 착지",
  front_foot_plant: "앞발 고정",
  contact: "임팩트",
};

// 기준 시점(0 ms) 이름: 투구 릴리스, 타격 임팩트
export function zeroLabel(motion: MotionType): string {
  return motion === "pitch" ? "릴리스" : "임팩트";
}

// 기준 시점 상대 시간 표기 ("임팩트 120 ms 전" 형태)
export function relTime(ms: number, motion: MotionType): string {
  const r = Math.round(ms);
  const z = zeroLabel(motion);
  if (r === 0) return z;
  return `${z} ${Math.abs(r)} ms ${r < 0 ? "전" : "후"}`;
}

// 속도 단위 변환 (국내 표기 km/h 우선)
export const MPH_TO_KMH = 1.609344;
export function kmh(mph: number): number {
  return mph * MPH_TO_KMH;
}

export const SEGMENT_LABELS: Record<string, string> = {
  pelvis: "골반",
  torso: "몸통",
  thigh_lead: "앞다리 허벅지",
  shank_lead: "앞다리 정강이",
  thigh_rear: "뒷다리 허벅지",
  shank_rear: "뒷다리 정강이",
  upper_arm_throw: "던지는 팔 위팔",
  forearm_throw: "던지는 팔 팔뚝",
  hand_throw: "던지는 손",
  upper_arm_glove: "글러브 팔 위팔",
  forearm_glove: "글러브 팔 팔뚝",
  hand_glove: "글러브 손",
  upper_arm_lead: "앞팔 위팔",
  forearm_lead: "앞팔 팔뚝",
  hand_lead: "앞손",
  upper_arm_rear: "뒷팔 위팔",
  forearm_rear: "뒷팔 팔뚝",
  hand_rear: "뒷손",
  bat: "배트",
};

const ARM_PART: Record<string, string> = { upper_arm: "위팔", forearm: "팔뚝", hand: "손" };

// 실제 좌우 방향을 넣은 부위 이름
// 투구: 던지는 팔 = 주로 쓰는 손 쪽, 타격: 앞팔 = 타석 방향 반대쪽 (오른손 타자 앞팔 = 왼팔)
export function segmentLabel(seg: string, handedness: string, short = false): string {
  const m = /^(upper_arm|forearm|hand)_(throw|glove|lead|rear)$/.exec(seg);
  if (!m) return SEGMENT_LABELS[seg] ?? seg;
  const part = ARM_PART[m[1]];
  if (short) return part;
  const dominantSide = m[2] === "throw" || m[2] === "rear";
  const side = dominantSide === (handedness !== "L") ? "오른" : "왼";
  return part === "손" ? `${side}손` : `${side}쪽 ${part}`;
}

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
