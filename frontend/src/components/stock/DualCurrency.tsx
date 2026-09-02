import { formatKrw, formatUsd } from "@/lib/format";

/**
 * FR-019 — 환율 성공값이 **한 번도 없을 때** 원화 자리에 들어가는 문구.
 *
 * ⚠️ **임시 소유다.** 이 문구의 주인은 001 `T056`의 `components/shell/FxUnavailable.tsx`이고
 * 그건 **아직 없다**(001 `-18`이 `T055`만 하고 `T056`은 손대지 않았다). 지금은 001
 * `FxRateLabel.tsx`가 같은 문자열을 인라인으로 갖고 있어 **두 벌이다.**
 *
 * 001 파일에서 상수로 뽑는 편집을 했다가 되돌렸다 — 002 작업에서 남의 스펙 파일을 고치지
 * 않기로 했고(오너 결정), `tasks.md` T028도 *"`-18` 전에는 임시 스텁"*을 허용한다.
 * **`T056`이 생기면 이 상수를 지우고 그 컴포넌트를 쓴다.** 001에 요청 기록은 002
 * `contracts/README.md §3`에 있다.
 *
 * 그리고 001 파일에서 import하지 않는 것이 **구조적으로도 맞다** — `FxRateLabel`은
 * `"use client"`라 상수 하나만 가져와도 `useFx` → `@tanstack/react-query` → `lucide-react`가
 * 전부 이 모듈의 그래프에 붙는다. 이 레포가 같은 함정을 두 곳에 주석으로 남겨 뒀다
 * (`AreaState.tsx` 끝 · `Skeleton.tsx` 머리). `DualCurrency`는 T045 카드까지 공유하므로
 * 지시자 없는 상태를 유지해야 한다.
 */
export const FX_UNAVAILABLE_MESSAGE = "환율 정보 없음";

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
         * **의미색을 칠하지 않는다** — 모르는 값이지 손실이 아니다(§2-2 · AGENTS.md §1).
         * 그리고 `text-4xl`을 그대로 쓰지 않는다: 열두 글자짜리 문구를 36px로 그리면
         * 헤더가 두 줄로 터지고, 화면에서 가장 큰 것이 숫자가 아니라 오류 문구가 된다.
         *
         * ⚠️ `research.md R-05`는 이 상태에서 *"달러 현재가는 정상 표시"*까지만 정했고
         * **달러를 주 크기로 올릴지는 정하지 않았다.** 스펙에 없는 승격을 여기서 만들지 않고
         * 보조 크기 그대로 두었다(헌법 I). 실물을 보고 어색하면 스펙 정정을 먼저 요청한다.
         */
        <p className={`${usdClass} text-ink-dim`}>{FX_UNAVAILABLE_MESSAGE}</p>
      ) : (
        <p className={`num ${krwClass} font-bold text-ink`}>{formatKrw(priceKrw)}</p>
      )}
    </div>
  );
}
