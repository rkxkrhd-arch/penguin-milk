"use client";

import { useState } from "react";
import { AreaState } from "@/components/shell/AreaState";
import { CompanyCard } from "@/components/stock/CompanyCard";
import { IndustryTabs, SortSelect, type Sort } from "@/components/stock/ScreenerFilters";
import { Skeleton } from "@/components/ui/Skeleton";
import { Surface } from "@/components/ui/Surface";
import { formatSignedPct } from "@/lib/format";
import { INDUSTRY_LABEL, type Industry } from "@/lib/industry";
import { useScreener } from "@/lib/stocks";

/**
 * S6 스크리너 (T046 · 002 FR-001~007 · `screens.md S6`).
 *
 * ```
 * 주식 거래소
 * 업종 [반도체] [자동차] [석유] [금융] [통신]        정렬 [ 많이 오른 순 ▾ ]
 *
 * 반도체 · 8종목 · 업종 평균 +1.8%
 *
 * ┌ 카드 ┐ ┌ 카드 ┐ ┌ 카드 ┐      ← 국내·미국이 섞여 있다(카드 국기가 구분한다)
 * ```
 *
 * ### 001 골격의 임시 표를 걷었다
 *
 * `-9`가 *"`/stocks`에 목 종목 48개가 뜬다"*를 증명하려고 4열 표를 박아 뒀고, 002가
 * Phase 2에서 데이터 계층만 갈아끼운 채 표는 남겨 뒀다(그 완료 조건을 깨지 않기 위해).
 * **T046이 그 표를 교체한다** — 표는 통화 기호도 없이 달러와 원을 한 열에 섞어 놓고 있었다.
 *
 * ### 시장 탭을 걷었다 (2026-09-07 오너 결정 — FR-002와 어긋난다)
 *
 * *"두 국가를 탭 구분 없이 한 번에"* — 근거와 정정 요청은 `ScreenerFilters` 첫 docblock에
 * 모아 두었다. 여기서는 그 결과만 적는다: **`market`을 아예 보내지 않는다.**
 *
 * ⚠️ 그래서 **업종은 지정하고 시장은 생략한다.** 계약이 둘 다 생략 가능으로 둔 것은
 * *"골격 목 목록이 한 호출로 48종목을 받는 용도"*(계약 설명)였고, 서버는 둘 중 하나만
 * 생략된 경우 `findAll()`을 읽고 Java에서 거른다(`ScreenerService.findCompanies`) —
 * **업종 하나만 지정한 이 호출이 그 경로를 실사용으로 밟는 첫 화면**이다. 유니버스가 48종목
 * 이라 지금은 문제가 아니지만 늘어나면 `findByIndustry` 인덱스 경로가 필요하다(보고했다).
 *
 * 업종은 여전히 항상 지정한다 — 요약 줄이 `업종 · N종목 · 업종 평균`이라 전체를 쓸 자리가 없다.
 *
 * 기본값: 업종 `반도체`(첫 탭) · 정렬 **`많이 오른 순`**(FR-003).
 *
 * ### 컨트롤 라벨은 2급 본문이다 (2026-09-07 오너 지적)
 *
 * `업종`·`정렬` 두 라벨이 `text-xs text-ink-faint`였다. **표를 잘못 읽은 것이다** —
 * AGENTS.md §2의 타이포 표는 `text-sm`을 *"본문·**라벨**·탭"*으로, `text-xs`를
 * *"면책·메타·배지"*로 갈라 두었고, §1의 `text-ink-faint`는 *"3급 — 캡션·면책·참고 지표"*다.
 * 컨트롤을 부르는 말은 캡션이 아니라 라벨이라 **`text-sm text-ink-dim`**(2급 보조)이 맞다.
 *
 * 12px·4.93:1은 그 자체로 규칙 위반은 아니지만(둘 다 하한을 넘긴다), **가장 작고 가장 흐린
 * 조합**이라 옆에 선 14px 칩과 나란히 두면 라벨이 배경처럼 읽힌다. 실제로 오너가 못 읽었다.
 * 두 라벨을 함께 올린 이유는 이제 **한 줄에 나란히 서기 때문**이다 — 한쪽만 올리면 같은
 * 역할의 두 말이 다른 급으로 보인다(`SortSelect`의 라벨은 그 컴포넌트가 들고 있다).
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
  const [sort, setSort] = useState<Sort>("change");

  // `market`을 보내지 않는다 — 두 시장이 한 목록에 온다(위 "시장 탭을 걷었다").
  const { data, isPending, error, refetch } = useScreener({ industry, sort });

  return (
    <section>
      <h1 className="font-display text-2xl font-bold">주식 거래소</h1>

      {/*
        업종과 정렬이 한 줄이다 — 업종이 왼쪽, 정렬이 오른쪽 (2026-09-07 오너 결정).

        정렬은 제목 줄(시장 탭이 있던 자리)에 있었다. 둘 다 **이 목록을 좁히는 컨트롤**이라
        한 줄에 모은 것이고, 제목은 제 줄을 갖는다.

        `justify-between`이라 좁아지면 정렬이 다음 줄로 내려가 왼쪽에 선다(§8 — 업종·정렬 wrap).
        그 폭에서 오른쪽에 붙여 두면 칩 줄과 정렬 사이가 통째로 비어 두 컨트롤이 남남으로 보인다.
      */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="shrink-0 text-sm text-ink-dim">업종</span>
          <IndustryTabs value={industry} onChange={setIndustry} />
        </div>
        <SortSelect value={sort} onChange={setSort} />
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
 * 요약 줄 `반도체 · 8종목 · 업종 평균 +1.8%` (FR-001).
 *
 * ⚠️ **평균의 기준이 2026-09-07에 바뀌었다.** 시장 탭을 걷어 `market`을 보내지 않으므로
 * 서버가 돌려주는 `industryAvgChangePct`는 **두 시장을 합친 단순평균**이다(그 응답의 카드들로
 * 계산하므로 화면에 보이는 목록과는 어긋나지 않는다). 반면 카드 정렬 뱃지의 `업종` 평균은
 * 여전히 (업종, 시장)별이다 — `screens.md §2-5` 정정 요청에 함께 넣었다(`ScreenerFilters`).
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
 * 카드 8장을 잡아 둔다 — **6장이었다.** 업종당 종목이 시장별 4개(seed)여서 그 값이 맞았는데,
 * 시장 탭을 걷어 두 시장이 함께 오면서 한 업종이 8장이 됐다. 6장을 잡아 두면 도착할 때
 * 그리드가 **늘어나는 쪽**으로 재배치되는데, 그것이 이 주석이 피하려던 방향이다 —
 * 많이 잡아 두고 줄어드는 편이 반대보다 낫다.
 */
function ScreenerSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">불러오는 중</span>
      <Skeleton className="mt-6 h-5 w-56" />
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 8 }, (_, i) => (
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
