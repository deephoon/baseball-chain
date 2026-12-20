// 브라우저에서 영상의 자세를 추정합니다(MediaPipe Pose Landmarker, Apache-2.0).
// 영상은 기기 밖으로 나가지 않습니다. 모델과 WASM은 이 사이트(/mediapipe)에서 받습니다.

import type { PoseLandmarker } from "@mediapipe/tasks-vision";
import type { ChainInput, Vec3Series } from "./chain";

export type MotionKind = "swing" | "pitch";
export type Side = "R" | "L";

// MediaPipe 관절 번호
export const LM = {
  lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28,
} as const;

// 화면에 그릴 뼈대 연결
export const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30],
];

export type PoseFrame = {
  mediaMs: number; // 영상 파일 안의 시각
  image: Float32Array | null; // 33 × [x, y, visibility] (0~1 화면 비율)
  world: Float32Array | null; // 33 × [x, y, z] (m, 엉덩이 중심, y 아래쪽)
};

export type ModelKind = "lite" | "full";

export type Extraction = {
  frames: PoseFrame[]; // 분석한 프레임(시간 간격 = 1 / hz)
  hz: number; // 분석 프레임의 실제 시간 기준 속도
  fileFps: number; // 파일의 프레임 속도(추정)
  width: number;
  height: number;
  brightness: number; // 0~255 평균 밝기
  delegate: "GPU" | "CPU";
  model: ModelKind;
  scannedS: number; // 정밀 분석한 구간 길이(실제 시간, 초)
};

// 가볍게 돌리기 위한 기준입니다.
// - 분석 속도 상한 120Hz: 240fps 영상은 1프레임씩 건너뜁니다(1프레임 = 8.3 ms, 순서 판정에 충분).
// - 두 단계 처리: 먼저 30Hz로 훑어 손이 가장 빠른 순간을 찾고, 그 앞 0.9초 ~ 뒤 0.35초만 정밀 분석합니다.
export const MAX_ANALYSIS_HZ = 120;
const SCAN_HZ = 30;
const WINDOW_BEFORE_S = 0.9;
const WINDOW_AFTER_S = 0.35;

const landmarkers = new Map<ModelKind, Promise<{ lm: PoseLandmarker; delegate: "GPU" | "CPU" }>>();

export function loadLandmarker(model: ModelKind = "lite") {
  let p = landmarkers.get(model);
  if (!p) {
    p = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
      const make = (delegate: "GPU" | "CPU") =>
        PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: `/mediapipe/pose_landmarker_${model}.task`, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      try {
        return { lm: await make("GPU"), delegate: "GPU" as const };
      } catch {
        return { lm: await make("CPU"), delegate: "CPU" as const };
      }
    })();
    p.catch(() => landmarkers.delete(model));
    landmarkers.set(model, p);
  }
  return p;
}

function once(el: HTMLMediaElement, ev: string) {
  return new Promise<void>((res, rej) => {
    const ok = () => { cleanup(); res(); };
    const bad = () => { cleanup(); rej(new Error("영상을 읽지 못했어요. 다른 형식(MP4, MOV)으로 시도해 주세요.")); };
    const cleanup = () => { el.removeEventListener(ev, ok); el.removeEventListener("error", bad); };
    el.addEventListener(ev, ok);
    el.addEventListener("error", bad);
  });
}

async function seek(video: HTMLVideoElement, t: number) {
  if (Math.abs(video.currentTime - t) < 1e-4) return;
  const p = once(video, "seeked");
  video.currentTime = t;
  await p;
}

