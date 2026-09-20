import Link from "next/link";
import type { ReactNode } from "react";
import { lookup } from "@/lib/lookup";

/**
 * 정적 배지 — **누를 수 없는 표시**다. 누르는 것은 `Chip`이다.
 *
 * <p>열두 곳이 각자 `inline-flex items-center rounded-full px-2 py-0.5 …`를 적고 있었다
 * (토픽 배지 3종 · 지연 배지 · 관련 뉴스 행 3종 · 검색 결과 행 3종 · 업종 칩 3종).
 *
 * <h2>임의 px를 걷었다</h2>
 * 아홉 곳이 `text-[11px]`·`text-[10px]`이었다. `AGENTS.md §2`가 임의 px를 금지하고
 * `screens.md §2-7`이 <b>텍스트 최소 크기를 `text-xs`(12px)</b>로 정했다 — 11px는 스케일
 * 우회이면서 동시에 그 하한 아래다. 전부 `text-xs`로 올린다. 배지가 1px 커지는 대신
 * 화면마다 배지 크기가 어긋나지 않고, 못 읽는 크기가 사라진다.
 *
 * <h2>색은 축이 둘이고 섞지 않는다</h2>
 * <b>의미색</b>(호재/악재)과 <b>국가 식별색</b>은 별도 축이다(`screens.md §2-3`).
 * 미국 토픽이 호재면 국가 배지는 orange, 방향 배지는 emerald다. `mixed`(혼조)에는 의미색을
 * 쓰지 않는다 — 오른 것도 내린 것도 아니다.
 *
 * <h2>분류에는 의미색을 주지 않는다</h2>
 * 업종·영향(직접/간접)은 <b>분류일 뿐 좋고 나쁨이 아니다</b>. 그래서 이 표에는 업종색이
 * 없다 — 영향은 지금도 무채색이고, <b>업종은 2026-09-16부터 세 번째 축의 색을 쓴다</b>
 * (`lib/industryColor.ts`). 업종색은 "어느 업종인가"만 말하고 좋고 나쁨은 말하지 않으므로
 * 의미색 금지 규칙과 부딪히지 않는다.
 *
 * <h2>색을 바깥에서 받는 자리는 `tone="none"`이다</h2>
 * 업종색은 업종마다 다르므로 이 표에 담을 수 없다. `tone`에 값을 주면서 `className`으로 색을
 * 덮으면 <b>같은 특이도의 클래스가 둘</b>이 되어 어느 쪽이 이기는지는 Tailwind 출력 순서가
 * 정한다 — 화면에서는 "가끔 무채색으로 보이는 배지"가 된다. `none`은 색 클래스를 아예 내지
 * 않아 그 다툼이 생기지 않는다.
 */
const TONE = {
  /** 분류 — 업종처럼 채워진 무채색 */
  neutral: "bg-void-2 text-ink-dim",
  /** 분류 — 영향처럼 테두리만 */
  outline: "sheen border border-glass-border text-ink-faint",
  /** 분류 — 테두리 + 바닥. S5 헤더의 업종 칩처럼 한 단계 무게가 있는 자리 */
  soft: "sheen border border-glass-border bg-void-2 text-ink-dim",
  /** 이미 `void-2` 위에 얹히는 배지. 한 단계 더 밝은 바닥으로 떼어 놓는다 */
  nested: "bg-void text-ink-faint",
  /** 의미색 — 호재·이익 */
  up: "bg-neon-emerald/10 text-neon-emerald",
  /** 의미색 — 악재·손실 */
  down: "bg-neon-pink/10 text-neon-pink",
  /** 의미색 없음 — 혼조·판단 불가 */
  mixed: "bg-void-2 text-ink-dim",
  /**
   * 색을 내지 않는다 — **부르는 쪽이 `className`으로 채운다.** 업종 배지처럼 색이 값마다
   * 다른 자리 전용이고(`lib/industryColor.ts`의 `industryTintClass`), 모양과 크기는 그대로
   * 이 컴포넌트가 준다. 색을 직접 적고 싶어서 쓰는 문이 아니다 — 위 docblock을 볼 것.
   */
  none: "",
} as const;

