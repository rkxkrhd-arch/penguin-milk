"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AreaState } from "@/components/shell/AreaState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Surface } from "@/components/ui/Surface";
import { formatSignedPct } from "@/lib/format";
import type { FxRate } from "@/lib/fx";
import { INDUSTRY_LABEL, industryOrNull, type Industry } from "@/lib/industry";
import { markScreenReady, openedWith, SCREEN_ENTRY } from "@/lib/perf";
import { COMPANY_PARAM, companyHref, screenerHref } from "@/lib/routes";
import { useCompanyDetail, useScreener } from "@/lib/stocks";
import { CompanyRow } from "./CompanyRow";
import {
  DEFAULT_INDUSTRY,
  DEFAULT_SORT,
  IndustrySelect,
  SortSelect,
  sortOrNull,
  type Sort,
} from "./ScreenerFilters";

/**
 * 종목 목록 — **이 서비스의 유일한 종목 목록이다** (S6 · 002 FR-001~007).
 *
 * ```
 * wide(1440~)                        wide 미만
 * ┌───────┬──────────────┬──────┐    ┌──────────────┐
 * │ 목록  │ 헤더·차트·뉴스 │ 주문 │    │ 목록(전체 폭) │
 * │ 280   │              │ 320  │    │              │
 * └───────┴──────────────┴──────┘    └──────────────┘
 * ```
 *
 * ### 카드 그리드를 대신한다 (2026-09-16)
 *
 * 예전에는 `/stocks`가 카드 그리드였고 상세는 다른 화면이었다. HTS처럼 한 화면으로 합치면서
 * **목록은 옆에 서는 열**이 되었고, 카드 그리드와 `CompanyCard`는 걷어 냈다 — 같은 목록을
 * 두 벌로 그리면 같은 종목이 폭에 따라 다른 모양으로 보인다. 카드가 지고 있던 FR-004·005는
 * `CompanyRow`로 옮겼다.
 *
 * **열의 폭과 `sticky`는 화면이 갖는다**(`app/stocks/page.tsx`). 그 열에는 이 목록 말고
 * 환율 카드도 함께 서므로, 기하를 여기서 정하면 둘이 각자 열이 된다. 여기는 주어진 폭을
 * 채울 뿐이다.
 *
 * ### 자기 상태를 들지 않는다
 *
 * 업종·정렬의 소유자는 주소다(`AGENTS.md §8`). 다른 것은 **`?industry=`가 없을 때 보고 있는
 * 종목의 업종으로 연다**는 것뿐이다 — 기본 업종(반도체)으로 열면 금융 종목을 보는 사용자에게
 * 옆 종목이 아닌 남의 목록이 뜬다.
 */
export function ScreenerRail({
  companyId,
  autoSelectFirst = false,
}: {
  /** 지금 고른 종목. 없으면 목록만 보는 중이다. */
  companyId: number | null;
  /**
   * 목록이 도착하면 **첫 종목을 열지**. 넓은 화면에서만 켠다 — 그 폭에는 상세가 설 자리가
   * 늘 있으므로 빈 칸을 보여 줄 이유가 없다. 좁은 화면에서 켜면 목록을 열자마자 상세로
   * 끌려가 <b>목록에 머물 수가 없다.</b>
   */
  autoSelectFirst?: boolean;
}) {
  const params = useSearchParams();

  /*
   * `PriceHeader`가 같은 키(`qk.companyDetail`)를 쓰므로 **요청이 더 나가지 않는다**
   * (AGENTS.md §4). 여기서 필요한 것은 업종과 환율 둘뿐이고, 고른 종목이 없으면 돌지 않는다.
   */
  const { data: detail, isPending } = useCompanyDetail(companyId);

  /*
   * 업종이 정해지기 전에는 조회하지 않는다 — 기본 업종으로 한 번 부르고 상세가 도착한 뒤
   * 진짜 업종으로 다시 부르면 **요청이 두 배가 되고 목록이 눈앞에서 갈아 끼워진다.**
   * 상세가 실패로 끝났으면(없는 종목·서버 오류) 기본 업종으로라도 연다 — 그래야 사용자가
   * 여기서 다른 종목으로 빠져나갈 수 있다.
   */
  const industry =
    industryOrNull(params.get("industry")) ??
    (companyId === null
      ? DEFAULT_INDUSTRY
      : (detail?.company.industry ?? (isPending ? null : DEFAULT_INDUSTRY)));

  const sort = sortOrNull(params.get("sort")) ?? DEFAULT_SORT;

  return (
    <nav aria-label="종목">
      <Surface pad="sm">
        {industry === null ? (
          <RailSkeleton />
        ) : (
          <RailBody
            companyId={companyId}
            industry={industry}
            sort={sort}
            fx={detail?.fx}
            autoSelectFirst={autoSelectFirst}
          />
        )}
      </Surface>
    </nav>
  );
}

