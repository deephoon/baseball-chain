// WebGL 사용 가능 여부 확인. 3D 무대를 만들기 전에 한 번 확인해 미지원 · 사용 안 함 브라우저에서 캔버스 생성 오류 방지
// 확인용 컨텍스트는 바로 버려 브라우저의 동시 컨텍스트 수 제한을 쓰지 않음

type ProbeCanvas = { getContext: (id: string) => unknown };
type LoseExt = { loseContext: () => void } | null;
type ProbeContext = { getExtension: (name: string) => unknown };

export function hasWebGL(make: () => ProbeCanvas = () => document.createElement("canvas")): boolean {
  try {
    const canvas = make();
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as ProbeContext | null;
    if (!gl) return false;
    (gl.getExtension("WEBGL_lose_context") as LoseExt)?.loseContext();
    return true;
  } catch {
    return false;
  }
}
