import Link from "next/link";
import { Suspense } from "react";
import TrialViewer from "@/components/TrialViewer";

async function Viewer({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TrialViewer id={decodeURIComponent(id)} />;
}

export default function TrialPage({ params }: PageProps<"/trial/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <Link href="/" className="text-sm text-zinc-400 hover:text-zinc-200">
          ← Baseball Chain
        </Link>
        <p className="text-xs text-zinc-500">Space 재생 · ← → 1프레임 · Shift 10프레임</p>
      </header>
      <Suspense fallback={<div className="h-[60vh] text-zinc-500">불러오는 중입니다…</div>}>
        <Viewer params={params} />
      </Suspense>
    </main>
  );
}
