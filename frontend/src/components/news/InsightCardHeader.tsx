import type { ReactNode } from "react";
import { Surface } from "@/components/ui/Surface";

/**
 * 카드 3장의 **유일한** 헤더 (T073 · `screens.md §5 S1 ③` · `§6`).
 *
 * ⚠️ **카드마다 다른 제목 스타일·아이콘을 두지 않는다.** 그게 이 컴포넌트가 존재하는 이유다 —
 * 카드가 저마다 자기를 꾸미기 시작하면 셋이 서로 경쟁하고, 결국 **지구본과도 경쟁한다.**
 * 1급은 지구본 하나다(FR-027).
 *
 * 힌트는 한 토막이다(`오늘 24건` · `오늘` · `최근 7일`) — 그 카드가 **언제 것**인지만 말한다.
 */
export function InsightCardHeader({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <header className="flex items-baseline gap-2">
      {/* text-sm이다. 카드 제목이 지구본 위 요약 줄(text-sm)보다 커지면 위계가 뒤집힌다. */}
      <h2 className="text-sm font-bold text-ink">{title}</h2>
      {hint !== undefined && <span className="num text-xs text-ink-faint">{hint}</span>}
    </header>
  );
}

/**
 * 카드 껍데기. **카드 안에 카드를 두지 않는다**(FR-027) — 행마다 배경·테두리를 주면
 * 카드가 목록이 아니라 카드 묶음이 되고 그림자가 겹친다.
 */
export function InsightCard({ children }: { children: ReactNode }) {
  return (
    <Surface as="section" className="flex flex-col gap-3">
      {children}
    </Surface>
  );
}
