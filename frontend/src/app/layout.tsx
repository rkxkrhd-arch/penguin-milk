import type { Metadata } from "next";
// 자체 호스팅 + dynamic subset — 필요한 unicode-range 청크만 내려받는다.
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import { Header } from "@/components/shell/Header";
import { Footer } from "@/components/shell/Footer";
import { LoginDialog } from "@/components/shell/LoginDialog";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "펭귄밀크",
  description: "뉴스가 어느 업종·종목으로 이어지는지 모의 투자로 확인합니다.",
};

/**
 * 전역 셸 (T062). z-index는 `screens.md §3` 표가 진실이다 —
 * 배경 0 · 콘텐츠 20 · 헤더/푸터 30 · 다이얼로그 40 · 컷인 45 · 전체화면 50.
 *
 * 헤더는 fixed가 아니라 sticky다. §3의 '플로팅'은 같은 그림이 나오는데,
 * fixed는 본문 위를 덮어서 화면마다 상단 패딩을 맞춰야 하고 한 곳이라도 틀리면 제목이 가려진다.
 */
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body className="flex min-h-screen flex-col bg-void text-ink">
        <Providers>
        {/* 배경 지구본 슬롯 — 005의 GlobeBackdrop이 들어온다. 클릭 대상이 아니다(§3). */}
        <div id="globe-backdrop" aria-hidden className="pointer-events-none fixed inset-0 z-0" />

        {/* pointer-events-none이 핵심이다 — sticky 헤더의 상자는 화면 가로 전체를 덮는데,
            알약 양옆은 투명하면서도 z-30이라 그 아래 본문의 링크·텍스트 선택을 전부 막는다.
            실제로 누를 수 있는 것은 알약(nav)뿐이고, 거기서 pointer-events를 되살린다. */}
        <header className="pointer-events-none sticky top-4 z-30 px-3 sm:px-4">
          <Header />
        </header>

        <main className="relative z-20 mx-auto w-full max-w-[1440px] grow px-4 py-6">{children}</main>

        <footer className="relative z-30">
          <Footer />
        </footer>

        {/* 다이얼로그 포털 — LoginDialog·거래 다이얼로그가 여기로 포털한다. */}
        <div id="dialog-root" className="relative z-40" />

        {/* 전역에 하나. `auth:required`를 듣는 유일한 구독자다(T066, FR-007) —
            003 주문 패널·004 랭킹·포트폴리오가 쏘는 이벤트가 여기로 모인다. */}
        <LoginDialog />
        </Providers>
      </body>
    </html>
  );
}
