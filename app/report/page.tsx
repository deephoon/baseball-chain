import type { Metadata } from "next";
import QuickLog from "@/components/QuickLog";
import ZoneReport from "@/components/ZoneReport";
import { ButtonLink, Container, Eyebrow } from "@/components/ui";

export const metadata: Metadata = { title: "내 리포트 · Baseball Chain" };

export default function ReportPage() {
  return (
    <main>
      <Container className="flex flex-col gap-8 py-10 md:py-14">
        <div className="max-w-3xl">
          <Eyebrow>내 리포트</Eyebrow>
          <h1 className="mt-3 text-title font-semibold text-ink md:text-[2.25rem]">내 기록으로 찾는 약점과 강점</h1>
          <p className="mt-2.5 text-[15px] leading-relaxed text-ink-2">
            연습이나 경기에서 공 하나마다 칸과 결과를 누르면, 기록이 쌓일수록 내가 헛스윙을 많이 하는 칸과 잘 맞히는 칸이 드러납니다. 투수는 노린 칸과 들어간 칸으로 제구를 봅니다. 기록은 이 기기에 먼저 저장됩니다.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <ButtonLink href="/analyze" size="sm">영상으로 동작 진단하기</ButtonLink>
            <ButtonLink href="/analyze#records" size="sm" variant="ghost">지난 기록 보기·지우기</ButtonLink>
          </div>
          <p className="mt-2 text-xs text-ink-3">남긴 손 기록은 영상 진단 화면 아래 &lsquo;내 기록&rsquo;에서 보고 지울 수 있습니다.</p>
        </div>
        <QuickLog />
        <ZoneReport />
      </Container>
    </main>
  );
}
