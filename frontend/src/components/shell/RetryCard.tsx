"use client";

import { RotateCw } from "lucide-react";

/**
 * FR-029 — 조회가 실패해도 화면 전체를 버리지 않는다. 실패한 카드 자리에만 이것이 들어가고
 * 나머지는 그대로 산다. 002~006은 공유 조회 실패 시 각자 문구를 만들지 말고 이 컴포넌트만 쓴다.
 *
 * 문구는 고정이다(`arch/api.md §4`). 서버가 준 `message`를 그대로 쓰고 싶어도,
 * 화면마다 다른 말이 나오면 사용자는 다른 고장으로 읽는다.
 */
export const RETRY_MESSAGE = "일시적으로 불러올 수 없습니다 · 다시 시도";

export function RetryCard({
  onRetry,
  className = "",
}: {
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={`glass flex flex-col items-center gap-3 rounded-2xl px-6 py-8 text-center ${className}`}
    >
      <p className="text-sm text-ink-dim">{RETRY_MESSAGE}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-full border border-glass-border px-4 py-1.5 text-xs text-ink transition-colors hover:bg-void-2"
        >
          <RotateCw aria-hidden className="size-3.5" />
          다시 시도
        </button>
      )}
    </div>
  );
}