const SIZE = {
  /** 목록·카드 안 메타 배지 */
  sm: "px-2 py-0.5 text-xs leading-none",
  /** 헤더의 업종 칩처럼 한 단계 큰 자리 */
  md: "px-3 py-1 text-xs",
} as const;

const SHAPE = {
  pill: "rounded-full",
  rounded: "rounded-lg",
} as const;

export function Badge({
  tone = "neutral",
  size = "sm",
  shape = "pill",
  className = "",
  children,
}: {
  tone?: keyof typeof TONE;
  size?: keyof typeof SIZE;
  shape?: keyof typeof SHAPE;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center ${SHAPE[shape]} ${SIZE[size]} ${TONE[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

/**
 * 목적지가 있는 배지 — 업종 뱃지가 그 업종의 스크리너(S6)로 간다.
 *
 * <p><b>`Chip`/`ChipLink`와 같은 갈래다</b>(`ui/Chip.tsx`) — 모양은 그대로 두고 `<span>`을
 * `<Link>`로만 바꾼다. 위 docblock이 배지를 <i>"누를 수 없는 표시"</i>로 정의한 것은 여전히
 * 맞다: 누를 수 있게 된 것은 <b>토글이 아니라 이동</b>이고, 그래서 `aria-pressed`도 활성
 * 상태도 없다.
 *
 * <p>호버에 글자만 1급으로 올린다. 테두리 색을 바꾸는 방식(`Chip` `idle="outline"`)은
 * <b>테두리가 없는 `neutral` 톤에서 아무 일도 일어나지 않아</b> 토픽 카드의 업종 뱃지가
 * 누를 수 있다는 신호를 잃는다. 포커스 표시는 브라우저 기본 링을 그대로 쓴다 —
 * `LinkRow`·`ChipLink`와 같다(`outline-none`을 걷지 않으면 기본 링이 산다).
 */
export function BadgeLink({
  href,
  tone = "neutral",
  size = "sm",
  shape = "pill",
  className = "",
  children,
}: {
  href: string;
  tone?: keyof typeof TONE;
  size?: keyof typeof SIZE;
  shape?: keyof typeof SHAPE;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`inline-flex items-center transition-colors hover:text-ink ${SHAPE[shape]} ${SIZE[size]} ${TONE[tone]} ${className}`}
    >
      {children}
    </Link>
  );
}

/**
 * 국가 배지 — **국가 식별색 tint는 10%다**(`screens.md §2-8` 라이트 규칙).
 *
 * <p>006 검색 결과가 `/15`를 쓰고 002 관련 뉴스 행이 `/10`을 써서 같은 국가가 화면마다 다른
 * 농도로 나왔다. 표가 정한 값은 10%다.
 *
 * <p>클래스를 문자열로 조립하지 않는다(`bg-country-${code}`) — Tailwind가 빌드 때 못 보고
 * <b>배지가 색 없이 나온다.</b> 계약 `CountryCode` enum 5개를 그대로 적어 둔다.
 */
const COUNTRY_TINT: Record<string, string> = {
  kr: "bg-country-kr/10 text-country-kr",
  us: "bg-country-us/10 text-country-us",
  cn: "bg-country-cn/10 text-country-cn",
  jp: "bg-country-jp/10 text-country-jp",
  de: "bg-country-de/10 text-country-de",
};

export function CountryBadge({
  code,
  name,
  shape = "rounded",
  className = "",
}: {
  code: string;
  /** 서버가 준 이름을 그대로 쓴다 — 이름의 주인은 백엔드 `company/Countries`다. */
  name: string;
  shape?: keyof typeof SHAPE;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center ${SHAPE[shape]} ${SIZE.sm} ${lookup(
        COUNTRY_TINT,
        code,
        TONE.neutral,
      )} ${className}`}
    >
      {name}
    </span>
  );
}
