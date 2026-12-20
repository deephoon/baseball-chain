import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import Patterns from "@/components/Patterns";
import { Container, LoadingState, Skeleton } from "@/components/ui";
import { OBP } from "@/lib/obp-data";
import { patternsSummary } from "@/lib/patterns";

export const metadata: Metadata = { title: "연쇄 패턴 분석 · Baseball Chain" };

// 퍼널 · 리그별 통과율 · 열지도(동작 2 × 지표 3~4)를 서버에서 한 번 계산. 브라우저에는 집계 결과만 보냄(기록 1,088건은 보내지 않음)
const SUMMARY = patternsSummary(OBP);

async function PatternsData() {
  // 동작 · 지표가 주소(useSearchParams)에 있으므로 요청 때 그 주소로 서버 렌더
  await connection();
  return <Patterns data={SUMMARY} />;
}

function PatternsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div>
        <p className="text-eyebrow text-ink-3">03 · 전체 기록 연쇄 이탈 분석</p>
        <h1 className="mt-3 text-h1 text-ink">연쇄 패턴 분석</h1>
        <p className="mt-1 text-ink-2">힘 전달 순서가 어느 단계에서, 어떤 리그와 구속대에서 끊기는지 한눈에 파악하고 바로 해당 동작으로 이동해요.</p>
      </div>
      <div className="grid grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] gap-4 max-desktop:grid-cols-1">
        <div className="card card-p flex flex-col gap-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
        <div className="card card-p">
          <LoadingState />
        </div>
      </div>
      <div className="card card-p">
        <Skeleton className="h-[280px] w-full" />
      </div>
    </div>
  );
}

export default function PatternsPage() {
  return (
    <main>
      <Container className="flex flex-col gap-5 pt-7 pb-20">
        <Suspense fallback={<PatternsSkeleton />}>
          <PatternsData />
        </Suspense>
      </Container>
    </main>
  );
}
