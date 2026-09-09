import type { Metadata } from "next";

/**
 * 뉴스 화면의 제목만 정하는 껍데기 (010 FR-001).
 *
 * <p><b>이 파일이 있는 이유는 하나다.</b> `page.tsx`가 `"use client"`라서 자기 파일에서
 * `metadata`를 내보낼 수 없다 — Next.js는 서버 컴포넌트의 `metadata`만 읽는다. 배치를 바꾸거나
 * 컨텍스트를 더하려고 만든 레이아웃이 아니므로 `children`을 그대로 통과시킨다.
 *
 * <p>2026-09-08까지 이 화면은 `/`였고 제목은 전역 `layout.tsx`의 `펭귄밀크` 하나였다. 랜딩이
 * 그 자리를 갖게 되면서 두 화면의 제목을 가릴 필요가 생겼다.
 */
export const metadata: Metadata = {
  title: "뉴스 지구본 · 펭귄밀크",
  description: "오늘의 뉴스에서 뽑아낸 토픽을 나라별로 봅니다.",
};

export default function NewsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
