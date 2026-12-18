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
