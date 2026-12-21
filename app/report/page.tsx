import type { Metadata } from "next";
import DeviceImport from "@/components/DeviceImport";
import FieldHeader from "@/components/FieldHeader";
import QuickLog from "@/components/QuickLog";
import ZoneReport from "@/components/ZoneReport";
import { Badge, ButtonLink, Container } from "@/components/ui";

export const metadata: Metadata = { title: "빠른 기록 · 약점 지도 · Baseball Chain" };

// 현장 화면 2: 9분할 존 빠른 기록(왼쪽) · 내 약점 · 강점 지도 또는 제구 지도(오른쪽). 1120px 이하 위아래
export default function ReportPage() {
  return (
    <main>
      <Container className="flex flex-col gap-5 pb-20 pt-7">
        <FieldHeader
          current="report"
          title="빠른 기록 · 약점 지도"
          lead="경기나 연습 중 공 하나마다 9분할 존 칸과 결과를 눌러 남겨요. 기록이 쌓일수록 내 기록에서 헛스윙이 많은 칸과 적은 칸이 드러나고, 투수는 노린 칸과 들어간 칸으로 제구를 봐요."
          aside={
            <>
              <Badge>기록은 이 기기에 먼저 저장</Badge>
              <ButtonLink href="/analyze#records" size="sm" variant="ghost">
                지난 기록 보기 · 지우기 →
              </ButtonLink>
            </>
          }
        />
        <div className="grid items-start gap-4 desktop:grid-cols-2">
          {/* 투수 제구 지도가 비었을 때 "빠른 기록으로 가기" 버튼 도착점(components/ZoneReport.tsx goQuickLog) */}
          <div id="quicklog" className="scroll-mt-28">
            <QuickLog />
          </div>
          <ZoneReport />
        </div>
        {/* 장비 기록 가져오기(시험 중). ?import=1일 때만 보임 */}
        <DeviceImport />
      </Container>
    </main>
  );
}
