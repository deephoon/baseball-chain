import Link from "next/link";
import { Container, EvidenceBadge } from "./ui";

export default function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line">
      <Container className="grid grid-cols-1 gap-8 py-10 text-xs leading-relaxed text-ink-3 md:grid-cols-12">
        <div className="md:col-span-5">
          <p className="text-sm font-semibold text-ink">Baseball Chain</p>
          <p className="mt-2 max-w-sm">
            투구와 타격에서 힘이 어디서 만들어지고, 어디로 넘어가고, 어디서 새는지 봅니다. 비상업 포트폴리오 프로젝트입니다.
          </p>
        </div>
        <div className="md:col-span-4">
          <p className="mb-2 font-medium text-ink-2">데이터와 모델</p>
          <p>
            OpenBiomechanics Project (Driveline Baseball), CC BY-NC-SA 4.0. 원본 라이선스상 프로 구단 직원은 별도 허가 없이 쓸 수 없습니다.
          </p>
          <p className="mt-1">3D 사람 모델: MakeHuman (CC0).</p>
        </div>
        <div className="md:col-span-3">
          <p className="mb-2 font-medium text-ink-2">근거 표시</p>
          <ul className="flex flex-col gap-1.5">
            <li><EvidenceBadge kind="실측" /> 장비로 직접 잰 값</li>
            <li><EvidenceBadge kind="계산" /> 실측값으로 계산한 값</li>
            <li><EvidenceBadge kind="추정" /> 표준 비율로 어림잡은 값</li>
          </ul>
          <Link href="/explore" className="mt-3 inline-block text-ink-2 hover:text-ink">기록 찾기 →</Link>
        </div>
      </Container>
    </footer>
  );
}
