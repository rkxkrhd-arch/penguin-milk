import type { Metadata } from "next";

/**
 * 과거 모의투자 화면들의 제목만 정하는 껍데기 (009 FR-018).
 *
 * <p>`page.tsx`가 `"use client"`라서 자기 파일에서 `metadata`를 내보낼 수 없다 — `app/news/layout.tsx`와
 * 같은 이유의 같은 모양이다. 배치도 컨텍스트도 더하지 않고 `children`을 그대로 통과시킨다.
 *
 * <p>표기는 용어집(§8 · 2026-09-16)대로 `과거 모의투자`다.
 */
export const metadata: Metadata = {
  title: "과거 모의투자 · 펭귄밀크",
  description: "지난 사건 구간을 주 단위로 다시 살며 판단을 연습합니다.",
};

export default function ReplayLayout({ children }: { children: React.ReactNode }) {
  return children;
}
