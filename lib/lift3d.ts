// 2D → 3D 보정(실험)입니다. MediaPipe의 화면 좌표(2D)를 MotionBERT(Apache-2.0)에 넣어
// 시간 흐름을 함께 본 3D 좌표를 다시 추정합니다. 모든 계산은 브라우저에서 합니다.
//
// 모델: MotionBERT Full(H36M 3D 자세 미세조정 가중치)을 ONNX로 바꾸고 8비트로 줄인 파일입니다(약 44 MB).
//   좌우 반전 평균(flip)이 모델 안에 들어 있습니다. 입력 [1, F, 17, 3], 출력 [1, F, 17, 3], F ≤ 243.
// 가중치는 Human3.6M으로 학습했습니다. Human3.6M은 비상업 연구용 데이터라서 유료 기능에는 쓰지 않습니다.
//
// 이 파일의 함수는 순수 함수입니다(모델 실행만 runModel로 받습니다). 그래서 Node 검증 스크립트에서도 씁니다.

import type { Extraction } from "./pose";

export const LIFT_MODEL_URL = process.env.NEXT_PUBLIC_LIFT_MODEL_URL ?? "/models/motionbert-full-q8.onnx";
export const LIFT_MODEL_MB = 44;
const CLIP = 243; // 학습 길이

// H36M 17관절 ← MediaPipe 33관절
// 0 골반 중심, 1 오른엉덩이, 2 오른무릎, 3 오른발목, 4 왼엉덩이, 5 왼무릎, 6 왼발목, 7 척추, 8 가슴(목),
// 9 코, 10 머리 위, 11 왼어깨, 12 왼팔꿈치, 13 왼손목, 14 오른어깨, 15 오른팔꿈치, 16 오른손목
const DIRECT: [number, number][] = [
  [1, 24], [2, 26], [3, 28], [4, 23], [5, 25], [6, 27], [9, 0],
  [11, 11], [12, 13], [13, 15], [14, 12], [15, 14], [16, 16],
];
// 되돌려 쓸 관절(H36M → MediaPipe). 머리와 몸통 가운데 점은 쓰지 않습니다.
const BACK: [number, number][] = DIRECT.filter(([h]) => h !== 9);

export type RunModel = (input: Float32Array, frames: number) => Promise<Float32Array>;

function interpMissing(v: Float64Array, ok: boolean[]) {
  const idx = ok.flatMap((o, i) => (o ? [i] : []));
  if (idx.length === 0) return;
  for (let i = 0; i < v.length; i++) {
    if (ok[i]) continue;
    let a = -1, b = -1;
    for (const k of idx) {
      if (k < i) a = k;
      else { b = k; break; }
    }
    v[i] = a < 0 ? v[b] : b < 0 ? v[a] : v[a] + ((v[b] - v[a]) * (i - a)) / (b - a);
  }
}

// 모델 입력을 만듭니다: 화소 좌표 → 영상 전체에서 사람을 감싸는 정사각형 기준 [-1, 1] (MotionBERT crop_scale와 같음).
export function buildInput(ex: Extraction): Float32Array | null {
  const F = ex.frames.length;
  const ok = ex.frames.map((f) => !!f.image);
  if (ok.filter(Boolean).length < 10) return null;
  const px = (f: Float32Array, k: number) => [f[k * 3] * ex.width, f[k * 3 + 1] * ex.height, f[k * 3 + 2]];
  const raw = new Float64Array(F * 17 * 3);
  ex.frames.forEach((fr, i) => {
    if (!fr.image) return;
    const im = fr.image;
    const put = (j: number, p: number[]) => raw.set(p, (i * 17 + j) * 3);
    for (const [h, m] of DIRECT) put(h, px(im, m));
    const mid = (a: number, b: number) => px(im, a).map((v, c) => (v + px(im, b)[c]) / 2);
    const root = mid(23, 24), neck = mid(11, 12), ears = mid(7, 8);
    put(0, root);
    put(8, neck);
    put(7, root.map((v, c) => (v + neck[c]) / 2));
    // 머리 위: 귀 가운데에서 목 → 귀 방향으로 조금 더 올라간 점(근사)
    put(10, [ears[0] + (ears[0] - neck[0]) * 0.6, ears[1] + (ears[1] - neck[1]) * 0.6, Math.min(px(im, 7)[2], px(im, 8)[2])]);
  });
  // 사람을 못 찾은 프레임은 앞뒤 값으로 채우고 신뢰도를 낮춥니다.
  for (let j = 0; j < 17; j++) {
    for (let c = 0; c < 2; c++) {
      const v = new Float64Array(F);
      for (let i = 0; i < F; i++) v[i] = raw[(i * 17 + j) * 3 + c];
      interpMissing(v, ok);
      for (let i = 0; i < F; i++) raw[(i * 17 + j) * 3 + c] = v[i];
    }
    for (let i = 0; i < F; i++) if (!ok[i]) raw[(i * 17 + j) * 3 + 2] = 0.1;
  }
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (let i = 0; i < F * 17; i++) {
    if (raw[i * 3 + 2] === 0) continue;
    xmin = Math.min(xmin, raw[i * 3]); xmax = Math.max(xmax, raw[i * 3]);
    ymin = Math.min(ymin, raw[i * 3 + 1]); ymax = Math.max(ymax, raw[i * 3 + 1]);
  }
  const s = Math.max(xmax - xmin, ymax - ymin);
  if (!(s > 0)) return null;
  const xs = (xmin + xmax - s) / 2, ys = (ymin + ymax - s) / 2;
  const out = new Float32Array(F * 17 * 3);
  for (let i = 0; i < F * 17; i++) {
    out[i * 3] = Math.max(-1, Math.min(1, ((raw[i * 3] - xs) / s - 0.5) * 2));
    out[i * 3 + 1] = Math.max(-1, Math.min(1, ((raw[i * 3 + 1] - ys) / s - 0.5) * 2));
    out[i * 3 + 2] = raw[i * 3 + 2];
  }
  return out;
}

