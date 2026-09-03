"use client";

import { FxRateLabel } from "@/components/shell/FxRateLabel";
import { formatHhmm } from "@/lib/format";
import type { RankingTab } from "@/api/ranking";

/**
 * S8 헤더 — 제목 · 탭 · 갱신 시각 · 기준환율 (FR-004, 001 FR-015).
 *
 * <p><b>기준환율은 `FxRateLabel` 하나가 그린다</b>(001 T055가 "004 화면 배치만 남음"으로 만들어 둔 것).
 * 그 컴포넌트는 props가 없고 `useFx()`로 직접 읽으며 `환율 정보 없음`·`⚠ 지연` 배지를 스스로 처리한다.
 * 응답의 `Ranking.fx`로 같은 줄을 다시 그리지 않는다 — 표시 경로가 둘이 되고 프런트 규칙
 * (AGENTS.md §4 "환율은 `useFx()` 단일 통과 지점")과도 어긋난다.
 *
 * <p><b>갱신 시각은 서버가 준 값을 그대로 쓴다.</b> 지금 시각을 쓰면 스트림이 멈춰도 방금
 * 갱신된 것처럼 보인다 — spec Edge Cases는 "마지막 갱신 시각이 그대로 드러난다"를 요구한다.
 */
export function RankingHeader({
  tab,
  onTabChange,
  updatedAt,
  rivalCount,
}: {
  tab: RankingTab;
  onTabChange: (tab: RankingTab) => void;
  /** 서버가 준 마지막 갱신 시각. 아직 아무도 갱신하지 않았으면 null */
  updatedAt: string | null;
  /** 라이벌 탭에만 보여 준다 — `라이벌 3명` */
  rivalCount: number;
}) {
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-2xl font-bold">랭킹</h1>
        <div className="flex flex-wrap items-center gap-2">
          {updatedAt && (
            <span className="num text-xs text-ink-faint">갱신 {formatHhmm(updatedAt)}</span>
          )}
          <FxRateLabel />
        </div>
      </div>

      <div className="flex items-center gap-2">
        {/* `spec/screens.md S8` — rounded-full px-5 py-2. 활성 탭은 흰 글자다(neon-blue 위 검정은 2.33:1) */}
        <div role="tablist" aria-label="랭킹 범위" className="flex items-center gap-1">
          <TabButton current={tab} value="all" label="전체" onSelect={onTabChange} />
          <TabButton current={tab} value="rivals" label="라이벌" onSelect={onTabChange} />
        </div>
        {tab === "rivals" && (
          <span className="num text-xs text-ink-dim">라이벌 {rivalCount}명</span>
        )}
      </div>
    </header>
  );
}

function TabButton({
  current,
  value,
  label,
  onSelect,
}: {
  current: RankingTab;
  value: RankingTab;
  label: string;
  onSelect: (tab: RankingTab) => void;
}) {
  const active = current === value;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={() => onSelect(value)}
      className={
        "rounded-full px-5 py-2 text-xs transition-colors " +
        (active ? "bg-neon-blue text-white" : "text-ink-dim hover:text-ink")
      }
    >
      {label}
    </button>
  );
}
