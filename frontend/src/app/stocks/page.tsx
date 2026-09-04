"use client";

import { useState } from "react";
import { AreaState } from "@/components/shell/AreaState";
import { CompanyCard } from "@/components/stock/CompanyCard";
import {
  IndustryTabs,
  MarketTabs,
  SortTabs,
  type Market,
  type Sort,
} from "@/components/stock/ScreenerTabs";
import { Skeleton } from "@/components/ui/Skeleton";
import { Surface } from "@/components/ui/Surface";
import { formatSignedPct } from "@/lib/format";
import { INDUSTRY_LABEL, type Industry } from "@/lib/industry";
import { useScreener } from "@/lib/stocks";

/**
 * S6 스크리너 (T046 · 002 FR-001~007 · `screens.md S6`).
 *
 * ```
 * 주식 거래소                                    시장 [ 미국 │ 국내 ]
 * 업종  [반도체] [자동차] [석유] [금융] [통신] [재생에너지]
 * 정렬  [많이 오른 순] [평소보다 많이 거래된 순] [이익 대비 싼 순] [잘 크고 있는 순]
 *
 * 반도체 · 4종목 · 업종 평균 +1.8%
 *
 * ┌ 카드 ┐ ┌ 카드 ┐ ┌ 카드 ┐
 * ```
 *
 * ### 001 골격의 임시 표를 걷었다
 *
 * `-9`가 *"`/stocks`에 목 종목 48개가 뜬다"*를 증명하려고 4열 표를 박아 뒀고, 002가
 * Phase 2에서 데이터 계층만 갈아끼운 채 표는 남겨 뒀다(그 완료 조건을 깨지 않기 위해).
 * **T046이 그 표를 교체한다** — 표는 통화 기호도 없이 달러와 원을 한 열에 섞어 놓고 있었다.
 *
 * ### 필터는 항상 지정한다
 *
 * 계약은 `industry`·`market`을 생략 가능으로 두지만 그건 *"골격 목 목록이 한 호출로 48종목을
 * 받는 용도"*다(계약 설명). **002 화면은 항상 지정한다** — 업종 탭이 6개고 요약 줄이
 * `업종 · N종목 · 업종 평균`이라 전체를 보여줄 자리가 없다.
 *
 * 기본값: 업종 `반도체`(첫 탭) · 시장 **`국내`**(FR-002) · 정렬 **`많이 오른 순`**(FR-003).
 *
 * ### S1에서 업종을 들고 들어온다 (미구현)
 *
 * `screens.md S6`이 *"S1의 업종별 토픽 행을 클릭하면 **그 업종이 선택된 상태로** 들어온다"*로
 * 정했다. 그러려면 업종이 URL에 있어야 하는데 `useSearchParams`는 Suspense 경계를 요구하고
 * 그 아래가 클라이언트 렌더로 내려간다(AGENTS.md §8). **005가 S1을 만들 때 함께 정하는 것이
 * 맞아** 지금은 `useState`로 뒀다 — 요청을 기록했다(`contracts/README.md §2-6`).
 */
export default function StocksPage() {
  const [industry, setIndustry] = useState<Industry>("semiconductor");
  const [market, setMarket] = useState<Market>("KR");
  const [sort, setSort] = useState<Sort>("change");

  const { data, isPending, error, refetch } = useScreener({ industry, market, sort });

  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-2xl font-bold">주식 거래소</h1>
        <div className="flex items-center gap-2">
          <span className="text-xs text-ink-faint">시장</span>
          <MarketTabs value={market} onChange={setMarket} />
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-8 shrink-0 text-xs text-ink-faint">업종</span>
          <IndustryTabs value={industry} onChange={setIndustry} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-8 shrink-0 text-xs text-ink-faint">정렬</span>
          <SortTabs value={sort} onChange={setSort} />
        </div>
      </div>

      <AreaState
        isPending={isPending}
        error={error}
        hasData={data !== undefined}
        onRetry={() => refetch()}
        skeleton={<ScreenerSkeleton />}
      >
        {data && (
          <>
            <Summary
              industry={industry}
              count={data.count}
              avgChangePct={data.industryAvgChangePct}
            />
            {/* `screens.md S6` — grid-cols-1 md:2 lg:3. 모바일 1열(§8) */}
            <ul className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {data.items.map((card) => (
                <CompanyCard key={card.company.id} card={card} />
              ))}
            </ul>
          </>
        )}
      </AreaState>
    </section>
  );
}

/**
 * 요약 줄 `반도체 · 4종목 · 업종 평균 +1.8%` (FR-001).
 *
 * **종목이 0건이면 평균을 말하지 않는다.** 계약이 `industryAvgChangePct`를 non-null로 두어
 * 서버가 `0`을 내리는데, 그것을 `업종 평균 +0.0%`로 그리면 *"평균이 0이다"*라는 거짓이 된다
 * (FR-023 — 0이나 `-`로 표시하지 않는다). `count`가 0인지로 판단한다.
 * 계약 nullable 정정을 요청했다(`contracts/README.md §2-6`).
 */
function Summary({
  industry,
  count,
  avgChangePct,
}: {
  industry: Industry;
  count: number;
  avgChangePct: number;
}) {
  return (
    <p className="mt-6 text-sm text-ink-dim">
      {INDUSTRY_LABEL[industry]}
      <span className="num"> · {count}종목</span>
      {count > 0 && <span className="num"> · 업종 평균 {formatSignedPct(avgChangePct, 1)}</span>}
    </p>
  );
}

/**
 * 카드 그리드와 **같은 모양·같은 열 수**다 — 도착할 때 배치가 튀지 않는다(FR-028 · §7).
 * 예전 스켈레톤은 표 모양(8줄짜리 막대)이라 카드로 바뀌는 순간 화면이 통째로 재배치됐다.
 *
 * `role="status"`에 `sr-only` 텍스트가 있어야 실제로 읽힌다 — 라이브 리전은 **바뀐 노드의
 * 내용**을 읽고 `aria-label`은 리전의 이름일 뿐이다. 자식이 전부 `aria-hidden`이면
 * 읽을 텍스트가 없다(AGENTS.md §6).
 *
 * 카드 6장을 잡아 둔다 — 업종당 종목이 4개(seed)라 대개 그보다 적게 오지만, 적게 오는 것은
 * 줄어드는 쪽이라 튀지 않는다. 많이 잡아 두고 줄어드는 편이 반대보다 낫다.
 */
function ScreenerSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">불러오는 중</span>
      <Skeleton className="mt-6 h-5 w-56" />
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Surface key={i} pad="md">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-3 h-4 w-16" />
            <Skeleton className="mt-1 h-7 w-32" />
            <Skeleton className="mt-2 h-4 w-16" />
            <Skeleton className="mt-2 h-3 w-40" />
          </Surface>
        ))}
      </div>
    </div>
  );
}
