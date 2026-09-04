/**
 * 로딩 스켈레톤 조각. 색은 `line-faint` **30%** 하나로 통일한다(AGENTS.md §3) —
 * 영역마다 다른 회색을 쓰면 로딩 중 화면이 얼룩진다.
 *
 * <p><b>`"use client"`가 없는 것이 중요하다.</b> `StockDetailShell`은 상호작용이 없는 서버
 * 컴포넌트인데, 이걸 `AreaState.tsx`(클라이언트 모듈)에서 가져오면 스켈레톤 20여 개가
 * 전부 클라이언트 참조가 되고 `AreaState` → `RetryCard` → `lucide-react`까지 그 라우트의
 * 클라이언트 번들로 끌려온다. 그냥 `<div>`인 것에 그 값을 치를 이유가 없다.
 *
 * <p><b>`components/stock/`에서 여기로 올렸다</b>(2026-09-04). 002 전용이 아니었다 — 이미
 * 004 랭킹·포트폴리오, 005 토픽 레포트, 006이 `@/components/stock/Skeleton`을 가져다 쓰고
 * 있었고, 그러면서도 <b>여섯 곳은 이걸 안 쓰고 클래스를 직접 적었다</b>. 그중 하나는
 * `bg-line-faint/20`이라 같은 화면의 다른 스켈레톤보다 옅었다.
 *
 * <p>`aria-hidden`인 이유: 스크린리더가 읽을 내용이 없다. **로딩 사실은 이걸 감싼 영역이
 * `sr-only` 텍스트로 알린다** — 살아 있는 영역(`role="status"`)에 `aria-hidden` 자식만
 * 넣으면 읽을 텍스트가 없어 아무것도 안 읽힌다(AGENTS.md §6).
 */
const RADIUS = {
  /** 글자 줄·막대 — 기본 */
  md: "rounded-lg",
  /** 카드 자리 */
  lg: "rounded-2xl",
  /** 아바타·알약 */
  full: "rounded-full",
} as const;

export function Skeleton({
  className = "",
  radius = "md",
}: {
  className?: string;
  /** 자리를 대신할 것의 모양. 도착할 때 형태가 바뀌면 그만큼 화면이 튄다. */
  radius?: keyof typeof RADIUS;
}) {
  return (
    <div aria-hidden className={`animate-pulse ${RADIUS[radius]} bg-line-faint/30 ${className}`} />
  );
}
