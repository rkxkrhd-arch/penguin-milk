import type { ReactNode } from "react";

/**
 * "여기 보여 줄 것이 없다" — **왜 없는지와 무엇을 할 수 있는지**를 함께 말한다.
 *
 * <h2>문구를 이 컴포넌트가 만들지 않는다</h2>
 * `screens.md §7`이 상황마다 문구를 정해 두었다(`이 국가·업종에는 오늘 확인된 뉴스가 없습니다`
 * 등). <b>부르는 쪽이 그 문구를 넘긴다</b> — 여기서 기본값을 만들면 §7에 없는 말이 조용히
 * 화면에 나가고, 그건 헌법 I 위반이다.
 *
 * <p>같은 이유로 `RetryCard`처럼 <b>문구를 소유하지는</b> 않는다. `RetryCard`는 문구가 스펙에
 * 고정이라 props가 없고, 이쪽은 상황마다 문구가 달라 받는다(`AGENTS.md §10`의 판단 기준).
 *
 * <h2>같은 조립이 일곱 곳에 있었다</h2>
 * `AreaState.empty` · `MyOrdersList`(아직 주문이 없어요) · `WalletCard`(보유 종목 없음) ·
 * 포트폴리오 404 · 토픽 레포트 404 · 006 세 가지 0건 화면. 정렬과 여백이 제각각이라
 * 같은 "없음"이 화면마다 다른 무게로 읽혔다.
 *
 * @param align `center`는 영역을 대신하는 자리(카드 안이 통째로 빈 경우),
 *              `start`는 위에 결과 헤더가 남아 있고 그 아래에 붙는 경우(006 필터 0건)
 */
export function EmptyState({
  message,
  hint,
  align = "center",
  actions,
  className = "",
  children,
  ...rest
}: {
  message: ReactNode;
  /** 왜 비었는지 한 줄. 단정할 수 없는 것을 단정하지 않는다. */
  hint?: ReactNode;
  align?: "center" | "start";
  /** 되돌리는 버튼 — 사용자가 좁혀서 비었다면 되돌릴 길이 같은 자리에 있어야 한다. */
  actions?: ReactNode;
  className?: string;
  /** 제안 키워드처럼 안내 아래에 붙는 것. `actions`와 달리 버튼 줄이 아니다. */
  children?: ReactNode;
} & Record<string, unknown>) {
  const centered = align === "center";
  return (
    <div
      className={`flex flex-col gap-2 ${
        centered ? "items-center py-6 text-center" : "items-start"
      } ${className}`}
      {...rest}
    >
      <p className="text-sm text-ink-dim">{message}</p>
      {hint && <p className="text-xs text-ink-dim">{hint}</p>}
      {children}
      {actions && <div className="flex flex-wrap gap-1.5">{actions}</div>}
    </div>
  );
}
