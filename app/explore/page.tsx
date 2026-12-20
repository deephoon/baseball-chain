import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import Explore from "@/components/Explore";
import { Container, LoadingState, Skeleton } from "@/components/ui";
import { getCatalog } from "@/lib/catalog";
import { toExploreRows } from "@/lib/explore";
import { OBP } from "@/lib/obp-data";
import { SAMPLE_TRIALS } from "@/lib/trial";

export const metadata: Metadata = { title: "동작 탐색 · Baseball Chain" };

// 목록 = OBP 기준표(chain-ref + bat-ref) + Supabase 카탈로그 선수 번호
// 카탈로그를 못 읽으면 기준표만으로 목록을 보이고, 3D는 앱에 든 샘플(또는 Storage 연결 시 전부)만 열림
async function ExploreData() {
  // 화면 상태가 주소(useSearchParams)에 있으므로 요청 때 그 주소로 서버 렌더(빌드 때는 아래 대기 화면만)
  await connection();
  const c = await getCatalog();
  const rows = toExploreRows(OBP, c.ok ? c.rows : null);
  const storage = !!process.env.NEXT_PUBLIC_SUPABASE_URL;
  return (
    <Explore
      rows={rows}
      athletesKnown={c.ok}
      openable={c.ok || storage ? null : SAMPLE_TRIALS.map((s) => s.id)}
      fallback={c.ok ? null : { reason: c.reason, samples: SAMPLE_TRIALS.map((s) => ({ id: s.id, label: s.label })) }}
    />
  );
}

// 대기 화면: 머리 글은 그대로, 나머지는 같은 자리 스켈레톤(내용이 들어와도 화면이 덜 흔들리게)
function ExploreSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div>
        <p className="text-eyebrow text-ink-3">01 · 실측 모션캡처 데이터베이스</p>
        <h1 className="mt-3 text-h1 text-ink">동작 탐색</h1>
        <p className="mt-1 text-ink-2">리그와 투구 손으로 좁혀 보고, 궁금한 투구를 골라 동일 구속대나 다른 선수와 비교해 보세요.</p>
      </div>
      <div className="card flex flex-wrap gap-2 px-3.5 py-3">
        {[64, 52, 52, 72, 64, 96, 88].map((w, i) => (
          <Skeleton key={i} className="h-7 rounded-full" style={{ width: w }} />
        ))}
      </div>
      <div className="grid grid-cols-4 gap-4 max-desktop:grid-cols-2 max-tablet:grid-cols-1">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card card-p flex h-[136px] flex-col gap-3">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-3 w-40" />
          </div>
        ))}
      </div>
      <div className="card p-4">
        <LoadingState />
      </div>
    </div>
  );
}

export default function ExplorePage() {
  return (
    <main>
      <Container className="flex flex-col gap-5 pt-7 pb-20">
        <Suspense fallback={<ExploreSkeleton />}>
          <ExploreData />
        </Suspense>
      </Container>
    </main>
  );
}
