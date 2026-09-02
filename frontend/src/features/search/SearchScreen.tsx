"use client";

import { useState } from "react";
import { AreaState } from "@/components/stock/AreaState";
import { MAX_QUERY_LENGTH, MIN_QUERY_LENGTH, useSearch } from "@/lib/search";
import { SearchResults } from "./SearchResults";

/**
 * 키워드 검색 화면 — 006 US1.
 *
 * <p><b>입력과 실행을 나눈다.</b> 타이핑하는 동안 검색하지 않고 엔터나 버튼으로 실행한다(FR-001).
 * 매 글자마다 부르면 사전을 훑는 쿼리가 초당 수십 번 나가고, 0.3초 예산(FR-012)은 사용자가
 * 검색을 <b>실행한 뒤</b>의 시간이지 타이핑 중의 시간이 아니다.
 *
 * <p>범위 안내는 항상 보인다(FR-008) — 결과가 있든 없든. "왜 안 나오지"의 답이 대부분 이것이다.
 */
export function SearchScreen({ initialQuery = "" }: { initialQuery?: string }) {
  const [draft, setDraft] = useState(initialQuery);
  const [submitted, setSubmitted] = useState(initialQuery);

  const { result, error, isLoading, canSearch, refetch, hasMore, isLoadingMore, loadMore } =
    useSearch(submitted);
  const tooShort = draft.trim().length > 0 && draft.trim().length < MIN_QUERY_LENGTH;

  function run(term: string) {
    setDraft(term);
    setSubmitted(term);
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(draft.trim());
        }}
        className="flex gap-2"
      >
        <input
          type="search"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="키워드로 뉴스 찾기"
          aria-label="검색어"
          maxLength={MAX_QUERY_LENGTH}
          className="glass flex-1 rounded-full px-4 py-2.5 text-sm outline-none"
        />
        <button
          type="submit"
          className="rounded-full bg-neon-blue px-4 py-2.5 text-sm text-white disabled:opacity-40"
          disabled={draft.trim().length < MIN_QUERY_LENGTH}
        >
          검색
        </button>
      </form>

      {tooShort && <p className="text-xs text-ink-dim">{MIN_QUERY_LENGTH}자 이상 입력하세요</p>}

      {/*
        조회 실패는 **결과 영역만** 바꾼다(001 FR-029 · spec Edge Case). 화면 전체를 에러로
        덮으면 검색창까지 사라져 사용자가 다시 시도할 방법을 잃는다.

        오류 문구를 여기서 새로 쓰지 않는다 — 001 `RetryCard`의 `RETRY_MESSAGE` 하나가 소유하고
        `AreaState`가 그것을 감싼다. 화면마다 다른 말이 나오면 사용자는 다른 고장으로 읽는다
        (AGENTS.md §3 · `AreaState` javadoc). 재시도 버튼도 그 컴포넌트가 준다.
      */}
      {canSearch && (
        <AreaState
          isPending={isLoading}
          error={error as Error | null}
          hasData={result !== undefined}
          onRetry={refetch}
        >
          {result &&
            (result.total === 0 && result.matchedKeywords.length === 0 ? (
              <EmptyState suggestions={result.suggestions} onPick={run} />
            ) : (
              <SearchResults
                result={result}
                onPick={run}
                hasMore={hasMore}
                isLoadingMore={isLoadingMore}
                onLoadMore={loadMore}
              />
            ))}
        </AreaState>
      )}

      {/* FR-008 — 범위는 항상 알린다. 결과가 있든 없든 하단에 남는다 */}
      {canSearch && (
        <p className="text-xs text-ink-dim">최근 3개월 이후 뉴스에서 찾습니다</p>
      )}
    </div>
  );
}

/**
 * 0건 화면 — US4가 완성한다(`S15P21E103-127`). US1에서는 서버가 `suggestions`를 아직 채우지
 * 않으므로 빈 배열이 오고, 그때는 안내 문구만 보인다.
 *
 * <p>여기서 철자가 비슷한 키워드를 제안하지 않는다 — 사전에 없는 말에 문자열 유사 제안을 하면
 * 엉뚱한 철자만 나온다(clarify 2026-08-28).
 */
function EmptyState({ suggestions, onPick }: {
  suggestions: { id: number; term: string }[];
  onPick: (term: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm">검색 결과가 없습니다</p>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-ink-dim">요즘 많이 언급된:</span>
          {suggestions.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => onPick(chip.term)}
              className="rounded-full border border-line-faint px-2 py-0.5 text-ink-dim hover:text-ink"
            >
              {chip.term}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
