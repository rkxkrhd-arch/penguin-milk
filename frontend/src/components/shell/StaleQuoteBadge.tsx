import { TriangleAlert } from "lucide-react";

/**
 * 실시간 시세 갱신이 멈췄다는 표시.
 *
 * <p><b>매매를 막지 않는다.</b> 보이는 숫자는 마지막으로 받은 값이고 그것이 틀린 값은
 * 아니다 — 다만 지금 이 순간의 값이 아니라는 것을 사용자가 알아야 한다.
 * {@link StaleFxBadge}가 환율에 대해 하는 일과 같은 자리이고, 생김새도 거기에 맞췄다.
 *
 * <p><b>현재가 옆에만 붙인다.</b> 어느 숫자에 대한 경고인지 알 수 없는 자리에 상시로 세우면
 * 무시된다 — 좌측 레일에 있던 환율 경고를 2026-09-04에 내린 것이 그 사례다.
 */
export function StaleQuoteBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-neon-pink">
      <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
      시세 정보가 지연되고 있습니다
    </span>
  );
}