function RailBody({
  companyId,
  industry,
  sort,
  fx,
  autoSelectFirst,
}: {
  companyId: number | null;
  industry: Industry;
  sort: Sort;
  fx: FxRate | null | undefined;
  autoSelectFirst: boolean;
}) {
  const router = useRouter();
  const { data, isPending, error, refetch } = useScreener({ industry, sort });

  /*
   * **보고 있는 종목을 지킨 채** 목록만 바꾼다. 바꾸지 않은 축도 함께 싣는 것은 주소 하나가
   * 화면의 조건을 전부 말하게 하려는 것이고(AGENTS.md §8), `replace`인 것은 목록을 좁히는
   * 조작이라 누른 횟수만큼 뒤로 가기가 쌓이면 안 되기 때문이다. 종목을 **고르는** 것은
   * 목적지가 있는 이동이라 그쪽은 링크(`push`)다 — `CompanyRow`.
   *
   * 아직 고른 종목이 없으면 종목 없이 다시 적는다(`screenerHref`).
   */
  const go = (next: { industry?: Industry; sort?: Sort }) => {
    const nextIndustry = next.industry ?? industry;
    const nextSort = next.sort ?? sort;
    const href =
      companyId === null
        ? screenerHref(nextIndustry, nextSort)
        : companyHref(companyId, { industry: nextIndustry, sort: nextSort });
    router.replace(href, { scroll: false });
  };

  /*
   * **넓은 화면에서는 빈 칸을 보여 주지 않는다** — 목록이 도착하면 첫 종목을 연다.
   * HTS는 들어가면 무언가가 이미 떠 있는 화면이고, 이 자동 선택이 그 성질을 만든다.
   *
   * `replace`다 — 뒤로 가기로 돌아왔을 때 다시 자동으로 골라 버리면 **화면을 떠날 수가 없다.**
   * 사용자가 고른 것이 아니므로 기록에 남길 일도 아니다.
   */
  const firstId = data?.items[0]?.company.id;
  useEffect(() => {
    if (!autoSelectFirst || companyId !== null || firstId === undefined) return;
    router.replace(companyHref(firstId, { industry, sort }), { scroll: false });
  }, [autoSelectFirst, companyId, firstId, industry, sort, router]);

  /*
   * 목록을 실제로 그린 순간을 잰다(S15P21E103-226).
   *
   * **`?company=`로 연 문서에서는 재지 않는다.** 그 값은 navigationStart 기준이라 이 문서를
   * 연 주소가 목록이었을 때만 뜻이 있다(`lib/perf`). 상세로 연 화면에서 옆에 선 목록이
   * 그려진 시각은 그 지표가 묻는 것이 아니다.
   */
  const drawn = data !== undefined;
  useEffect(() => {
    if (drawn) markScreenReady(SCREEN_ENTRY.screener, !openedWith(COMPANY_PARAM));
  }, [drawn]);

  return (
    <>
      <div className="flex flex-col gap-2">
        <IndustrySelect value={industry} onChange={(next) => go({ industry: next })} />
        <SortSelect value={sort} layout="stack" onChange={(next) => go({ sort: next })} />
      </div>

      <AreaState
        isPending={isPending}
        error={error}
        hasData={data !== undefined}
        onRetry={() => refetch()}
        skeleton={<RowsSkeleton />}
      >
        {data && (
          <>
            {/*
              요약 줄 `반도체 · 8종목 · 업종 평균 +1.8%` (FR-001).

              ⚠️ **평균의 기준이 2026-09-07에 바뀌었다.** 시장 탭을 걷어 `market`을 보내지
              않으므로 서버가 돌려주는 `industryAvgChangePct`는 **두 시장을 합친 단순평균**이다
              (그 응답의 종목들로 계산하므로 화면에 보이는 목록과는 어긋나지 않는다). 반면
              정렬 뱃지의 `업종` 평균은 여전히 (업종, 시장)별이다 — `screens.md §2-5` 정정
              요청에 함께 넣었다(`ScreenerFilters`).

              **종목이 0건이면 평균을 말하지 않는다.** 계약이 `industryAvgChangePct`를
              non-null로 두어 서버가 `0`을 내리는데, 그것을 `업종 평균 +0.0%`로 그리면
              *"평균이 0이다"*라는 거짓이 된다(FR-023 — 0이나 `-`로 표시하지 않는다).
            */}
            <p className="mt-3 text-xs text-ink-faint">
              {INDUSTRY_LABEL[industry]}
              <span className="num"> · {data.count}종목</span>
              {data.count > 0 && (
                <span className="num">
                  {" · 업종 평균 "}
                  {formatSignedPct(data.industryAvgChangePct, 1)}
                </span>
              )}
            </p>

            {/* 음수 여백이 행의 좌우 패딩을 표면 가장자리까지 끌어낸다 — 눌리는 자리가 열 폭 전부가 된다 */}
            <ul className="-mx-2 mt-1">
              {data.items.map((card) => (
                <CompanyRow
                  key={card.company.id}
                  card={card}
                  href={companyHref(card.company.id, { industry, sort })}
                  selected={card.company.id === companyId}
                  fx={fx}
                />
              ))}
            </ul>
          </>
        )}
      </AreaState>
    </>
  );
}

