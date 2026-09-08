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
export function InsightCardHeader({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: ReactNode;
  /**
   * 헤더 <b>우측 끝</b>에 붙는 것 — 지금은 랭킹 카드의 `전체 랭킹 보기` 링크 하나다.
   *
   * <p><b>목적지가 하나뿐인 카드는 링크를 헤더로 올린다.</b> 목록 아래에 두면 카드 길이가
   * 내용에 따라 달라져 링크의 y가 카드마다 다르고, 우측 열에서는 그 아래에 다른 카드가 붙어
   * 있어 <b>다음 카드의 제목과 붙어 보인다.</b> 헤더는 항상 같은 자리다.
   *
   * <p>목록 아래 링크가 남아 있는 곳(`HoldingsMiniCard`의 `N종목 더 보기`)은 <b>내용에 딸린
   * 말</b>이라 다르다 — 그 문구는 목록에 몇 개가 잘렸는지를 말하므로 목록 끝에 있어야 한다.
   */
  action?: ReactNode;
}) {
  return (
    <header className="flex items-baseline gap-2">
      {/* text-sm이다. 카드 제목이 지구본 위 요약 줄(text-sm)보다 커지면 위계가 뒤집힌다. */}
      <h2 className="text-sm font-bold text-ink">{title}</h2>
      {/*
        ⚠️ **`ink-faint`가 아니라 `ink-dim`이다**(`screens.md §2-6` ★ · 2026-09-04).
        이 카드는 배경 지구본 위에 얹히는데, `glass` 표면이 구체의 어두운 쪽에 겹치면
        `ink-faint`는 **4.25:1**로 AA에 미달한다(`ink-dim`은 5.93:1). 1024px 미만에서는 카드가
        세로로 쌓여 반드시 원판 위로 올라오므로 폭으로 피할 수 있는 문제가 아니다.
        같은 이유로 S1의 3급 텍스트 일곱 곳이 함께 올라갔다.
      */}
      {hint !== undefined && <span className="num text-xs text-ink-dim">{hint}</span>}
      {/* `ml-auto`가 우측 끝으로 민다 — 힌트가 없어도 자리가 흔들리지 않는다. */}
      {action !== undefined && <div className="ml-auto">{action}</div>}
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
