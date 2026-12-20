// 시험 전용 import 해석 보강: 확장자 없는 상대 import(lib/session.ts의 "./sync")를 .ts 파일로 찾음
// Next 빌드(번들러 해석)와 같은 결과를 Node strip-types 실행에서 내기 위함. 운영 코드에는 영향 없음
import { registerHooks } from "node:module";

registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (e?.code === "ERR_MODULE_NOT_FOUND" && /^\.{1,2}\//.test(spec) && !/\.[cm]?[jt]sx?$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
