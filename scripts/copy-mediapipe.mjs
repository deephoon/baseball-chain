// MediaPipe WASM 파일을 node_modules에서 public/mediapipe/wasm으로 복사합니다.
// 빌드 전에 실행합니다. 파일이 커서(약 15 MB) 저장소에는 넣지 않습니다.
import { cpSync, existsSync, mkdirSync } from "node:fs";

const src = "node_modules/@mediapipe/tasks-vision/wasm";
const dst = "public/mediapipe/wasm";
if (!existsSync(src)) {
  console.error(`[copy-mediapipe] ${src}가 없습니다. pnpm install을 먼저 실행하세요.`);
  process.exit(1);
}
mkdirSync(dst, { recursive: true });
for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) cpSync(`${src}/${f}`, `${dst}/${f}`);
console.log("[copy-mediapipe] WASM 복사 완료");

// 3D 보정(실험)에 쓰는 onnxruntime-web WASM(약 15 MB)과 그 로더도 같은 방식으로 public/ort에 복사합니다.
const ortDir = "node_modules/onnxruntime-web/dist";
if (existsSync(ortDir)) {
  mkdirSync("public/ort", { recursive: true });
  for (const f of ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"]) cpSync(`${ortDir}/${f}`, `public/ort/${f}`);
  console.log("[copy-mediapipe] onnxruntime WASM 복사 완료");
}
