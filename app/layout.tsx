import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_KR } from "next/font/google";
import "./globals.css";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// 한글 글꼴: Geist에 한글이 없어 한글만 Noto Sans KR로 보입니다.
const notoKr = Noto_Sans_KR({ variable: "--font-noto-kr", weight: ["400", "500", "600", "700"], preload: false, display: "swap" });

export const metadata: Metadata = {
  title: "Baseball Chain · 힘의 흐름을 보는 야구 동작 분석",
  description: "모션캡처와 힘판 측정 데이터로 투구와 타격에서 힘이 어디서 만들어지고, 어디로 넘어가고, 어디서 새는지 3D로 보여 줍니다.",
};

export const viewport: Viewport = { themeColor: "#07070a" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${geistSans.variable} ${geistMono.variable} ${notoKr.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <SiteHeader />
        <div className="flex flex-1 flex-col">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
