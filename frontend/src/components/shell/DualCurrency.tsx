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
 * | variant | 배치 | 근거 |
 * | --- | --- | --- |
 * | `detail` | 달러 → 원화, 두 줄 | `screens.md S5` 와이어프레임이 그렇게 그려져 있다. 달러를 먼저 읽고 원화로 내려온다 |
 * | `card`·`inline` | 원화 → 달러, 한 줄 | 카드 높이를 시장끼리 맞춘다(아래) · 모바일 바는 자리가 한 줄뿐이다 |
 * | `stack` | 원화 → 달러, 두 줄 | 주문 예상 금액은 결제 통화가 먼저다. 원화가 1급(헌법 II) |
 *
 * <b>어느 쪽이든 원화가 크다.</b> 보조 통화는 주 통화의 약 60% 크기다(§2-5) —
 * 36→20 · 24→14 · 24→14 · 14→12가 모두 그 비율 안이다.
 *
 * <h2>카드만 한 줄인 이유 — 시장이 섞인 목록의 높이 (2026-09-07 오너 결정)</h2>
 * `card`도 원래는 `detail`과 같은 두 줄이었다. 그런데 S6 스크리너는 국내 종목과 미국 종목을
 * <b>한 그리드에 섞어</b> 놓는 자리다(`ScreenerFilters`에서 시장 탭을 걷은 뒤로). 달러 줄이
 * 미국 카드에만 붙으므로 미국 카드가 한 줄만큼 더 길어지고, 같은 행의 국내 카드는 그 높이에
 * 늘어난 칸 안에서 위쪽에만 그려져 아래가 빈다 — 카드 테두리가 행마다 어긋난다.
 *
 * 그래서 이 자리에서는 <b>병기를 한 줄로 눕혔다</b>. 크기 차이(24 대 14)와 baseline 정렬이
 * 주·보조 관계를 그대로 지고 있으므로 §2-5의 위계는 줄 수와 무관하게 남는다.
 *
 * ⚠️ <b>`screens.md S6`·§2-5의 와이어프레임은 아직 두 줄로 그려져 있다.</b> 조용히 다르게
 * 짠 것이 아니라 오너가 높이를 맞춰 달라고 요청한 결과이고, 그림 쪽 정정은 아직 올리지
 * 않았다(AGENTS.md — 스펙과 코드가 갈리면 그림을 고쳐 맞춘다).
 *
 * <h2>국내 종목에는 달러 줄이 없다</h2>
 * FR-008: *"국내 종목은 이 세 요소가 없다."* 빈 줄도 두지 않는다 — 자리를 비워 두면 국내 종목
 * 화면에 이유 없는 여백이 생긴다. `usd`에 `null`/`undefined`를 넘기는 것이 그 신호다.
 */
const VARIANT = {
  /** S5 헤더 — 화면에서 가장 큰 숫자 */
  detail: { krw: "text-4xl", usd: "text-xl text-ink-dim", usdFirst: true, inline: false },
  /** S6 스크리너 카드 — 한 줄에 나란히(위 §카드만 한 줄인 이유) */
  card: { krw: "text-2xl", usd: "text-sm text-ink-dim", usdFirst: false, inline: true },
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

  /*
   * 한 줄 배치 — `items-baseline`이 크기가 다른 두 숫자의 밑줄을 맞춘다(`items-center`로 두면
   * 24px와 14px이 가운데 정렬돼 작은 쪽이 떠 보인다).
   *
   * ⚠️ **줄바꿈을 허용하지 않는다.** `flex-wrap`을 붙이면 좁은 카드에서 달러가 아래로 내려가
   * 높이를 맞추려고 눕힌 것이 원래대로 돌아간다 — 그것도 카드마다 다른 폭에서 제각각으로.
   * flex의 기본값이 `nowrap`이라 여기서는 아무것도 적지 않는 것이 그 선택이다.
   */
  if (v.inline) {
    return (
      <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
        {v.usdFirst ? (
          <>
            {usdLine}
            {krwLine}
          </>
        ) : (
          <>
            {krwLine}
            {usdLine}
          </>
        )}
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
