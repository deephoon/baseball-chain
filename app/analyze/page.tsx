import type { Metadata } from "next";
import SessionHistory from "@/components/SessionHistory";
import VideoDiagnosis from "@/components/VideoDiagnosis";
import { Badge, Container, Eyebrow } from "@/components/ui";

export const metadata: Metadata = { title: "영상 진단 · Baseball Chain" };

export default function AnalyzePage() {
  return (
    <main>
      <Container className="flex flex-col gap-8 py-10 md:py-14">
        <div>
          <div className="flex items-center gap-2">
            <Eyebrow>영상 진단</Eyebrow>
            <Badge tone="amber">시험판</Badge>
          </div>
          <h1 className="mt-3 text-title font-semibold text-ink md:text-[2.25rem]">폰 영상으로 사슬 순서 진단</h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-2">
            스윙이나 투구 영상 1개로 골반 → 몸통 → 팔 → 손의 회전 순서와 타이밍을 추정합니다. 배트와 공 없이 빈 스윙만 찍어도 됩니다. 사람 관절만
            보고 프로 시행 1,088개의 분포와 비교합니다. 영상은 이 기기 안에서만 분석합니다. 힘의 크기는 영상으로 잴 수 없어서 표시하지 않습니다.
          </p>
        </div>
        <VideoDiagnosis />
        <SessionHistory />
      </Container>
    </main>
  );
}
