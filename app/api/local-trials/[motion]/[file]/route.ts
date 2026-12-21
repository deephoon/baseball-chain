import { readFile } from "node:fs/promises";
import { join } from "node:path";

// 개발 서버에서만 전처리한 공개 동작 파일을 읽는다. 원본 영상·개인 기록 경로는 받지 않는다.
export async function GET(_request: Request, context: { params: Promise<{ motion: string; file: string }> }) {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  const { motion, file } = await context.params;
  const match = /^(pitch|swing)-\d+_\d+\.(bin|json)$/.exec(file);
  if (!match || motion !== match[1]) return new Response(null, { status: 404 });
  const folder = motion === "pitch" ? "pitching" : "hitting";
  try {
    const data = await readFile(join(process.cwd(), "data", "out", folder, "trials", file));
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": match[2] === "json" ? "application/json" : "application/octet-stream",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