// 재생하면서 프레임 간격을 잽니다. 지원하지 않는 브라우저는 30fps로 가정합니다.
export async function estimateFps(video: HTMLVideoElement): Promise<number> {
  type RVFC = (cb: (now: number, meta: { mediaTime: number }) => void) => number;
  const rvfc = (video as unknown as { requestVideoFrameCallback?: RVFC }).requestVideoFrameCallback?.bind(video);
  if (!rvfc) return 30;
  const times: number[] = [];
  video.muted = true;
  video.playbackRate = 0.5;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.pause();
      resolve();
    };
    const tick = (_: number, meta: { mediaTime: number }) => {
      times.push(meta.mediaTime);
      if (times.length >= 16) finish();
      else rvfc(tick);
    };
    rvfc(tick);
    video.play().catch(finish);
    setTimeout(finish, 2500);
  });
  video.playbackRate = 1;
  const d = times.slice(1).map((t, i) => t - times[i]).filter((x) => x > 1e-4).sort((a, b) => a - b);
  if (d.length < 3) return 30;
  const fps = 1 / d[0]; // 가장 짧은 간격 = 한 프레임(재생 중 건너뛴 프레임 제외)
  const common = [24, 25, 30, 50, 60, 120, 240];
  return common.reduce((best, c) => (Math.abs(c - fps) < Math.abs(best - fps) ? c : best), common[0]);
}

// 손목(골반 중심 기준) 화면 속도가 가장 큰 분석 프레임 번호를 찾습니다. 훑기 단계에서 씁니다.
function fastestHand(frames: PoseFrame[], aspect: number): number {
  let best = -1, bestV = -1;
  const rel = (f: PoseFrame, k: number) => {
    const im = f.image!;
    const hx = (im[LM.lHip * 3] + im[LM.rHip * 3]) / 2, hy = (im[LM.lHip * 3 + 1] + im[LM.rHip * 3 + 1]) / 2;
    return [(im[k * 3] - hx) * aspect, im[k * 3 + 1] - hy];
  };
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    if (!a.image || !b.image) continue;
    for (const k of [LM.lWrist, LM.rWrist]) {
      const [ax, ay] = rel(a, k), [bx, by] = rel(b, k);
      const v = Math.hypot(bx - ax, by - ay);
      if (v > bestV) { bestV = v; best = i; }
    }
  }
  return best;
}

export async function extractPoses(
  video: HTMLVideoElement,
  opts: {
    startS: number; // 파일 시각(초)
    endS: number;
    fileFps: number;
    slow: number; // 슬로모션 배율(원본 = 1). 실제 시간 = 파일 시간 / slow
    model?: ModelKind;
    onProgress?: (done: number, total: number, phase: "scan" | "detail") => void;
    signal?: AbortSignal;
  },
): Promise<Extraction> {
  const model = opts.model ?? "lite";
  const { lm, delegate } = await loadLandmarker(model);
  const fileStep = 1 / opts.fileFps; // 파일 1프레임(초)
  const realFps = opts.fileFps * opts.slow;
  const stride = Math.max(1, Math.round(realFps / MAX_ANALYSIS_HZ)); // 정밀 단계에서 건너뛸 프레임 수
  const hz = realFps / stride;
  const fileFrames = Math.max(1, Math.floor((opts.endS - opts.startS) / fileStep));

  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let lumSum = 0, lumN = 0;
  let ts = 0; // MediaPipe에 넘기는 시각(ms). 실제 시간 기준이고 계속 늘어나야 합니다.
  video.pause();

  const detectAt = async (fileIdx: number, dtMs: number): Promise<PoseFrame> => {
    if (opts.signal?.aborted) throw new DOMException("취소했습니다.", "AbortError");
    // 프레임 가운데 시각으로 이동해야 경계에서 앞 프레임이 잡히지 않습니다.
    await seek(video, Math.min(opts.startS + (fileIdx + 0.5) * fileStep, video.duration - 1e-3));
    ts += dtMs;
    const res = lm.detectForVideo(video, ts);
    const img = res.landmarks[0];
    const wld = res.worldLandmarks[0];
    if (ctx && lumN < 32 * 32 * 40) {
      ctx.drawImage(video, 0, 0, 32, 32);
      const d = ctx.getImageData(0, 0, 32, 32).data;
      for (let k = 0; k < d.length; k += 4) lumSum += 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2];
      lumN += d.length / 4;
    }
    return {
      mediaMs: (opts.startS + fileIdx * fileStep) * 1000,
      image: img ? Float32Array.from(img.flatMap((p) => [p.x, p.y, p.visibility ?? 0])) : null,
      world: wld ? Float32Array.from(wld.flatMap((p) => [p.x, p.y, p.z])) : null,
    };
  };
  const yieldUi = () => new Promise((r) => setTimeout(r, 0));

  // 1) 훑기: 실제 시간 30Hz로 손이 가장 빠른 순간을 찾습니다. 구간이 짧으면 건너뜁니다.
  const windowFrames = Math.ceil((WINDOW_BEFORE_S + WINDOW_AFTER_S) * realFps);
  let from = 0, to = fileFrames - 1;
  if (fileFrames > windowFrames * 1.3) {
    const scanStride = Math.max(1, Math.round(realFps / SCAN_HZ));
    const idx: number[] = [];
    for (let i = 0; i < fileFrames; i += scanStride) idx.push(i);
    const scan: PoseFrame[] = [];
    for (let j = 0; j < idx.length; j++) {
      scan.push(await detectAt(idx[j], 1000 / SCAN_HZ));
      opts.onProgress?.(j + 1, idx.length, "scan");
      if (j % 4 === 3) await yieldUi();
    }
    const peak = fastestHand(scan, video.videoWidth / Math.max(1, video.videoHeight));
    ts += 1000; // 정밀 단계는 새 구간이라 시각을 띄웁니다.
    if (peak >= 0) {
      const center = idx[peak];
      from = Math.max(0, center - Math.round(WINDOW_BEFORE_S * realFps));
      to = Math.min(fileFrames - 1, center + Math.round(WINDOW_AFTER_S * realFps));
    }
  }

  // 2) 정밀: 동작 구간만 분석 속도 상한(120Hz)으로 분석합니다.
  const frames: PoseFrame[] = [];
  const total = Math.floor((to - from) / stride) + 1;
  for (let j = 0, i = from; i <= to; i += stride, j++) {
    frames.push(await detectAt(i, 1000 / hz));
    opts.onProgress?.(j + 1, total, "detail");
    if (j % 6 === 5) await yieldUi();
  }
  return {
    frames,
    hz,
    fileFps: opts.fileFps,
    width: video.videoWidth,
    height: video.videoHeight,
    brightness: lumN ? lumSum / lumN : 128,
    delegate,
    model,
    scannedS: frames.length / hz,
  };
}

