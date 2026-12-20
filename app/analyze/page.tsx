import type { Metadata } from "next";
import FieldHeader from "@/components/FieldHeader";
import SessionHistory from "@/components/SessionHistory";
import VideoDiagnosis from "@/components/VideoDiagnosis";
import { Badge, Container } from "@/components/ui";
import { OBP } from "@/lib/obp-data";

export const metadata: Metadata = { title: "영상 진단 · Baseball Chain" };

// 현장 화면 1: 스마트폰 측면 영상 진단 → 결과 → 내 기록(#records)
export default function AnalyzePage() {
  const total = (OBP.pitch.length + OBP.swing.length).toLocaleString("ko-KR");
  return (
    <main>
      <Container className="flex flex-col gap-5 pb-20 pt-7">
        <FieldHeader
          current="analyze"
          title="스마트폰 측면 영상 진단"
          lead={`스윙이나 투구 영상 1개로 골반 → 몸통 → 팔 → 손 회전 순서와 앞발 착지 뒤 타이밍을 추정해요. 사람 관절만 읽어 측정 선수 기록 ${total}건(고교 · 대학 · 독립 · 마이너)과 같은 기준으로 비교해요.`}
          aside={
            <>
              <Badge>시험판</Badge>
              <Badge>브라우저 로컬 분석 · 영상 서버 미전송</Badge>
            </>
          }
        />
        <VideoDiagnosis />
        {/* 빠른 기록(/report)의 "지난 기록 보기 · 지우기" 링크 도착점 */}
        <div id="records" className="scroll-mt-28">
          <SessionHistory />
        </div>
      </Container>
    </main>
  );
}
