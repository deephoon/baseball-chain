import Link from "next/link";
import { Suspense } from "react";
import TrialViewer, { ViewerSkeleton, type TrialMeta } from "@/components/TrialViewer";
import { Container } from "@/components/ui";
import { comparisonOptions } from "@/lib/poseComparison";
import { getCatalog } from "@/lib/catalog";
import { SAMPLE_TRIALS, motionOf } from "@/lib/trial";

async function Viewer({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id);
  const c = await getCatalog();
  const row = c.ok ? c.rows.find((r) => r.id === id) : undefined;
  const sample = SAMPLE_TRIALS.find((s) => s.id === id);
  const meta: TrialMeta = row ? { mph: row.mph, level: row.level } : sample ? { mph: sample.mph, level: sample.level } : null;
  const options = c.ok && row ? comparisonOptions(c.rows, row) : [];
  return <TrialViewer key={id} id={id} meta={meta} options={options} />;
}

async function Crumb({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id);
  const m = motionOf(id);
  return (
    <nav aria-label="위치" className="flex items-center gap-1.5 text-[13px] text-ink-3">
      <Link href="/explore" className="inline-flex min-h-10 items-center transition-colors duration-150 hover:text-ink sm:min-h-0">기록 찾기</Link>
      <span aria-hidden="true">/</span>
      <Link href={`/explore?m=${m}`} className="inline-flex min-h-10 items-center transition-colors duration-150 hover:text-ink sm:min-h-0">{m === "pitch" ? "투구" : "타격"}</Link>
      <span aria-hidden="true">/</span>
      <span className="font-mono text-ink-2">#{id.replace(/^(pitch|swing)-/, "")}</span>
    </nav>
  );
}

export default function TrialPage({ params }: PageProps<"/trial/[id]">) {
  return (
    <main>
      <Container className="flex flex-col gap-5 py-6 md:py-8">
        <Suspense fallback={<div className="h-5" />}>
          <Crumb params={params} />
        </Suspense>
        <Suspense fallback={<ViewerSkeleton />}>
          <Viewer params={params} />
        </Suspense>
      </Container>
    </main>
  );
}
