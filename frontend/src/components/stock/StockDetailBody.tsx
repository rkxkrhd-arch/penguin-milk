"use client";

import { useState } from "react";
import { DEFAULT_RANGE, type ChartRange } from "@/api/stocks";
import { useCompanyTopics } from "@/lib/stocks";
import { ChartSection } from "./ChartSection";
import { OverlapCaption } from "./OverlapCaption";
import { PriceHeader } from "./PriceHeader";
import { RelatedNewsList } from "./RelatedNewsList";
import { Skeleton } from "./Skeleton";

/**
 * S5 본문 열 — **기간 상태의 소유자** (T037 · 002 FR-015 · `screens.md S5`).
 *
 * ### 왜 이 경계가 생겼나
 *
 * US1에서는 `ChartSection`이 `range`를 들고 있었다. US2가 *"기간 탭 변경 시 차트·핀·뉴스가
 * **함께** 갱신"*(FR-015)을 요구하는데 **관련 뉴스는 차트 섹션 밖(아래 행)에 있다.**
 * 그래서 둘 위에 클라이언트 경계가 하나 필요해졌고, 그게 여기다.
 *
 * `ChartSection`의 US1 시절 주석이 예고한 그대로다 — *"US2에서 이 상태는 위로 올라간다."*
 *
 * ### 왜 Zustand가 아닌가
 *
 * AGENTS.md §0이 클라이언트 전역 상태로 Zustand를 지정하지만 **패키지가 설치돼 있지 않다**
 * (`package.json`에 없다). 화면 하나 안에서만 쓰는 탭 상태 하나 때문에 의존성을 새로 넣는 것은
 * 헌법 V(단순성)에 어긋난다. `useState` 하나로 충분하고, 여러 화면이 공유하게 되면 그때 옮긴다.
 * **AGENTS.md §0 표와 실제가 어긋나 있다는 것은 보고했다**(002 문서).
 *
 * ### 바깥 껍데기는 서버 컴포넌트로 남는다
 *
 * `StockDetailShell`(뒤로가기 링크·좌우 배치·003 주문 패널 자리)은 조회를 하지 않으므로
 * 서버에 남겨 뒀다. 여기만 클라이언트다 — 경계를 더 위로 올리면 배치까지 클라이언트 렌더로
 * 내려간다(AGENTS.md §8).
 */
export function StockDetailBody({ companyId }: { companyId: number }) {
  const [range, setRange] = useState<ChartRange>(DEFAULT_RANGE);

  /*
   * 캡션은 핀·뉴스와 **같은 쿼리 키**를 쓴다 — 요청은 한 번만 나가고 셋이 같은 집합을 본다.
   * 실패해도 `data`가 `undefined`라 캡션이 안 그려질 뿐이고, 오류 카드는 관련 뉴스 영역이
   * 하나만 띄운다(FR-028). 캡션 자리에까지 오류 카드를 두면 한 번 실패에 카드가 둘 뜬다.
   */
  const { data: topics, isPending: topicsPending } = useCompanyTopics(companyId, range);

  return (
    <>
      {/* ── 1급 · 헤더 (T023) ── */}
      <PriceHeader companyId={companyId} />

      {/* ── 1급 · 차트 40% + 토픽 핀 (T024·T025·T026·T034) ── */}
      <ChartSection companyId={companyId} range={range} onRangeChange={setRange} />

      {/* ── 1급 · 겹침 캡션 (T036) — ★ 데모 무기라 차트 바로 아래 accent 한 줄 ── */}
      <OverlapCaption caption={topics?.caption} isPending={topicsPending} />

      {/* ── 관련 뉴스(1급·FILL) + 참고 지표(3급·380 고정)를 같은 행에 ──
          배치 근거는 screens.md S5 '배치 결정(2026-08-27)'. 위계는 크기와 폭으로 만든다. */}
      <div className="mt-6 flex flex-col gap-4 xl:flex-row">
        <section aria-label="이 종목 관련 뉴스" className="glass min-w-0 grow rounded-2xl p-5">
          <h2 className="text-xs text-ink-faint">이 종목 관련 뉴스</h2>
          <RelatedNewsList companyId={companyId} range={range} />
        </section>

        {/* 3급 — 단일 컨테이너다. 지표 사이에 테두리·개별 배경을 두지 않는다(헌법 II) */}
        <section
          aria-label="참고 지표"
          className="rounded-xl bg-void-2 px-4 py-3 xl:w-[380px] xl:shrink-0"
        >
          {/* T054 `MetricStrip`이 채운다 — US4 */}
          <Skeleton className="h-3 w-16" />
          <div className="mt-3 grid grid-cols-3 gap-3">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i}>
                <Skeleton className="h-4 w-full" />
                <Skeleton className="mt-1.5 h-3 w-3/4" />
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