// ---------- 품질 점검 ----------

export type QualityIssue = { level: "error" | "warn"; text: string };

export function checkQuality(ex: Extraction): { detectRate: number; issues: QualityIssue[] } {
  const n = ex.frames.length;
  const found = ex.frames.filter((f) => f.image).length;
  const detectRate = n ? found / n : 0;
  const issues: QualityIssue[] = [];
  if (n < 20) issues.push({ level: "error", text: "분석할 프레임이 너무 적어요. 분석 구간을 더 길게 골라 주세요." });
  if (detectRate < 0.6) issues.push({ level: "error", text: `사람을 찾은 프레임이 ${Math.round(detectRate * 100)}%예요. 전신이 화면에 들어오게 다시 찍어 주세요.` });
  else if (detectRate < 0.9) issues.push({ level: "warn", text: `사람을 찾지 못한 프레임이 ${Math.round((1 - detectRate) * 100)}% 있어요. 빈 구간은 앞뒤 값으로 채웠어요.` });
  const vis = (idx: number) => {
    const v = ex.frames.filter((f) => f.image).map((f) => f.image![idx * 3 + 2]);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  };
  if (Math.min(vis(LM.lAnkle), vis(LM.rAnkle)) < 0.5) issues.push({ level: "warn", text: "발이 잘 보이지 않아요. 발끝까지 화면에 들어오게 찍어 주세요. 앞발 착지 시점이 부정확할 수 있어요." });
  const edge = ex.frames.some((f) => f.image && [LM.lAnkle, LM.rAnkle, LM.lWrist, LM.rWrist].some((k) => {
    const x = f.image![k * 3], y = f.image![k * 3 + 1];
    return x < 0.01 || x > 0.99 || y < 0.01 || y > 0.99;
  }));
  if (edge) issues.push({ level: "warn", text: "손이나 발이 화면 밖으로 나가요. 조금 더 멀리서 찍어 주세요." });
  if (ex.brightness < 60) issues.push({ level: "warn", text: "영상이 어두워요. 밝은 곳에서 찍으면 관절 위치를 더 정확히 찾아요." });
  const realHz = ex.hz;
  if (realHz < 100) issues.push({ level: "warn", text: `실제 시간 기준 ${Math.round(realHz)}fps예요. 손과 팔이 번져 타이밍 오차가 커요(1프레임 = ${Math.round(1000 / realHz)} ms). 120~240fps 슬로모션으로 찍어 주세요.` });
  return { detectRate, issues };
}

