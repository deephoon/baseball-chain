import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import Explore from "@/components/Explore";
import { Container, Eyebrow } from "@/components/ui";
import { getCatalog } from "@/lib/catalog";
import { SAMPLE_TRIALS } from "@/lib/trial";

export const metadata: Metadata = { title: "시행 탐색 · Baseball Chain" };

async function Catalog() {
  const c = await getCatalog();
  if (!c.ok) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-card border border-amber-900/60 bg-amber-950/20 p-6">
        <p className="font-medium text-amber-200">시행 목록을 불러오지 못했습니다.</p>
        <p className="text-sm text-ink-2">{c.reason} 아래 샘플은 바로 볼 수 있습니다.</p>
        <div className="flex flex-wrap gap-2">
          {SAMPLE_TRIALS.map((s) => (
            <Link key={s.id} href={`/trial/${s.id}`} className="rounded-md border border-line-strong px-3 py-1.5 text-sm hover:border-ink-3">
              {s.label} →
            </Link>
          ))}
        </div>
      </div>
    );
  }
  return <Explore rows={c.rows} />;
}

function Skeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="목록을 불러오는 중">
      <div className="flex gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-8 w-20 animate-pulse rounded-full bg-raised" />
        ))}
      </div>
      <div className="h-16 animate-pulse rounded-xl bg-raised" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="h-36 animate-pulse rounded-xl bg-raised" />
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
          <h1 className="mt-3 text-title font-semibold text-ink md:text-[2.25rem]">시행 탐색</h1>
          <p className="mt-2 max-w-xl text-[15px] text-ink-2">
            투구와 타격 시행을 고릅니다. 카드를 누르면 3D로 힘의 흐름을 봅니다.
          </p>
        </div>
        <Suspense fallback={<Skeleton />}>
          <Catalog />
        </Suspense>
      </Container>
    </main>
  );
}
