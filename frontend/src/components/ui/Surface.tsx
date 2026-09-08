import type { ElementType, ReactNode } from "react";

/**
 * 떠 있는 표면 — `glass` 하나를 쓰는 **모든 카드·패널의 껍데기**.
 *
 * <p><b>24곳이 각자 조립하고 있었다.</b> `glass rounded-3xl p-5`가 `HoldingsList`·`MyOrdersList`·
 * `Scorecard` 세 곳에 <b>글자 하나까지 똑같이</b> 들어 있었고, 나머지는 반경 3종·패딩 5종이
 * 근거 없이 섞여 있었다. `screens.md`는 §2-8에서 표면의 <b>깊이</b>만 정하고 반경·패딩 사다리는
 * 정하지 않으므로, <b>지금 쓰이는 값을 그대로 이름 붙여</b> 고정한다 — 새 값이 필요하면 여기
 * 표를 늘리고, 늘리기 전에 기존 단계로 되는지 본다.
 *
 * <p><b>`glass` 위에 `shadow-*`를 얹지 않는다</b>(§2-8 — 깊이는 한 번만 만든다). 그래서 이
 * 컴포넌트는 그림자를 받는 prop이 없다.
 */
const RADIUS = {
  /** 작은 표면 — 툴팁·배너 */
  sm: "rounded-xl",
  /** 목록 안 카드·보조 패널 */
  md: "rounded-2xl",
  /** 페이지 레벨 섹션 */
  lg: "rounded-3xl",
} as const;

const PAD = {
  none: "",
  sm: "p-4",
  md: "p-5",
  lg: "p-6",
  xl: "p-8",
} as const;

export function Surface({
  as: Tag = "div",
  radius = "md",
  pad = "sm",
  className = "",
  children,
  ...rest
}: {
  /** `section`·`article`·`aside` — 의미는 부르는 쪽이 안다. */
  as?: ElementType;
  radius?: keyof typeof RADIUS;
  pad?: keyof typeof PAD;
  className?: string;
  children?: ReactNode;
} & Record<string, unknown>) {
  return (
    <Tag className={`glass ${RADIUS[radius]} ${PAD[pad]} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

/**
 * 제목이 붙은 표면 — `제목 + 내용` 한 벌.
 *
 * <p>`HoldingsList`·`MyOrdersList`·`Scorecard`가 <b>`glass rounded-3xl p-5` + `h2 mb-3 text-sm
 * font-semibold text-ink-dim`</b>까지 똑같았다. 제목 스타일이 갈리면 같은 화면의 세 섹션이
 * 서로 다른 고도로 읽힌다.
 *
 * <p>S1 지구본 옆 카드는 이 컴포넌트를 쓰지 않는다 — 거기 제목은 `InsightCardHeader`가
 * 소유하고 힌트(`오늘`·`최근 7일`)까지 규칙이 있다(`screens.md §6`).
 */
export function SectionCard({
  title,
  radius = "lg",
  pad = "md",
  className = "",
  children,
  ...rest
}: {
  title: string;
  radius?: keyof typeof RADIUS;
  pad?: keyof typeof PAD;
  className?: string;
  children?: ReactNode;
} & Record<string, unknown>) {
  return (
    <Surface as="section" radius={radius} pad={pad} className={className} {...rest}>
      <h2 className="mb-3 text-sm font-semibold text-ink-dim">{title}</h2>
      {children}
    </Surface>
  );
}