// ---------- 사슬 계산 입력으로 바꾸기 ----------

// MediaPipe world 좌표(y 아래쪽)를 y 위쪽으로 바꿉니다.
function worldSeries(ex: Extraction, idx: number): Vec3Series {
  const out = new Float64Array(ex.frames.length * 3).fill(NaN);
  ex.frames.forEach((f, i) => {
    if (!f.world || !f.image || f.image[idx * 3 + 2] < 0.3) return; // 신뢰도 낮은 점은 결측 처리
    out[i * 3] = f.world[idx * 3];
    out[i * 3 + 1] = -f.world[idx * 3 + 1];
    out[i * 3 + 2] = f.world[idx * 3 + 2];
  });
  return out;
}

// 화면 좌표의 발목 높이를 m 단위로 바꿉니다(카메라 고정 가정).
// 배율 = 3D 좌표의 엉덩이–발목 길이 / 화면의 엉덩이–발목 길이(중앙값).
function ankleHeight(ex: Extraction, hip: number, ankle: number): Float64Array {
  const aspect = ex.width / Math.max(1, ex.height);
  const ratios: number[] = [];
  const out = new Float64Array(ex.frames.length).fill(NaN);
  ex.frames.forEach((f, i) => {
    if (!f.image || !f.world || f.image[ankle * 3 + 2] < 0.3) return;
    const wi = Math.hypot(f.world[hip * 3] - f.world[ankle * 3], f.world[hip * 3 + 1] - f.world[ankle * 3 + 1], f.world[hip * 3 + 2] - f.world[ankle * 3 + 2]);
    const ii = Math.hypot((f.image[hip * 3] - f.image[ankle * 3]) * aspect, f.image[hip * 3 + 1] - f.image[ankle * 3 + 1]);
    if (ii > 1e-3) ratios.push(wi / ii);
    out[i] = -f.image[ankle * 3 + 1];
  });
  ratios.sort((a, b) => a - b);
  const scale = ratios.length ? ratios[ratios.length >> 1] : 1;
  return out.map((v) => v * scale);
}

export function toChainInput(ex: Extraction, motion: MotionKind, side: Side): ChainInput {
  // 오른손잡이는 왼쪽이 앞(투수 쪽)입니다. 투구 팔은 던지는 팔, 타격 팔은 앞팔입니다.
  const lead = side === "R" ? "l" : "r";
  const rear = side === "R" ? "r" : "l";
  const armSide = motion === "pitch" ? rear : lead;
  const k = (s: "l" | "r", part: "Hip" | "Shoulder" | "Elbow" | "Wrist" | "Knee" | "Ankle") =>
    LM[`${s}${part}` as keyof typeof LM];
  const w = (idx: number) => worldSeries(ex, idx);
  return {
    hz: ex.hz,
    leadHip: w(k(lead, "Hip")),
    rearHip: w(k(rear, "Hip")),
    leadShoulder: w(k(lead, "Shoulder")),
    rearShoulder: w(k(rear, "Shoulder")),
    armShoulder: w(k(armSide, "Shoulder")),
    armElbow: w(k(armSide, "Elbow")),
    armWrist: w(k(armSide, "Wrist")),
    leadKnee: w(k(lead, "Knee")),
    leadAnkle: w(k(lead, "Ankle")),
    armMode: motion === "pitch" ? "elbowExtension" : "upperArm",
    planeAxis: [1, 0], // 화면 가로 = 투수–포수 방향(측면 촬영)
    leadAnkleHeight: ankleHeight(ex, k(lead, "Hip"), k(lead, "Ankle")),
  };
}
