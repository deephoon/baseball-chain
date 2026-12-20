// 동작 비교 화면. 서버에서 OBP 기준표(chain-ref + bat-ref, 서버 전용)로 비교군 요약 · 지표 통계 · 1:1 후보를 계산해 넘김
// 동작 파일(관절 · 힘판)은 브라우저가 Storage 또는 앱 내장 샘플에서 읽음(components/TrialViewer.tsx)

import { Suspense } from "react";
import TrialViewer, { ViewerSkeleton, type TrialMeta } from "@/components/TrialViewer";
import { Container } from "@/components/ui";
import { getCatalog } from "@/lib/catalog";
import { batSummary, buildCompare, normalizeTrialId, quickPicks } from "@/lib/compare";
import { BAT_ROWS, OBP } from "@/lib/obp-data";
import { SAMPLE_TRIALS, motionOf } from "@/lib/trial";

async function Viewer({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const id = decodeURIComponent((await params).id);
  const mode = motionOf(id);
  // 1:1 맞비교 대상(?vs=<id>&cmp=h2h, 동작 탐색 비교 도크). 같은 동작 기록이 아니면 화면에서 안내 후 무시
  const vsParam = (await searchParams).vs;
  const vs = normalizeTrialId(typeof vsParam === "string" ? vsParam : null, mode);
  const c = await getCatalog();
  const byId = new Map(c.ok ? c.rows.map((r) => [r.id, r]) : []);
  const row = byId.get(id);
  const sample = SAMPLE_TRIALS.find((s) => s.id === id);
  const meta: TrialMeta = row ? { mph: row.mph, level: row.level } : sample ? { mph: sample.mph, level: sample.level } : null;
  // 선수 묶음은 카탈로그(TrialRow.athlete)가 있을 때만. 없으면 비교군 크기를 기록 수로 표기
  const athleteOf = c.ok ? (rid: string) => byId.get(rid)?.athlete : undefined;
  const compare = buildCompare(id, OBP[mode], athleteOf, vs);
  // 빠른 선택은 지금 열 수 있는 기록만(카탈로그에 있거나 앱 내장 샘플)
  const samples = new Set(SAMPLE_TRIALS.map((s) => s.id));
  const picks = quickPicks(OBP, id, (pid) => samples.has(pid) || byId.has(pid));
  const bat = mode === "swing" ? batSummary(BAT_ROWS, id, athleteOf) : null;
  return <TrialViewer key={id} id={id} meta={meta} compare={compare} picks={picks} bat={bat} />;
}

export default function TrialPage({ params, searchParams }: PageProps<"/trial/[id]">) {
  return (
    <main>
      <Container className="flex flex-col gap-5 pb-20 pt-7 max-tablet:pt-5">
        <Suspense fallback={<ViewerSkeleton />}>
          <Viewer params={params} searchParams={searchParams} />
        </Suspense>
      </Container>
    </main>
  );
}
