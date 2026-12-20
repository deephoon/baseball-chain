import type { Metadata } from "next";
import SessionHistory from "@/components/SessionHistory";
import VideoDiagnosis from "@/components/VideoDiagnosis";
import { Badge, Container, EvidenceBadge, Eyebrow } from "@/components/ui";

export const metadata: Metadata = { title: "영상 진단 · Baseball Chain" };

export default function AnalyzePage() {
  return (
    <main>
      <Container className="flex flex-col gap-8 py-10 md:py-14">
        <div className="max-w-3xl">
          <div className="flex items-center gap-2">
            <Eyebrow>영상 진단</Eyebrow>
            <Badge tone="amber">시험판</Badge>
          </div>
          <h1 className="mt-3 text-title font-semibold text-ink md:text-[2.25rem]">
            휴대폰 영상으로 힘 전달 순서 진단
          </h1>
          <p className="mt-2.5 text-[15px] leading-relaxed text-ink-2">
            스윙이나 투구 영상 1개로 골반 → 몸통 → 팔 → 손의 회전 순서와 타이밍을 추정합니다. 배트와 공 없이 빈 스윙만 찍어도 되며, 사람 관절만 읽어 측정 선수 기록 1,088개(고교·대학·독립·마이너)의 분포와 비교합니다. 영상은 이 기기 안에서만 분석합니다.
          </p>
          <div className="mt-4 flex flex-wrap items-start gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-xs leading-relaxed text-ink-2">
            <Badge tone="amber" className="mt-0.5">시험판 안내</Badge>
            <p className="min-w-0 flex-1">
              3D 렌더링 영상으로 1차 검증했으며, 실제 휴대폰 촬영 영상의 오차는 아직 검증 전입니다. 모든 결과는{" "}
              <EvidenceBadge kind="추정" /> 값이며 힘의 크기는 표시하지 않습니다.
            </p>
          </div>
        </div>
        <VideoDiagnosis />
        {/* 내 리포트(/report)의 "지난 기록 보기·지우기" 링크가 여기로 옴 */}
        <div id="records" className="scroll-mt-20">
          <SessionHistory />
        </div>
      </Container>
    </main>
  );
}
