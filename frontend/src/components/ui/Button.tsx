import type { ReactNode } from "react";

/**
 * 버튼 — 1차(`primary`) · 위험(`danger`) · 보조(`outline`) 세 가지.
 *
 * <p>`ghost`는 두지 않는다. 2026-09-04 정리에서 <b>쓰는 자리가 없어</b> 뺐다 —
 * `AGENTS.md §10` ①이 "지금 화면에 있는 값에만 이름을 붙인다"고 정해 둔 그 경우다.
 *
 * <p>`bg-neon-blue` 1차 버튼이 열여섯 곳에서 각자 조립되고 있었다. 모양이 갈린 자리:
 *
 * <ul>
 *   <li><b>다이얼로그 취소 버튼의 테두리가 두 종류였다</b> — `WithdrawDialog`는
 *       `border-line-faint`, `TradeConfirmDialog`는 `border-glass-border`. `screens.md §2-1`이
 *       `line-faint`를 <b>"비텍스트 전용 — 차트 보조선·평시 거래량 바·구분선"</b>으로,
 *       `glass-border`를 <b>"패널 테두리"</b>로 정의한다. 버튼은 눌리는 표면이므로
 *       <b>`glass-border`</b>가 맞다. `outline`은 그쪽으로 모았다.</li>
 *   <li>반경이 `rounded-xl`과 `rounded-full`로 갈렸다 — `shape`로 둘 다 남긴다.
 *       다이얼로그·주문은 `rounded`, 카드 안 행동 유도와 `더 보기`는 `pill`이다.</li>
 * </ul>
 *
 * <p><b>활성/1차 배경 위에는 흰 글자다</b>(`screens.md §2-9` — `neon-blue` 위 검정은 2.33:1로
 * AA 미달, 흰색이 9.03:1).
 *
 * <p><b>`disabled`는 `opacity-50`이다.</b> 40%였던 자리가 셋 있었는데, 3급 텍스트 대비가
 * 4.93:1이라 40%면 2:1 아래로 떨어진다(§1 ⑥).
 *
 * <p>로그인처럼 <b>구글로 나가는 하드 내비게이션</b>은 `<a>`여야 한다(클라이언트 라우팅이
 * 아니다). 그 자리는 이 컴포넌트를 쓰지 않고 `buttonClass()`만 가져다 쓴다 — 버튼처럼 보이는
 * 링크에 `<button>`을 씌우면 새 탭으로 열기·주소 복사가 사라진다.
 */
const VARIANT = {
  primary: "bg-neon-blue text-white",
  danger: "bg-neon-pink text-white",
  outline: "border border-glass-border text-ink-dim hover:text-ink",
} as const;

const SIZE = {
  /** 칩 크기의 행동 — `더 보기`·`해제` */
  xs: "px-2.5 py-1 text-xs",
  /** 카드 안 행동 유도 */
  sm: "px-4 py-2 text-xs",
  /** 다이얼로그 푸터·폼 제출 */
  md: "px-4 py-2.5 text-sm",
  /** 주문 확정처럼 화면의 1급 조작 */
  lg: "px-4 py-3 text-sm",
} as const;

const SHAPE = {
  rounded: "rounded-xl",
  pill: "rounded-full",
} as const;

export function buttonClass({
  variant = "primary",
  size = "md",
  shape = "rounded",
  fullWidth = false,
}: {
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  shape?: keyof typeof SHAPE;
  fullWidth?: boolean;
} = {}): string {
  const weight = variant === "primary" || variant === "danger" ? "font-semibold" : "";
  return [
    "inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50",
    SHAPE[shape],
    SIZE[size],
    VARIANT[variant],
    weight,
    fullWidth ? "w-full" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function Button({
  variant,
  size,
  shape,
  fullWidth,
  className = "",
  children,
  ...rest
}: {
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  shape?: keyof typeof SHAPE;
  fullWidth?: boolean;
  className?: string;
  children: ReactNode;
  /** React 19에서는 함수 컴포넌트도 `ref`를 그냥 prop으로 받는다 — `forwardRef`가 필요 없다. */
  ref?: React.Ref<HTMLButtonElement>;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`${buttonClass({ variant, size, shape, fullWidth })} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
