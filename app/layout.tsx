import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
// 본문 글꼴 Pretendard: 동적 서브셋(유니코드 범위별 woff2 92개). 화면에 나온 글자가 든 조각만 내려받음
// 단일 가변 글꼴(약 2 MB) 대신 씀. Next가 CSS의 woff2를 _next/static/media로 복사해 같은 출처에서 제공(외부 CDN 없음)
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import LinkReturn from "@/components/LinkReturn";
import { Toaster } from "@/components/overlays";

export const metadata: Metadata = {
  title: "Baseball Chain · 힘의 흐름을 보는 야구 동작 분석",
  description: "모션캡처와 힘판 측정 데이터로 투구와 타격에서 힘이 어디서 만들어져 어디로 넘어가는지 3D로 보여 줘요.",
};

export const viewport: Viewport = { themeColor: "#07070b", colorScheme: "dark" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${GeistMono.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <SiteHeader />
        <div className="flex flex-1 flex-col">{children}</div>
        <SiteFooter />
        <Toaster />
        {/* 메일 링크가 / 로 돌아오면 /analyze로 넘김(계정 연결 처리 화면) */}
        <LinkReturn />
      </body>
    </html>
  );
}
