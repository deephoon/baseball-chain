// 연쇄 패턴 분석 CSV 내려받기: /patterns/csv/pitch · /patterns/csv/swing
// 빌드 때 두 파일을 만들어 둠(OBP 기준표는 바뀌지 않는 정적 데이터). 다른 값은 404

import { OBP } from "@/lib/obp-data";
import { csvFileName, obpCsv } from "@/lib/patterns";

export function generateStaticParams() {
  return [{ mode: "pitch" }, { mode: "swing" }];
}

export async function GET(_req: Request, { params }: RouteContext<"/patterns/csv/[mode]">) {
  const { mode } = await params;
  if (mode !== "pitch" && mode !== "swing") return new Response("Not found", { status: 404 });
  return new Response(obpCsv(OBP[mode], mode), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFileName(mode, OBP[mode].length)}"`,
    },
  });
}
