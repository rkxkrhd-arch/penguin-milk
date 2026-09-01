import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "펭귄밀크",
  description: "뉴스가 어느 업종·종목으로 이어지는지 모의 투자로 확인합니다.",
};

/**
 * 전역 셸 자리(T035). z-index는 screens.md §3 표를 따른다 —
 * 배경 0 · 콘텐츠 20 · 헤더/푸터 30 · 다이얼로그 40 · 컷인 45 · 전체화면 50.
 *
 * Header는 US1 T046이 1차를 만들고 US3 T059가 완성한다.
 * Footer(면책 문구)·다이얼로그 포털·지구본 배경 슬롯은 US3 T062.
 * 지금은 슬롯만 잡아 둔다 — 문구를 여기에 하드코딩하지 않는다.
 */
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body className="min-h-screen bg-void text-ink">
        {/* 지구본 배경 슬롯 (005 · screens.md §3) — z-0 */}
        <div id="globe-backdrop" aria-hidden className="pointer-events-none fixed inset-0 z-0" />

        {/* 헤더 슬롯 — US1 T046 / US3 T059 */}
        <header className="relative z-30" data-shell="header" />

        <main className="relative z-20 mx-auto w-full max-w-[1440px] px-4 py-6">{children}</main>

        {/* 푸터 슬롯(면책 문구) — US3 T060 */}
        <footer className="relative z-30" data-shell="footer" />

        {/* 다이얼로그 포털 — US3 T062 · z-40 */}
        <div id="dialog-root" className="relative z-40" />
      </body>
    </html>
  );
}
