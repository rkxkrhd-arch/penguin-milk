import { FxUnavailable } from "@/components/shell/FxUnavailable";
import { formatKrw, formatUsd } from "@/lib/format";

/**
 * 통화 병기 — **원화가 주, 달러가 보조다** (`screens.md §2-5` · 002 FR-008·FR-026).
 *
 * FR-026이 *"통화 표시는 단일 규칙을 모든 위치에서 쓴다"*를 요구하므로 S5 헤더(T023)와
 * S6 카드(T045)가 이 컴포넌트 하나를 공유한다. 두 곳이 각자 그리면 같은 종목의 달러가
 * 목록과 상세에서 다른 자리·다른 크기로 나온다.
 *
 * ### 왜 달러가 위인가
 *
 * `screens.md S5` 와이어프레임이 그렇게 그려져 있다 — 달러를 먼저 읽고 원화로 내려오는
 * 순서다. 위아래를 바꾸면 시선이 큰 숫자에서 작은 숫자로 되돌아간다.
 *
 * ### 국내 종목
 *
 * 달러 줄이 **없다**(FR-008: *"국내 종목은 이 세 요소가 없다"*). 빈 줄도 두지 않는다 —
 * 자리를 비워 두면 국내 종목 화면에 이유 없는 여백이 생긴다.
 *
 * ⚠️ AGENTS.md §5는 *"달러 병기가 필요한 자리는 003이 만들 `DualCurrency`가 맡는다"*고
 * 적어 두었는데 **003(`-26`)은 이걸 만들지 않고 `OrderPanel` 안에 인라인으로 그렸다.**
 * 002가 두 화면에서 필요해 여기 만들었다. 003이 이걸로 옮겨오면 `components/shell/`로
 * 승격하는 것이 맞다 — 지금은 002 두 화면 전용이라 화면 옆에 둔다(AGENTS.md §10).
 */
export function DualCurrency({
  priceKrw,
  price,
  currency,
  size = "detail",
}: {
  /** 원화 환산가. **환율 성공값이 한 번도 없으면 `null`**이다(계약 정정 ②, 001 FR-019). */
  priceKrw: number | null;
  /** 종목 통화 기준 현재가. 미국은 달러, 국내는 원. */
  price: number;
  /** 계약 `CompanyRef.currency`. `USD`일 때만 달러를 병기한다. */
  currency: string;
  /** `detail` = S5 헤더(T023) · `card` = S6 카드(T045). 보조 통화는 주 통화의 약 60%(§2-5). */
  size?: "detail" | "card";
}) {
  const isUsd = currency === "USD";

  // §2-5 — 보조 통화는 주 통화의 60% 크기. 36px→20px · 24px→14px로 둘 다 그 비율에 든다.
  const krwClass = size === "detail" ? "text-4xl" : "text-2xl";
  const usdClass = size === "detail" ? "text-xl" : "text-sm";

  return (
    <div>
      {isUsd && <p className={`num ${usdClass} text-ink-dim`}>{formatUsd(price)}</p>}

      {priceKrw === null ? (
        /*
         * 환율 성공값이 한 번도 없는 상태 (T028 · research.md R-05).
         *
         * 문구와 "의미색을 칠하지 않는다"는 규칙은 001 `FxUnavailable`이 갖는다(T056이
         * 생기면서 여기 있던 임시 상수를 지웠다). 여기서 정하는 것은 **크기**뿐이다:
         * `text-4xl`을 그대로 쓰면 열두 글자짜리 문구가 36px로 그려져 헤더가 두 줄로 터지고,
         * 화면에서 가장 큰 것이 숫자가 아니라 오류 문구가 된다.
         *
         * ⚠️ `research.md R-05`는 이 상태에서 *"달러 현재가는 정상 표시"*까지만 정했고
         * **달러를 주 크기로 올릴지는 정하지 않았다.** 스펙에 없는 승격을 여기서 만들지 않고
         * 보조 크기 그대로 두었다(헌법 I). 달러 줄은 위에서 이미 그리므로 여기서는
         * `usdAmount`를 넘기지 않는다 — 넘기면 같은 값이 두 번 나온다.
         */
        <p className={usdClass}>
          <FxUnavailable className={usdClass} />
        </p>
      ) : (
        <p className={`num ${krwClass} font-bold text-ink`}>{formatKrw(priceKrw)}</p>
      )}
    </div>
  );
}
