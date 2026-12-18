import Link from "next/link";
import { SAMPLE_TRIALS } from "@/lib/trial";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6">
      <p className="text-sm font-medium tracking-wide text-zinc-500">Baseball Chain</p>
      <h1 className="text-4xl font-semibold leading-tight">
        힘을 어디서 만들고, 어디로 넘기고, 어디서 잃는지 봅니다.
      </h1>
      <p className="text-zinc-400">
        측정 데이터와 영상으로 투구·타격의 힘의 흐름을 3D로 보여 주는 퍼포먼스 분석 도구입니다.
      </p>
      <div className="flex flex-wrap gap-3 pt-2">
        {SAMPLE_TRIALS.map((s) => (
          <Link
            key={s.id}
            href={`/trial/${s.id}`}
            className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-zinc-400"
          >
            {s.label} 보기 →
          </Link>
        ))}
      </div>
      <footer className="pt-12 text-xs text-zinc-500">
        데이터: OpenBiomechanics Project (Driveline Baseball), CC BY-NC-SA 4.0. 비상업 포트폴리오 데모입니다.
      </footer>
    </main>
  );
}