// 243프레임보다 길면 겹치게 나눠 돌리고 겹친 부분은 평균합니다.
export async function runChunks(input: Float32Array, F: number, run: RunModel): Promise<Float32Array> {
  const out = new Float32Array(F * 51);
  const w = new Float32Array(F);
  const starts: number[] = [];
  if (F <= CLIP) starts.push(0);
  else {
    for (let s = 0; s + CLIP < F; s += CLIP - 60) starts.push(s);
    starts.push(F - CLIP);
  }
  for (const s of starts) {
    const n = Math.min(CLIP, F - s);
    const y = await run(input.subarray(s * 51, (s + n) * 51), n);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 51; k++) out[(s + i) * 51 + k] += y[i * 51 + k];
      w[s + i] += 1;
    }
  }
  for (let i = 0; i < F; i++) for (let k = 0; k < 51; k++) out[i * 51 + k] /= w[i];
  return out;
}

const len3 = (y: Float32Array, i: number, a: number, b: number, g = 1) =>
  Math.hypot(y[(i * 17 + a) * 3] - y[(i * 17 + b) * 3], y[(i * 17 + a) * 3 + 1] - y[(i * 17 + b) * 3 + 1], g * (y[(i * 17 + a) * 3 + 2] - y[(i * 17 + b) * 3 + 2]));

// 모델 출력을 MediaPipe world 좌표(m, 골반 중심, y 아래쪽) 자리에 넣은 Extraction을 돌려줍니다.
// 크기: MediaPipe world의 엉덩이–발목 길이 중앙값에 맞춥니다.
export function applyLift(ex: Extraction, y: Float32Array): Extraction {
  const ratios: number[] = [];
  ex.frames.forEach((f, i) => {
    if (!f.world) return;
    for (const [h, a, mh, ma] of [[1, 3, 24, 28], [4, 6, 23, 27]]) {
      const lw = Math.hypot(f.world[mh * 3] - f.world[ma * 3], f.world[mh * 3 + 1] - f.world[ma * 3 + 1], f.world[mh * 3 + 2] - f.world[ma * 3 + 2]);
      const ll = len3(y, i, h, a);
      if (ll > 1e-4) ratios.push(lw / ll);
    }
  });
  ratios.sort((a, b) => a - b);
  const scale = ratios.length ? ratios[ratios.length >> 1] : 0.9 / Math.max(1e-4, len3(y, 0, 1, 3));
  const frames = ex.frames.map((f, i) => {
    if (!f.image) return f;
    const w = f.world ? Float32Array.from(f.world) : new Float32Array(33 * 3);
    const r = (i * 17) * 3;
    for (const [h, m] of BACK) {
      for (let c = 0; c < 3; c++) w[m * 3 + c] = (y[(i * 17 + h) * 3 + c] - y[r + c]) * scale;
    }
    return { ...f, world: w };
  });
  return { ...ex, frames };
}

// 브라우저: onnxruntime-web(WASM)으로 모델을 실행합니다. 모델은 한 번만 받습니다.
let sessionPromise: Promise<RunModel> | null = null;

export function loadLiftModel(onProgress?: (loaded: number, total: number) => void): Promise<RunModel> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const ort = await import("onnxruntime-web/wasm");
      ort.env.wasm.wasmPaths = "/ort/";
      // 교차 출처 격리가 없으면 스레드를 쓸 수 없습니다. 그때는 1개로 돌립니다.
      ort.env.wasm.numThreads = typeof crossOriginIsolated !== "undefined" && crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      const res = await fetch(LIFT_MODEL_URL);
      if (!res.ok || !res.body) throw new Error("3D 모델을 받지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.");
      const total = Number(res.headers.get("content-length")) || LIFT_MODEL_MB * 1e6;
      const reader = res.body.getReader();
      const parts: Uint8Array[] = [];
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        loaded += value.length;
        onProgress?.(loaded, total);
      }
      const buf = new Uint8Array(loaded);
      let o = 0;
      for (const p of parts) { buf.set(p, o); o += p.length; }
      const session = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      return async (input: Float32Array, frames: number) => {
        const x = new ort.Tensor("float32", Float32Array.from(input), [1, frames, 17, 3]);
        const out = await session.run({ x });
        return out.y.data as Float32Array;
      };
    })();
    sessionPromise.catch(() => {
      sessionPromise = null;
    });
  }
  return sessionPromise;
}

// 사용자에게 보여 줄 오류 문장으로 바꿉니다.
export function liftErrorText(e: unknown): string {
  const m = (e as Error)?.message ?? "";
  if (/받지 못했|사람을 찾은/.test(m)) return m;
  if (/fetch|network|Failed/i.test(m)) return "3D 모델을 받지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.";
  if (/memory|allocation/i.test(m)) return "기기 메모리가 부족해 3D 보정을 하지 못했어요. 다른 앱을 닫고 다시 시도해 주세요.";
  return "이 브라우저에서 3D 보정을 실행하지 못했어요. 최신 Chrome이나 Safari에서 다시 시도해 주세요.";
}

export async function liftExtraction(ex: Extraction, run: RunModel): Promise<Extraction> {
  const input = buildInput(ex);
  if (!input) throw new Error("사람을 찾은 프레임이 너무 적어 3D 보정을 할 수 없어요.");
  const y = await runChunks(input, ex.frames.length, run);
  return applyLift(ex, y);
}
