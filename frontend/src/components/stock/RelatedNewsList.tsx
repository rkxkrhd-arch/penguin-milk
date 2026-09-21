"use client";

import type { ChartRange } from "@/api/stocks";
import { useCompanyTopics } from "@/lib/stocks";
import { AreaState } from "@/components/shell/AreaState";
import { Skeleton } from "@/components/ui/Skeleton";
import { TopicRow } from "./TopicRow";

/**
 * "이 종목 관련 뉴스" — **1급, 폭 FILL** (T035 · 002 FR-015·FR-017 · `screens.md S5`).
 *
 * ### 캡션과 같은 집합을 본다 — props가 아니라 쿼리 키로
 *
 * 이 목록과 겹침 캡션(T036)이 둘 다 `useCompanyTopics(companyId, range)`를 부른다.
 * **키가 같으면 TanStack Query가 요청을 한 번만 보내고 같은 캐시를 준다** — 그래서 둘이 다른
 * 집합을 볼 수 없다(캡션이 가리키는 토픽이 목록에 없는 일도 없다).
 *
 * 2026-09-21까지는 차트 핀(T034)도 같은 키를 쓰는 세 번째 소비처였다. 핀이 걷히면서 둘이 됐고,
 * **묶는 방식은 그대로다.**
 *
 * props로 내리지 않는 이유: 그러면 조회 주체가 위로 올라가고 **`/topics` 실패가 차트까지
 * 끌고 내려간다.** 훅을 각자 부르면 영역마다 `AreaState`가 따로 서고, 실패도 그 영역만 한다
 * (FR-028 · `lib/stocks.ts` 주석).
 *
 * **관련 = 직접 ∪ 업종**이다(FR-017). 서버가 합집합을 만들어 최신순으로 내려주므로 화면이
 * 다시 정렬하거나 걸러내지 않는다.
 *
 * ### 앞 다섯 건만 그린다 (2026-09-07 오너 요청)
 *
 * 계약이 이 응답에 건수 상한을 두지 않는다(`items`에 `maxItems`가 없다). 토픽이 많은 종목·긴
 * 기간에서는 이 카드만 세로로 길어지고, **옆의 3급 지표는 232px에서 끝나므로**(높이 근거는
 * `StockDetailBody`) 그 아래가 통째로 빈 여백이 된다.
 *
 * **자를 위치를 서버에 맡길 수 없다** — 캡션이 같은 응답을 쓰고(위 참고) 캡션이 가리키는 토픽은
 * 기간 전체에서 고른 것이라 앞 다섯 건 밖에 있을 수 있다. 응답을 잘라 버리면 캡션이 목록에 없는
 * 토픽을 가리킨다. 그래서 자르는 것은 이 목록 하나다.
 *
 * 나머지는 헤더의 `더 보기`로 간다(`StockDetailBody`의 `IndustryNewsLink`). 이 목록이 자체
 * 페이지네이션·접기를 갖지 않는 이유는 그것이 S4가 이미 하는 일이기 때문이다(006 FR-010).
 */
export function RelatedNewsList({
  companyId,
  range,
}: {
  companyId: number;
  range: ChartRange;
}) {
  const { data, isPending, error, refetch } = useCompanyTopics(companyId, range);

  return (
    <AreaState
      isPending={isPending}
      error={error}
      hasData={data !== undefined}
      onRetry={() => refetch()}
      /*
       * 빈 상태 문구는 `screens.md §7`·FR-015가 정한 것을 그대로 쓴다.
       * 여기서 다시 타이핑하지 않고 상수로 뽑아 테스트가 단언한다 — 문구가 바뀌면
       * 스펙과 코드 중 하나만 고쳐지는 것을 막는다.
       */
      empty={{ when: (data?.items.length ?? 0) === 0, message: NO_RELATED_NEWS }}
      skeleton={<NewsSkeleton />}
    >
      {/*
        확인 4항목 중 뉴스의 판정 대상 (003 FR-007 · `lib/useSawWatch.ts`). 스펙이 세는 것은
        **관련 뉴스 항목**이므로 표시를 목록에 둔다 — 카드 전체에 두면 제목 줄이나 `더 보기`를
        스친 것도 확인이 된다.
      */}
      <ul data-saw="news" className="mt-3 space-y-1">
        {data?.items.slice(0, RELATED_NEWS_SHOWN).map((topic) => (
          <TopicRow key={topic.id} topic={topic} />
        ))}
      </ul>
    </AreaState>
  );
}

/** FR-015 · `screens.md §7` — 이 문구를 화면에서 다시 쓰지 않는다. */
export const NO_RELATED_NEWS = "이 기간에 이 종목과 관련된 뉴스가 없습니다";

/**
 * 카드에 그리는 최대 건수. **자르는 쪽과 `더 보기`를 두는 쪽이 이 상수를 함께 본다** —
 * 숫자를 양쪽에 적어 두면 하나만 고쳐졌을 때 6번째 뉴스가 어디에서도 닿지 않는다.
 */
export const RELATED_NEWS_SHOWN = 5;

function NewsSkeleton() {
  return (
    <div className="mt-3">
      <span className="sr-only">불러오는 중</span>
      <div className="space-y-3">
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-11/12" />
        <Skeleton className="h-5 w-10/12" />
      </div>
    </div>
  );
}
