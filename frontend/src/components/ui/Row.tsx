import Link from "next/link";
import type { ReactNode } from "react";

/**
 * 목록의 한 줄 — 구분선이 있는 `<li>`.
 *
 * <p>004 `HoldingsList`·`MyOrdersList`와 003 `WalletCard`가 <b>글자 하나까지 같은</b>
 * `flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line-faint/30 py-3`를 각자
 * 적고 있었다. `HoldingsList`의 주석이 *"행 구성과 손익 색 규칙은 `WalletCard`의 `PositionRow`에
 * 맞췄다. 같은 사람의 같은 보유가 두 화면에서 다른 모양이면 어느 쪽이 맞는지 사용자가
 * 판단해야 한다"*고 적어 두었는데, <b>맞춰 둔 것을 유지하는 장치는 없었다.</b>
 *
 * <p>구분선에 `line-faint`를 쓰는 것은 §2-1이 그 토큰을 <b>"비텍스트 전용 — 차트 보조선·
 * 구분선"</b>으로 정의했기 때문이다.
 */
export function DataRow({
  divider = "bottom",
  className = "",
  children,
}: {
  /** `top`은 합계·현금처럼 목록 <b>뒤에</b> 붙는 줄이다. */
  divider?: "bottom" | "top";
  className?: string;
  children: ReactNode;
}) {
  const line =
    divider === "top" ? "border-t border-line-faint/30" : "border-b border-line-faint/30 last:border-0";
  return (
    <li className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3 ${line} ${className}`}>
      {children}
    </li>
  );
}

const ALIGN = {
  center: "flex items-center gap-2",
  baseline: "flex items-baseline gap-2",
  /**
   * 행 안에 <b>여러 줄짜리 칸</b>이 있을 때 (뉴스 헤드라인 — 배지 + 두 줄 제목).
   * `center`면 배지가 제목 두 줄의 한가운데로 내려가고, `baseline`이면 배지의 글자 기준선이
   * 제목 <b>첫 줄</b>에 맞춰지느라 배지 상자가 위로 삐져나온다.
   */
  start: "flex items-start gap-2",
} as const;

/**
 * 카드 안에서 어딘가로 가는 한 줄 — 호버에 바닥만 켜진다.
 *
 * <p>`rounded-lg px-1 py-1 transition-colors hover:bg-void-2`가 네 곳에 있었다
 * (`HoldingsMiniCard`·`IndustryStatCard`·`OverlapCard`·`WalletSummaryCard`).
 *
 * <p><b>테두리나 배경을 상시로 주지 않는다</b>(005 FR-027 — 카드 안에 카드를 두지 않는다).
 * 행마다 표면을 주면 카드가 목록이 아니라 카드 묶음이 되고 그림자가 겹친다.
 */
export function LinkRow({
  href,
  align = "center",
  className = "",
  children,
  ...rest
}: {
  href: string;
  align?: keyof typeof ALIGN;
  className?: string;
  children: ReactNode;
} & Omit<React.ComponentProps<typeof Link>, "href" | "className" | "children">) {
  return (
    <Link
      href={href}
      className={`${ALIGN[align]} rounded-lg px-1 py-1 transition-colors hover:bg-void-2 ${className}`}
      {...rest}
    >
      {children}
    </Link>
  );
}
