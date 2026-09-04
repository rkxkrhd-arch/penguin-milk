import { FxUnavailable } from "./FxUnavailable";
import { formatKrw, formatUsd } from "@/lib/format";

/**
 * 통화 병기 — **원화가 주, 달러가 보조다**(`screens.md §2-5` · 002 FR-008·FR-026).
 *
 * <h2>두 벌이었다</h2>
 * `AGENTS.md §5`가 *"달러 병기가 필요한 자리는 003이 만들 `DualCurrency`가 맡는다"*고 예고했는데,
 * 003은 `features/trade/DualCurrency.tsx`를, 002는 `components/stock/DualCurrency.tsx`를
 * <b>각각</b> 만들었다. 같은 이름·다른 props·다른 순서였고, `screens.md §6`은
 * *"`DualCurrency`가 통화 표시의 단일 컴포넌트다. 원화/달러 병기 규칙이 한 곳에 모여야 화면마다
 * 다르게 보이지 않는다"*고 못박은 채였다. 002 쪽 주석도 *"003이 이걸로 옮겨오면
 * `components/shell/`로 승격하는 것이 맞다"*로 이 자리를 예고해 두었다.
 *
 * <h2>순서가 자리마다 다른 것은 의도다</h2>
 * | variant | 순서 | 근거 |
 * | --- | --- | --- |
 * | `detail`·`card` | 달러 → 원화 | `screens.md S5` 와이어프레임이 그렇게 그려져 있다. 달러를 먼저 읽고 원화로 내려온다 |
 * | `stack`·`inline` | 원화 → 달러 | 주문 예상 금액은 결제 통화가 먼저다. 원화가 1급(헌법 II) |
 *
 * <b>어느 쪽이든 원화가 크다.</b> 보조 통화는 주 통화의 약 60% 크기다(§2-5) —
 * 36→20 · 24→14 · 24→14 · 14→12가 모두 그 비율 안이다.
 *
 * <h2>국내 종목에는 달러 줄이 없다</h2>
 * FR-008: *"국내 종목은 이 세 요소가 없다."* 빈 줄도 두지 않는다 — 자리를 비워 두면 국내 종목
 * 화면에 이유 없는 여백이 생긴다. `usd`에 `null`/`undefined`를 넘기는 것이 그 신호다.
 */
const VARIANT = {
  /** S5 헤더 — 화면에서 가장 큰 숫자 */
  detail: { krw: "text-4xl", usd: "text-xl text-ink-dim", usdFirst: true, inline: false },
  /** S6 스크리너 카드 */
  card: { krw: "text-2xl", usd: "text-sm text-ink-dim", usdFirst: true, inline: false },
  /** S7 주문 패널의 예상 금액 */
  stack: {
    krw: "font-display text-2xl",
    usd: "text-sm text-ink-faint",
    usdFirst: false,
    inline: false,
  },
  /** 모바일 주문 바 — 한 줄에 나란히 */
  inline: { krw: "text-sm", usd: "text-xs text-ink-faint", usdFirst: false, inline: true },
} as const;

/**
 * ⚠️ **클래스를 문자열로 조립하지 않는다.** `text-ink-${…}` 같은 형태는 Tailwind가 빌드 때
 * 못 보고 색이 통째로 안 붙는다 — 이 레포가 `COUNTRY_BG`·`COUNTRY_BADGE`에서 같은 이유로
 * 맵을 손으로 적어 둔 것과 같다. 그래서 위 표에 완성된 클래스를 적는다.
 */
export function DualCurrency({
  krw,
  usd,
  variant = "detail",
  className = "",
}: {
  /**
   * 원화 값. **환율 성공값이 한 번도 없으면 `null`**이다(계약 정정 ②, 001 FR-019) —
   * 그때는 `FxUnavailable`이 그 자리를 대신한다.
   */
  krw: number | null;
  /** 달러 값. **국내 종목은 `null`** — 그러면 원화 한 줄만 나온다. */
  usd?: number | null;
  variant?: keyof typeof VARIANT;
  className?: string;
}) {
  const v = VARIANT[variant];

  const usdLine = usd != null ? <span className={`num ${v.usd}`}>{formatUsd(usd)}</span> : null;

  /*
   * 환율 성공값이 한 번도 없는 상태 (T028 · research.md R-05).
   *
   * 문구와 "의미색을 칠하지 않는다"는 규칙은 001 `FxUnavailable`이 갖는다. 여기서 정하는 것은
   * **크기**뿐이다: 주 크기를 그대로 쓰면 열두 글자짜리 문구가 36px로 그려져 헤더가 두 줄로
   * 터지고, 화면에서 가장 큰 것이 숫자가 아니라 오류 문구가 된다.
   *
   * ⚠️ `research.md R-05`는 이 상태에서 *"달러 현재가는 정상 표시"*까지만 정했고 **달러를 주
   * 크기로 올릴지는 정하지 않았다.** 스펙에 없는 승격을 만들지 않고 보조 크기 그대로 둔다
   * (헌법 I). 달러 줄은 따로 그리므로 `FxUnavailable`에 `usdAmount`를 넘기지 않는다 —
   * 넘기면 같은 값이 두 번 나온다.
   */
  const krwLine =
    krw === null ? (
      <FxUnavailable className={v.usd} />
    ) : (
      <span className={`num ${v.krw} font-bold text-ink`}>{formatKrw(krw)}</span>
    );

  if (v.inline) {
    return (
      <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
        {krwLine}
        {usdLine}
      </span>
    );
  }

  return (
    <div className={className}>
      {v.usdFirst ? (
        <>
          {usdLine && <p>{usdLine}</p>}
          <p>{krwLine}</p>
        </>
      ) : (
        <>
          <p>{krwLine}</p>
          {usdLine && <p>{usdLine}</p>}
        </>
      )}
    </div>
  );
}
