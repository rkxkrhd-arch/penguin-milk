import { TriangleAlert } from "lucide-react";

/**
 * FR-019 — 환율이 마지막 성공값으로 버티는 중. 매매를 막지는 않는다(막는 것은 FX_UNAVAILABLE).
 * 헤더 자산 옆과 FxRateLabel 옆, 두 곳에서 같은 것을 쓴다 (T055).
 */
export function StaleFxBadge({ compact = false }: { compact?: boolean }) {
  const label = "환율 정보가 지연되고 있습니다";
  if (compact) {
    // 헤더는 폭이 없다. 모바일은 아이콘만, 데스크톱은 짧은 글자까지 —
    // 아이콘 하나만 두면 마우스가 없는 사용자에게는 아무 의미도 전달되지 않는다.
    return (
      <span
        className="inline-flex items-center gap-1 text-neon-pink"
        title={label}
        role="img"
        aria-label={`경고: ${label}`}
      >
        <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
        <span aria-hidden className="hidden text-[11px] leading-none sm:inline">
          환율 지연
        </span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 text-xs text-neon-pink">
      <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
      {label}
    </span>
  );
}
