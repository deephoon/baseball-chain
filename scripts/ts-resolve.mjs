// 시험 전용 import 해석 보강: 확장자 없는 상대 import(lib/session.ts의 "./sync")를 .ts 파일로 찾음
// Next 빌드(번들러 해석)와 같은 결과를 Node strip-types 실행에서 내기 위함. 운영 코드에는 영향 없음
// 화면 부품 렌더 시험(react-dom/server)용: "@/" 별칭 · .tsx 찾기, .tsx는 설치된 typescript로 JSX만 변환, 확장자 없는 패키지 하위 경로는 .js
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";

const ROOT = new URL("../", import.meta.url);

function tryNext(next, ctx, specs) {
  let err;
  for (const s of specs) {
    try {
      return next(s, ctx);
    } catch (e) {
      if (e?.code !== "ERR_MODULE_NOT_FOUND") throw e;
      err = e;
    }
  }
  throw err;
}

registerHooks({
  resolve(spec, ctx, next) {
    // next/link(CJS)는 Node 22 훅 아래 CJS 캐시 오류로 못 읽음. 렌더 시험 부품은 링크를 그리지 않아 빈 부품으로 대신함
    if (spec === "next/link") return { url: "data:text/javascript,export default function Link(){return null}", shortCircuit: true };
    if (spec.startsWith("@/")) spec = new URL(spec.slice(2), ROOT).href;
    const hasExt = /\.[cm]?[jt]sx?$/.test(spec);
    if (hasExt) return next(spec, ctx);
    const local = /^(\.{1,2}\/|file:)/.test(spec);
    if (local) return tryNext(next, ctx, [spec, `${spec}.ts`, `${spec}.tsx`]);
    return tryNext(next, ctx, [spec, `${spec}.js`]);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const src = readFileSync(new URL(url), "utf8");
    const out = ts.transpileModule(src, {
      fileName: url,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
    });
    return { format: "module", source: out.outputText, shortCircuit: true };
  },
});
