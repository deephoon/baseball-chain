import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 빌드 때 node_modules에서 복사하는 MediaPipe WASM 로더
    "public/mediapipe/**",
    "public/ort/**",
    // 파이썬 가상환경(gitignore). 설치된 패키지의 JS 제외
    "pipeline/.venv/**",
  ]),
]);

export default eslintConfig;
