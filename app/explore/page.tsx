import type { Metadata } from "next";
import { Suspense } from "react";
import Explore from "@/components/Explore";
import { Badge, ButtonLink, Card, Container, Eyebrow } from "@/components/ui";
import { getCatalog } from "@/lib/catalog";
import { SAMPLE_TRIALS } from "@/lib/trial";

export const metadata: Metadata = { title: "기록 찾기 · Baseball Chain" };

async function Catalog() {
  const c = await getCatalog();
  if (!c.ok) {
    return (
      <Card className="flex flex-col items-start gap-4 border-amber-500/30 bg-amber-500/[0.04] p-5 md:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="amber">연결 안내</Badge>
          <p className="text-base font-semibold text-ink">기록 목록을 불러오지 못했습니다.</p>
        </div>
        <p className="text-sm leading-relaxed text-ink-2">
          {c.reason} 아래 내장 샘플 기록은 바로 열어 볼 수 있습니다.
        </p>
        <div className="flex flex-wrap gap-2.5 pt-1">
          {SAMPLE_TRIALS.map((s, i) => (
            <ButtonLink
              key={s.id}
              href={`/trial/${s.id}`}
              variant={i === 0 ? "primary" : "secondary"}
              size="sm"
            >
              {s.label} →
            </ButtonLink>
          ))}
        </div>
      </Card>
    );
  }
  return <Explore rows={c.rows} />;
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="목록을 불러오는 중">
      <div className="flex gap-2">
        {[0, 1].map((i) => (
          <div key={i} className="h-10 w-32 animate-pulse rounded-full bg-raised sm:h-9" />
        ))}
      </div>
      <div className="h-16 animate-pulse rounded-card bg-raised" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="h-36 animate-pulse rounded-card bg-raised" />
        ))}
      </div>
    </div>
  );
}

export default function ExplorePage() {
  return (
    <main>
      <Container className="flex flex-col gap-8 py-10 md:py-14">
        <div>
          <Eyebrow>탐색</Eyebrow>
          <h1 className="mt-3 text-title font-semibold text-ink md:text-[2.25rem]">기록 찾기</h1>
          <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-ink-2">
            투구와 타격 기록을 고릅니다. 카드를 누르면 3D로 힘의 흐름을 봅니다.
          </p>
        </div>
        <Suspense fallback={<Skeleton />}>
          <Catalog />
        </Suspense>
      </Container>
    </main>
  );
}
