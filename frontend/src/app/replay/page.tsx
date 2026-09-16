"use client";

import { ReplayDisclaimer } from "@/components/replay/ReplayDisclaimer";
import { ScenarioList } from "@/components/replay/ScenarioList";
import { RequireAuth } from "@/components/shell/RequireAuth";
import { BackLink } from "@/components/ui/BackLink";
import { newsHref } from "@/lib/routes";

/**
 * 시나리오 선택 (009 FR-018·FR-019 · S42). 계정 메뉴의 `과거 모의투자`가 여기로 온다(S8).
 *
 * <p>로그인·닉네임 확정이 필요하다 — 모든 replay 경로가 그렇다. 판정은 `RequireAuth`가 한다.
 * 화면은 조립만 하고 조회는 `ScenarioList`가 한다(AGENTS.md §10).
 */
export default function ReplayPage() {
  return (
    <RequireAuth>
      <section className="mx-auto flex max-w-4xl flex-col gap-5">
        <BackLink href={newsHref()} history>
          뒤로
        </BackLink>
        <h1 className="text-2xl font-bold text-ink">과거 모의투자</h1>
        <p className="text-sm text-ink-dim">
          사건 구간을 하나 골라 주 단위로 진행합니다. 매 주 그 시점의 뉴스·주가·재무만 보이고, 체결은 그
          주차 종가로 됩니다. 플레이 지갑은 실시간 지갑과 무관합니다.
        </p>
        <ScenarioList />
        <ReplayDisclaimer />
      </section>
    </RequireAuth>
  );
}
