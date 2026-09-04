"use client";

import type { ChartRange } from "@/api/stocks";
import { useCompanyTopics } from "@/lib/stocks";
import { AreaState } from "@/components/shell/AreaState";
import { Skeleton } from "@/components/ui/Skeleton";
import { TopicRow } from "./TopicRow";

/**
 * "이 종목 관련 뉴스" — **1급, 폭 FILL** (T035 · 002 FR-015·FR-017 · `screens.md S5`).
 *
 * ### 핀과 같은 집합을 본다 — props가 아니라 쿼리 키로
 *
 * 차트 핀(T034)·이 목록·겹침 캡션(T036)이 전부 `useCompanyTopics(companyId, range)`를 부른다.
 * **키가 같으면 TanStack Query가 요청을 한 번만 보내고 같은 캐시를 준다** — 그래서 셋이 다른
 * 집합을 볼 수 없다(캡션이 가리키는 토픽이 목록에 없는 일도 없다).
 *
 * props로 내리지 않는 이유: 그러면 조회 주체가 위로 올라가고 **`/topics` 실패가 차트까지
 * 끌고 내려간다.** 훅을 각자 부르면 영역마다 `AreaState`가 따로 서고, 실패도 그 영역만 한다
 * (FR-028 · `lib/stocks.ts` 주석).
 *
 * **관련 = 직접 ∪ 업종**이다(FR-017). 서버가 합집합을 만들어 최신순으로 내려주므로 화면이
 * 다시 정렬하거나 걸러내지 않는다.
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
      <ul className="mt-3 space-y-1">
        {data?.items.map((topic) => <TopicRow key={topic.id} topic={topic} />)}
      </ul>
    </AreaState>
  );
}

/** FR-015 · `screens.md §7` — 이 문구를 화면에서 다시 쓰지 않는다. */
export const NO_RELATED_NEWS = "이 기간에 이 종목과 관련된 뉴스가 없습니다";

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
