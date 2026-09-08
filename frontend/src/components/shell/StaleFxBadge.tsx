import { TriangleAlert } from "lucide-react";

/**
 * FR-019 — 환율이 마지막 성공값으로 버티는 중. 매매를 막지는 않는다(막는 것은 FX_UNAVAILABLE).
 *
 * <p><b>환산된 숫자 옆에만 붙인다.</b> 지갑 카드·{@link FxRateLabel}·거래 확인·거래 결과가
 * 그 자리다. 좌측 레일에도 아이콘만 줄인 `compact` 변형이 서 있었는데, 거기서는 어느 숫자에
 * 붙는 경고인지 알 수 없는 채 전 화면에 상시로 남았다. 2026-09-04 오너 결정으로 레일에서
 * 내렸고, 유일한 소비자가 사라지면서 `compact`도 함께 없앴다 — 폭이 좁은 자리에 다시 넣을
 * 일이 생기면 그때 되살리는 편이 낫다.
 */
export function StaleFxBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-neon-pink">
      <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
      환율 정보가 지연되고 있습니다
    </span>
  );
}
