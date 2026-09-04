"use client";

import { AreaState } from "@/components/shell/AreaState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useUserSearch } from "@/lib/ranking";
import { RankingRow } from "./RankingRow";
import { RankingRowsTable } from "./RankingTable";
import { RivalButton } from "./RivalButton";

/**
 * S8 유저 검색 결과 (FR-010·011).
 *
 * <p><b>순위표와 같은 행을 그린다.</b> 계약이 `UserSearch.items`를 `RankingRow[]`로 두었고
 * (`/api/ranking/search`) 여기서도 `RankingRow`·`RivalButton`을 그대로 쓴다 — 검색해서 찾은
 * 사람의 순위·자산이 표에서 본 값과 달라 보이면 사용자는 어느 쪽을 믿을지 모른다(NF-01).
 *
 * <p><b>순위는 전체 순위다.</b> 서버가 결과 안에서 다시 매기지 않으므로 3위와 87위가 함께
 * 걸리면 화면에도 3과 87로 나온다. 검색 결과에 1·2·3을 붙이면 "검색했더니 순위가 올랐다"가 된다.
 *
 * <p><b>실패는 이 영역만 바꾼다</b>(001 FR-029). 검색창은 살아 있어야 다시 시도할 수 있다 —
 * `AreaState`가 `RetryCard`를 감싸므로 문구를 여기서 새로 쓰지 않는다(AGENTS.md §3).
 */
export function UserSearchResults({
  query,
  enabled,
  onClear,
}: {
  /** 제출된 검색어. 비어 있으면 이 컴포넌트를 아예 렌더하지 않는다(호출부가 판단한다) */
  query: string;
  /** 닉네임까지 확정된 사용자인가 — 아니면 부르지 않는다(AGENTS.md §4) */
  enabled: boolean;
  /** 검색을 지우고 순위표로 돌아간다 */
  onClear: () => void;
}) {
  const { data, isPending, error, refetch } = useUserSearch(query, enabled);
  // 서버가 다듬은 검색어를 인용한다 — 도착 전에는 화면이 가진 값을 쓴다(둘은 같아야 정상이다).
  const term = data?.q ?? query.trim();
  const truncated = data !== undefined && data.total > data.items.length;

  return (
    <section aria-label="유저 검색 결과" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm text-ink-dim">
          <span className="text-ink">{`"${term}"`}</span> 검색 결과
          {data && <span className="num text-ink"> {data.total}명</span>}
        </h2>
        <button
          type="button"
          onClick={onClear}
          className="rounded-full border border-line-faint px-2.5 py-1 text-xs text-ink-dim transition-colors hover:text-ink"
        >
          검색 지우기
        </button>
      </div>

      <AreaState
        isPending={isPending}
        error={error}
        hasData={data !== undefined}
        onRetry={() => void refetch()}
        skeleton={<ResultsSkeleton />}
        empty={
          data?.total === 0
            ? {
                when: true,
                // 006 검색의 `제안 키워드`에 해당하는 것이 여기엔 없다 — 닉네임은 사전이 아니라
                // 상대가 정한 이름이라, 비슷한 이름을 추천하면 엉뚱한 사람을 라이벌로 만든다.
                message: "그 닉네임을 가진 사용자가 없습니다",
              }
            : undefined
        }
      >
        {data && (
          <>
            <RankingRowsTable caption={`"${term}" 검색 결과 ${data.total}명. 순위는 전체 랭킹 기준이다.`}>
              {data.items.map((row) => (
                <RankingRow
                  key={row.userId}
                  row={row}
                  rivalSlot={row.isMe ? null : <RivalButton row={row} />}
                />
              ))}
            </RankingRowsTable>

            {/*
              잘라냈다는 사실을 숨기지 않는다. 20명만 보여 주면서 아무 말도 하지 않으면
              찾던 사람이 없을 때 "이 서비스에 그런 사람은 없다"로 읽힌다.
            */}
            {truncated && (
              <p className="text-xs text-ink-faint">
                <span className="num">{data.items.length}</span>명만 보여 줍니다 · 검색어를 좁혀 보세요
              </p>
            )}
          </>
        )}
      </AreaState>
    </section>
  );
}

/** 결과 표를 닮은 스켈레톤 — 그럴듯한 값을 먼저 그리지 않는다(AGENTS.md §3). */
function ResultsSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-2">
      <span className="sr-only">유저를 찾는 중</span>
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}
