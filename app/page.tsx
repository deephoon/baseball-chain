// 첫 화면: 투구 하나(3D 무대) → 갈 곳 세 가지. 자세한 설명은 /guide

import Link from "next/link";
import HomeStage from "@/components/HomeStage";
import { Container } from "@/components/ui";
import { DEFAULT_TRIAL } from "@/lib/nav";
import { OBP } from "@/lib/obp-data";

const n = (v: number) => v.toLocaleString("ko-KR");

export default function Home() {
  const pitch = OBP.pitch.length;
  const swing = OBP.swing.length;
  const sample = OBP.pitch.find((r) => r.id === DEFAULT_TRIAL) ?? OBP.pitch[0];
  const broken = OBP.pitch.filter((r) => !r.inOrder).length;
  const ways = [
    { href: "/explore", title: "비슷한 선수 찾기", body: `투구 ${n(pitch)}구와 타격 ${n(swing)}스윙을 리그, 손, 속도로 좁혀 봐요.` },
    { href: "/patterns", title: "순서가 어긋난 곳 보기", body: `투구 ${n(pitch)}구 가운데 ${n(broken)}구는 몸통이 골반보다 먼저 최고 속도에 이르렀어요.` },
    { href: "/report", title: "내 공 기록하기", body: "코스와 결과를 남기면 9분할 존에서 강한 칸과 약한 칸이 보여요." },
  ];
  return (
    <main>
      <HomeStage id={sample.id} kmh={sample.kmh} total={n(pitch + swing)} />
      <Container className="pt-28 pb-24 max-tablet:pt-16">
        <nav aria-label="둘러보기" className="ml-auto flex max-w-[860px] flex-col">
          {ways.map((w) => (
            <Link key={w.href} href={w.href} className="home-way">
              <span className="text-[clamp(24px,2.6vw,36px)] leading-[1.3] tracking-[-0.03em] text-ink">{w.title}</span>
              <span className="text-[15px] leading-[1.7] text-ink-3">{w.body}</span>
            </Link>
          ))}
        </nav>
        <p className="mt-20 text-[14px] text-ink-3">
          숫자와 용어가 낯설다면{" "}
          <Link href="/guide" className="link underline underline-offset-4">
            사용 안내
          </Link>
          를 먼저 보세요.
        </p>
      </Container>
    </main>
  );
}
