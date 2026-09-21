"use client";

import { ReplayDisclaimer } from "@/components/replay/ReplayDisclaimer";
import { ScenarioList } from "@/components/replay/ScenarioList";
import { BackLink } from "@/components/ui/BackLink";
import { newsHref } from "@/lib/routes";

/**
 * 시나리오 선택 (009 FR-018·FR-019 · S42). 계정 메뉴의 `과거 모의투자`가 여기로 온다(S8).
 *
 * <h2>이 화면은 로그인 없이 열린다 (2026-09-21 오너 요청)</h2>
 * <b>`RequireAuth`를 뗐다.</b> 그 가드는 비로그인 방문자를 `/news`로 되돌려 보냈는데, 무엇을
 * 고르는 화면인지 한 번도 못 본 사람에게는 <b>로그인할 이유 자체가 보이지 않았다.</b> 진입을 막는
 * 대신 <b>동작만</b> 막는다 — `시작`을 누르면 그때 로그인 다이얼로그가 뜬다(`useRequireLogin`).
 * "로그인 없이 체험"이 001 AU-06이 세워 둔 갈림길이고, 종목 상세·주문 패널·라이벌 버튼이 이미
 * 그 쪽을 쓴다.
 *
 * <p>그래서 시나리오 카드 조회(`GET /api/replay/presets`)가 <b>replay 경로 중 유일하게</b> 공개다.
 * 그 응답이 싣는 것은 사건 이름·기간·주 수·한 줄 요약뿐이고 해설은 애초에 없다(FR-049-A).
 * 진행 중인 회차와 지난 회차는 남의 것을 보여 줄 수 없으므로 로그인한 사람에게만 조회한다 —
 * 그 판정은 `ScenarioList`가 한다.
 *
 * <p>화면은 조립만 하고 조회는 `ScenarioList`가 한다(AGENTS.md §10).
 */
export default function ReplayPage() {
  return (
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
  );
}
