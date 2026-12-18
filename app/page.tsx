export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6">
      <p className="text-sm font-medium tracking-wide text-zinc-500">Baseball Chain</p>
      <h1 className="text-4xl font-semibold leading-tight">
        힘을 어디서 만들고, 어디로 넘기고, 어디서 잃는지 봅니다.
      </h1>
      <p className="text-zinc-600">
        측정 데이터와 영상으로 투구·타격의 힘의 흐름을 3D로 보여 주는 퍼포먼스 분석 도구입니다.
      </p>
      <footer className="pt-12 text-xs text-zinc-500">
        데이터: OpenBiomechanics Project (Driveline Baseball), CC BY-NC-SA 4.0. 비상업 포트폴리오 데모입니다.
      </footer>
    </main>
  );
}