/**
 * 업종이 정해지기 전 — 컨트롤 자리까지 잡아 둔다.
 *
 * `role="status"`에 `sr-only` 텍스트가 있어야 실제로 읽힌다. 라이브 리전은 **바뀐 노드의
 * 내용**을 읽고 `aria-label`은 리전의 이름일 뿐이라, 자식이 전부 `aria-hidden`이면 읽을
 * 텍스트가 없다(AGENTS.md §6).
 */
function RailSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">불러오는 중</span>
      <Skeleton className="h-4 w-10" />
      <Skeleton className="mt-1 h-7 w-full" radius="full" />
      <Skeleton className="mt-2 h-4 w-10" />
      <Skeleton className="mt-1 h-7 w-full" radius="full" />
      <Skeleton className="mt-3 h-3 w-40" />
      <RowLines />
    </div>
  );
}

/** 목록 자리만 — 컨트롤이 이미 서 있는 경우(`AreaState`의 스켈레톤 슬롯). */
function RowsSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">불러오는 중</span>
      <Skeleton className="mt-3 h-3 w-40" />
      <RowLines />
    </div>
  );
}

/**
 * 줄 여덟 개 — 업종당 종목 수다(두 시장 합쳐 여덟).
 * **`role`을 갖지 않는다** — 라이브 리전을 겹쳐 두면 `불러오는 중`이 두 번 읽힌다.
 */
function RowLines() {
  return (
    <div className="mt-2 space-y-3" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i}>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="mt-1 h-4 w-2/3" />
        </div>
      ))}
    </div>
  );
}
