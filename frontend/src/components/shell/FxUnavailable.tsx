import { formatUsd } from "@/lib/format";

/**
 * 환율 성공값이 <b>한 번도 없을 때</b> 원화 자리에 들어가는 문구 (T056, FR-019·020).
 *
 * <p><b>문구의 주인은 여기 하나다.</b> 002 `components/stock/DualCurrency.tsx`가 이 상수를
 * 임시로 들고 있었고("T056이 생기면 이 상수를 지우고 그 컴포넌트를 쓴다"), 001
 * `FxRateLabel.tsx`가 같은 문자열을 인라인으로 갖고 있어 <b>두 벌이었다</b>. 둘을 여기로 모은다.
 *
 * <p><b>이 파일에 `"use client"`를 붙이지 않는다.</b> 002가 남긴 경고 그대로다 — 지시자가
 * 붙은 모듈에서 상수 하나만 가져와도 `useFx` → `@tanstack/react-query` → `lucide-react`가
 * 전부 가져오는 쪽의 그래프에 붙는다. `DualCurrency`는 서버 컴포넌트에서도 쓰이므로
 * 이 모듈은 훅도 상태도 갖지 않는다. 환율을 <b>읽는</b> 것은 부르는 쪽의 일이다.
 */
export const FX_UNAVAILABLE_MESSAGE = "환율 정보 없음";

/**
 * 원화 금액이 들어갈 자리에 쓰는 대체 표시.
 *
 * <p><b>의미색을 칠하지 않는다.</b> 모르는 값이지 손실이 아니다(`screens.md §2-2`,
 * AGENTS.md §1). 빨강으로 칠하면 사용자는 자기 자산이 줄어든 것으로 읽는다.
 *
 * <p><b>국내 종목에는 쓰지 않는다.</b> 국내 평가는 환율과 무관하므로 환율 장애가 국내 금액을
 * 가려서는 안 된다(FR-019). 그 판단은 부르는 쪽이 한다 — 이 컴포넌트는 문구만 그린다.
 *
 * @param usdAmount 있으면 달러 값을 함께 보여 준다. 원화를 모를 뿐 달러는 아는 자리다
 * @param className 크기·정렬은 자리마다 다르다. 헤더의 36px 자리에 그대로 쓰면 문구가
 *                  두 줄로 터지므로 부르는 쪽이 보조 크기를 준다
 */
export function FxUnavailable({
  usdAmount,
  className = "text-sm",
}: {
  usdAmount?: number | null;
  className?: string;
}) {
  return (
    <span className={`text-ink-dim ${className}`}>
      {usdAmount != null && <span className="num mr-1.5">{formatUsd(usdAmount)}</span>}
      {FX_UNAVAILABLE_MESSAGE}
    </span>
  );
}
