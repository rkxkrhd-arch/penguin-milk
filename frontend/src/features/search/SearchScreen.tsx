"use client";

import { useState } from "react";
import { AreaState } from "@/components/shell/AreaState";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { Surface } from "@/components/ui/Surface";
import {
  MAX_QUERY_LENGTH,
  MIN_QUERY_LENGTH,
  NO_FILTERS,
  PERIODS,
  clearedFilters,
  hasFilters,
  useSearch,
  type SearchFilterState,
  type SearchIndustry,
} from "@/lib/search";
import { SearchFilterBar } from "./SearchFilterBar";
import { SearchResults } from "./SearchResults";
import { TrendBars } from "./TrendBars";

/**
 * 키워드 검색 화면 — 006 US1·US2.
 *
 * <p><b>입력과 실행을 나눈다.</b> 타이핑하는 동안 검색하지 않고 엔터나 버튼으로 실행한다(FR-001).
 * 매 글자마다 부르면 사전을 훑는 쿼리가 초당 수십 번 나가고, 0.3초 예산(FR-012)은 사용자가
 * 검색을 <b>실행한 뒤</b>의 시간이지 타이핑 중의 시간이 아니다.
 *
 * <p><b>필터는 그 규칙의 예외다</b>(FR-005 — 변경 시 1초 이내 반영). 칩을 누르는 것은 이미 끝난
 * 조작이고 되돌리기도 한 번이라, 확정 버튼을 두면 조작 수만 두 배가 된다. 쿼리 키에 필터가 들어
 * 있어 누르는 즉시 다시 조회되고 페이지도 처음부터다(`lib/search.ts`).
 *
 * <p>범위 안내는 항상 보인다(FR-008) — 결과가 있든 없든. "왜 안 나오지"의 답이 대부분 이것이다.
 */
/**
 * 날짜 때문에 0건일 때의 사유. <b>보이는 안내와 라이브 리전이 같은 문장을 쓴다.</b>
 *
 * <p>두 곳에 따로 적어 두면 한쪽만 고쳤을 때 화면을 보는 사용자와 스크린리더 사용자가 서로
 * 다른 설명을 받는다(코드리뷰 2026-09-03 3회차 지적). 문구가 왜 이 형태인지는
 * {@link NoResultForDate} docblock에 있다 — 두 값이 다른 것을 센다는 사실만 말하고 단정하지
 * 않는다.
 */
const DATE_MISMATCH_REASON =
  "추이 막대는 그 키워드가 기사에 언급된 횟수이고, 결과는 기사들을 묶은 뉴스입니다. "
  + "두 날짜는 다를 수 있습니다";

/** 라이브 리전이 읽는 한 문장. 보이는 안내의 제목과 설명을 이어 붙인 것이다. */
function dateMismatchNotice(date: string): string {
  return date + "로 묶인 뉴스가 없습니다. " + DATE_MISMATCH_REASON;
}

/**
 * 하단 범위 안내(FR-008) — <b>항상 참이어야 한다.</b>
 *
 * <p>세션에서 들어오면 `최근 3개월 이후 뉴스에서 찾습니다`가 거짓이 된다. 화면이 2020년 기사를
 * 보여 주면서 최근 3개월에서 찾는다고 적혀 있으면 사용자는 결과를 믿지 못한다. 그래서 기준
 * 시점이 걸려 있을 때는 그 기준과 범위를 말한다(006 FR-017 · 009 FR-053).
 *
 * <p>기간 라벨을 여기서 짓지 않고 `PERIODS`에서 꺼내는 이유: 라벨의 주인은 계약이고, 기간이
 * 하나 늘었을 때 칩과 이 문장이 갈리면 <b>화면이 스스로 다른 말을 한다.</b>
 */
function scopeNotice(filters: SearchFilterState): string {
  if (filters.asOf === null) {
    return "최근 3개월 이후 뉴스에서 찾습니다";
  }
  // `date`가 `period`를 이긴다(계약 §7). 그때 기간을 말하면 화면이 걸지 않은 조건을 말하게 된다.
  if (filters.date !== null) {
    return filters.date + " 하루의 뉴스에서 찾습니다";
  }
  if (filters.period === "all") {
    return filters.asOf + " 이전 뉴스에서 찾습니다";
  }
  const label = PERIODS.find((period) => period.value === filters.period)?.label;
  return filters.asOf + " 기준 " + label + " 이내 뉴스에서 찾습니다";
}

export function SearchScreen({
  initialQuery = "",
  initialCompanyId = null,
  initialIndustry = null,
  initialAsOf = null,
}: {
  initialQuery?: string;
  initialCompanyId?: number | null;
  /**
   * `?industry=` 진입값(002 관련 뉴스의 `더 보기`). <b>종목 스코프와 달리 해제 장치가 따로
   * 필요하지 않다</b> — 필터 바 업종 줄의 `전체` 칩이 이미 그 일을 한다.
   */
  initialIndustry?: SearchIndustry | null;
  /**
   * `?asOf=` 진입값 — 과거 모의투자 세션의 그 주차 종료일(FR-017 · 009 FR-053).
   *
   * <p><b>앞의 둘과 달리 해제 장치가 없다.</b> 종목 스코프는 풀 수 있어야 진입이 안전했지만
   * (사용자가 갇힌다), 기준 시점은 풀 수 있으면 <b>막으려던 것이 그대로 새어 나온다.</b>
   * 나가는 방법은 그 주소를 떠나는 것이다.
   */
  initialAsOf?: string | null;
}) {
  const [draft, setDraft] = useState(initialQuery);
  const [submitted, setSubmitted] = useState(initialQuery);
  // 종목 스코프는 **진입 시에만** 걸린다(FR-014) — 그래서 초기값으로만 들어오고 이후에는
  // 해제만 된다. 필터 바에 종목 칩을 두지 않는 이유이기도 하다(고를 수 있는 값이 아니다).
  const [filters, setFilters] = useState<SearchFilterState>({
    ...NO_FILTERS,
    companyId: initialCompanyId,
    industry: initialIndustry,
    asOf: initialAsOf,
  });

  const { result, error, isLoading, canSearch, refetch, hasMore, isLoadingMore, loadMore } =
    useSearch(submitted, filters);
  const tooShort = draft.trim().length > 0 && draft.trim().length < MIN_QUERY_LENGTH;

  /**
   * 새 검색어를 실행한다 — 칩·제안 클릭과 폼 제출이 함께 쓴다.
   *
   * <p><b>날짜만 버린다.</b> 날짜는 사용자가 필터 바에서 고른 것이 아니라 <b>지금 그래프의
   * 막대</b>에서 파생된 값이다. `반도체`에서 8/29를 고른 뒤 `환율` 칩을 누르면
   * `q=환율&date=2026-08-29`가 나가고, 그날 환율 뉴스가 없으면 <b>결과가 있는 검색어가 0건으로
   * 보인다.</b> 사용자는 자기가 날짜를 걸어 둔 것을 기억하지 못한다 — 새 키워드의 그래프에는
   * 그 막대가 아예 없기 때문이다.
   *
   * <p>기간·국가·업종은 <b>남긴다.</b> 그것들은 사용자가 명시적으로 고른 것이고 검색어를 바꿔도
   * 의도가 유지된다("미국 뉴스만 보는 중"). 종목 스코프도 남긴다 — 002에서 진입한 맥락이라
   * 칩으로 키워드를 바꿔도 그 종목을 보고 있다는 사실은 그대로다.
   *
   * <p>US2의 "링크로 다시 들어오면 이전 스코프·검색어를 버린다"(736e175)와 같은 계열의
   * 판단이다 — 일시적 상태는 새 맥락으로 넘기지 않는다. 코드리뷰 2026-09-02 지적.
   */
  function run(term: string) {
    setDraft(term);
    setSubmitted(term);
    setFilters((prev) => (prev.date === null ? prev : { ...prev, date: null }));
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const term = draft.trim();
          // 검색어가 **바뀌었을 때만** run을 거친다 — run이 날짜를 버리기 때문이다.
          // 같은 말을 다시 제출한 것은 "이 결과를 그대로 다시"라는 뜻이라 골라 둔 날짜를
          // 지우면 안 된다. 칩 클릭과 규칙이 같아지는 지점이기도 하다.
          if (term === submitted) {
            return;
          }
          run(term);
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
        <Button type="submit" shape="pill" disabled={draft.trim().length < MIN_QUERY_LENGTH}>
          검색
        </Button>
      </form>

      {tooShort && <p className="text-xs text-ink-dim">{MIN_QUERY_LENGTH}자 이상 입력하세요</p>}

      {/*
        검색 결과를 **소리로도 알린다**(T037).

        `N건`은 결과 목록 위에 보이지만, 검색을 실행하거나 필터를 눌렀을 때 스크린리더는
        아무 말도 하지 않았다. 화면을 보는 사용자는 목록이 바뀌는 것을 눈으로 알지만 그렇지
        않은 사용자에게는 **버튼을 눌렀는데 아무 일도 일어나지 않은 것과 구별되지 않는다.**
        검색은 결과 건수가 전부인 화면이라 이것이 1급 정보다.

        리전을 결과 영역 안이 아니라 **여기**에 두는 이유: 라이브 리전은 이미 DOM에 있는
        노드의 내용이 바뀔 때 읽힌다(`app/stocks/page.tsx` 스켈레톤 주석과 같은 규칙).
        보이는 `N건`을 그대로 `role="status"`로 만들면 0건 화면이나 오류 화면으로 넘어갈 때
        그 노드가 통째로 사라져 **전환이 읽히지 않는다.** 검색하는 동안 계속 살아 있는 자리는
        결과 영역 밖이다.

        보이는 `N건`과 겹치기는 한다 — 화면을 순서대로 읽으면 건수를 두 번 듣는다. 그래도
        이렇게 두는데, 겹쳐 읽히는 비용은 짧은 한 마디이고 반대쪽 비용은 세 가지 상태 전환
        가운데 둘이 아예 안 읽히는 것이다.

        오류는 여기서 말하지 않는다 — `RetryCard`가 이미 `role="status"`다. 두 곳에서
        말하면 같은 고장을 두 번 알린다.

        **0건의 이유도 여기서 말한다**(`S15P21E103-142`). 막대를 눌러 0건이 된 경우 화면은
        이유를 설명하는 안내(`NoResultForDate`)를 보여 주는데, 그것은 결과 영역 안이라 위에 적은
        이유로 라이브 리전이 될 수 없다. 이 리전이 말하지 않으면 **화면을 보는 사용자만 이유를
        알게 된다** — 이 변경의 핵심이 그 이유를 전달하는 것이므로 그러면 절반만 고친 셈이다
        (코드리뷰 2026-09-03 지적).
      */}
      {canSearch && (
        <p role="status" aria-live="polite" className="sr-only">
          {isLoading
            ? "검색 중"
            : result
              ? result.total === 0
                ? filters.date !== null
                  ? dateMismatchNotice(filters.date)
                  : `${submitted} 검색 결과가 없습니다`
                : `${submitted} 검색 결과 ${result.total}건`
              : ""}
        </p>
      )}

      {/* 필터는 검색을 실행한 뒤에만 보인다 — 결과가 없는 화면에서 좁힐 것은 없다 */}
      {canSearch && <SearchFilterBar filters={filters} onChange={setFilters} />}

      {/*
        추이 그래프(FR-007). **필터 바로 아래, 결과 영역 밖**에 둔다 — 조회 실패나 0건일 때도
        직전 추이가 남아 있어야 "언제 떴는지"를 보고 다른 날짜를 고를 수 있다. 결과 영역
        안으로 넣으면 하루로 좁혀 0건이 된 순간 그래프까지 사라져 되돌릴 근거를 잃는다.

        막대를 누르면 `date`만 바꾼다. 기간 칩은 그대로 두는데, 서버가 `date`를 우선하므로
        (계약 §7) 화면 상태와 결과가 어긋나지 않는다 — 필터 바도 그때 기간 칩을 껐다.
      */}
      {canSearch && result && (
        <TrendBars
          daily={result.daily}
          window={result.dailyWindow}
          selectedDate={filters.date}
          onPickDate={(date) => setFilters({ ...filters, date })}
        />
      )}

      {/*
        종목 스코프 배너(FR-014). **해제할 수 있어야 진입이 안전하다** — 002 종목 상세에서
        키워드 칩으로 들어오면 그 종목 관련 토픽만 보이는데, 푸는 방법이 없으면 사용자는
        "이 키워드에 뉴스가 이것뿐"으로 잘못 읽는다.
      */}
      {canSearch && filters.companyId !== null && (
        <Surface
          radius="sm"
          pad="none"
          className="flex items-center justify-between px-3 py-2 text-xs"
          data-testid="company-scope"
        >
          <span className="text-ink-dim">이 종목과 관련된 뉴스만 보고 있습니다</span>
          <Button
            variant="outline"
            size="xs"
            shape="pill"
            onClick={() => setFilters({ ...filters, companyId: null })}
          >
            전체 뉴스에서 보기
          </Button>
        </Surface>
      )}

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
          {/*
            0건에는 **세 가지**가 있고 안내가 달라야 한다(FR-009).

            필터 때문에 0건이면 걷어내면 결과가 있다 — 그때 다른 키워드를 제안하면 엉뚱한 곳을
            가리키는 안내가 된다. 반대로 필터가 없는데 0건이면 그 말이 사전에 없는 것이므로
            해제할 필터가 없다. US1에서는 `total === 0 && matchedKeywords 비어 있음`만 빈 화면으로
            보내서, **필터로 0건이 된 경우 아무 안내 없이 빈 목록**이 남았다. 서버는 이미 두 경우를
            갈라 `suggestions`를 비워 보내지만(계약 §8) 화면이 그것을 쓰지 않았다.

            **세 번째가 막대를 눌러 0건이 된 경우다**(`S15P21E103-142`). 그것을 그냥 "조건에 맞는
            결과가 없습니다"로 덮으면 사용자는 버그로 읽는다 — 방금 그 막대에 10건이라고 적혀
            있는 것을 보고 눌렀기 때문이다. 그래서 그 경우만 따로 갈라 이유를 말한다.
          */}
          {result &&
            (result.total === 0 && filters.date !== null ? (
              <NoResultForDate
                date={filters.date}
                onClearDate={() => setFilters({ ...filters, date: null })}
                onClearAll={() => setFilters(clearedFilters(filters))}
                hasOtherFilters={hasFilters({ ...filters, date: null })}
              />
            ) : result.total === 0 && hasFilters(filters) ? (
              <NoResultForFilters onClear={() => setFilters(clearedFilters(filters))} />
            ) : result.total === 0 ? (
              <NoResultForQuery suggestions={result.suggestions} onPick={run} />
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

      {/*
        FR-008 — 범위는 항상 알린다. 결과가 있든 없든 하단에 남는다.

        세션에서 들어오면 문장이 달라진다(FR-017). 문구를 고정해 두면 화면이 2020년 기사를
        보여 주면서 최근 3개월에서 찾는다고 적혀 있게 된다 — 사용자가 결과를 믿지 못한다.
      */}
      {canSearch && (
        <p className="text-xs text-ink-dim" data-testid="search-scope">{scopeNotice(filters)}</p>
      )}
    </div>
  );
}

/**
 * 막대를 눌러 하루로 좁혔더니 0건일 때 — {@code S15P21E103-142}.
 *
 * <h2>왜 따로 갈라야 하는가</h2>
 * 사용자는 <b>방금 그 막대에 적힌 건수를 보고</b> 눌렀다. 그런데 결과가 0건이면 "조건에 맞는
 * 결과가 없습니다"라는 말은 설명이 아니라 모순으로 읽힌다. 화면이 스스로 어긋난 것처럼 보인다.
 *
 * <h2>실제로 왜 0건이 되는가</h2>
 * 추이 막대와 결과 목록이 <b>서로 다른 것을 센다.</b> 막대는 그 키워드가 <b>기사에 언급된</b>
 * 일별 횟수({@code keyword_daily}, 007이 기사 단위로 채운다)이고, 결과는 그 키워드로 잡힌
 * <b>토픽</b>({@code topic}, 기사들을 묶은 군집)이다.
 *
 * <p>키워드는 거의 매일 언급되지만 군집은 드물게 만들어진다. 목 데이터에서 {@code 반도체}는
 * 막대가 90일 전부에 있는데 토픽은 6일에만 있다 — 나머지 84일을 누르면 0건이다. 실데이터에서도
 * 같다. 언급이 있어도 그날 그 키워드를 대표 키워드로 가진 군집이 없을 수 있고,
 * {@code topic.occurred_on}은 거래일 귀속이라 주말 기사가 다음 거래일로 밀리기도 한다.
 *
 * <p>즉 <b>데이터가 그러한 것이고 버그가 아니다.</b> 그래서 고치는 방향은 결과를 억지로 만드는
 * 것이 아니라 이유를 말해 주는 것이다.
 *
 * <h2>단정하지 않는다</h2>
 * 말할 수 있는 것은 "두 값이 다른 것을 센다"까지다. <b>"묶인 뉴스가 다른 날짜에 있다"고
 * 단정하면 그것이 새로운 허위 안내가 된다</b> — 응답에 그 근거가 없고, 그 키워드의 토픽이 어느
 * 날짜에도 없거나 함께 걸린 필터 때문에 날짜를 풀어도 0건일 수 있다.
 *
 * <p>"그날 언급된 기사는 있다"도 단정할 수 없다. {@code count: 0}인 막대도 누를 수 있기
 * 때문이다({@link TrendBars} — 높이가 0이면 클릭 대상이 사라지므로 최소 높이를 준다). 그
 * 막대를 누르면 그 문장이 막대의 0건 표시와 정면으로 어긋난다.
 *
 * <h2>날짜만 푸는 버튼을 따로 준다</h2>
 * 다른 필터(기간·국가·업종·종목 스코프)가 함께 걸려 있을 수 있다. "필터 모두 해제"만 주면
 * 사용자가 공들여 좁힌 것까지 함께 날아간다. 방금 누른 막대 하나만 되돌리는 것이 그 조작에
 * 대응하는 되돌리기다.
 *
 * @param hasOtherFilters 날짜 말고 걸린 것이 또 있는가. 없으면 "모두 해제"는 같은 일을 두 번
 *     하는 버튼이 되므로 감춘다
 */
function NoResultForDate({ date, onClearDate, onClearAll, hasOtherFilters }: {
  date: string;
  onClearDate: () => void;
  onClearAll: () => void;
  hasOtherFilters: boolean;
}) {
  /*
   * `hint`(=`DATE_MISMATCH_REASON`)는 **두 값이 다른 것을 센다는 사실만 말하고 단정하지 않는다.**
   *
   * 처음에는 "그날 언급된 기사는 있지만 하나로 묶인 뉴스는 다른 날짜에 있습니다"라고 썼는데
   * 둘 다 보장할 수 없다(코드리뷰 2026-09-03 2회차 지적).
   *
   * ① **다른 날짜에 있다고 단정할 수 없다.** 응답에는 그 근거가 없다 — 그 키워드의 토픽이
   *    어느 날짜에도 없을 수 있고, 함께 걸린 국가·업종·종목 필터 때문에 날짜를 풀어도 0건일
   *    수 있다. 모순되는 안내를 없애려다 다른 허위 안내를 만드는 셈이 된다.
   * ② **언급된 기사가 있다고도 단정할 수 없다.** 추이는 count가 0인 막대도 누를 수 있게
   *    그려 둔다(TrendBars — 높이가 0이면 클릭 대상이 사라지므로 최소 높이를 준다).
   *    그 막대를 누르면 "언급된 기사는 있지만"이 막대의 0건 표시와 정면으로 어긋난다.
   */
  return (
    <EmptyState
      align="start"
      data-testid="no-result-date"
      message={
        <>
          <span className="num">{date}</span>로 묶인 뉴스가 없습니다
        </>
      }
      hint={DATE_MISMATCH_REASON}
      actions={
        <>
          <Button variant="outline" size="xs" shape="pill" onClick={onClearDate}>
            날짜 해제
          </Button>
          {hasOtherFilters && (
            <Button variant="outline" size="xs" shape="pill" onClick={onClearAll}>
              필터 모두 해제
            </Button>
          )}
        </>
      }
    />
  );
}

/**
 * 필터 때문에 0건일 때 — 006 US2(FR-005·FR-009).
 *
 * <p><b>여기서 다른 키워드를 제안하지 않는다.</b> 걷어내면 결과가 있는데 다른 말을 권하면
 * 사용자를 엉뚱한 곳으로 보낸다. 필요한 것은 하나뿐이다 — 방금 자기가 좁힌 것을 되돌리는 버튼.
 *
 * <p>서버도 같은 판단을 한다: 필터 때문에 0건이면 {@code suggestions}를 빈 배열로 보낸다
 * (계약 §8). 두 쪽이 같은 규칙을 지켜야 안내가 하나로 보인다.
 */
function NoResultForFilters({ onClear }: { onClear: () => void }) {
  return (
    <EmptyState
      align="start"
      data-testid="no-result-filters"
      message="조건에 맞는 결과가 없습니다"
      hint="필터를 해제하면 더 많은 뉴스를 볼 수 있습니다"
      actions={
        <Button variant="outline" size="xs" shape="pill" onClick={onClear}>
          필터 모두 해제
        </Button>
      }
    />
  );
}

/**
 * 사전에 없는 검색어라 0건일 때 — 요즘 많이 언급된 키워드를 3개 제안한다(US4 · FR-009).
 * 서버가 최근 7일 합을 90일 일평균으로 나눈 비율로 골라 3개를 보낸다(`SearchService`).
 * 필터 때문에 0건인 경우에는 서버가 이 배열을 비워 보내고 화면도 {@link NoResultForFilters}로
 * 갈라진다 — 걷어내면 결과가 있는데 다른 키워드를 권하면 엉뚱한 곳을 가리키게 된다(계약 §8).
 *
 * <p>여기서 철자가 비슷한 키워드를 제안하지 않는다 — 사전에 없는 말에 문자열 유사 제안을 하면
 * 엉뚱한 철자만 나온다(clarify 2026-08-28).
 */
function NoResultForQuery({ suggestions, onPick }: {
  suggestions: { id: number; term: string }[];
  onPick: (term: string) => void;
}) {
  return (
    <EmptyState align="start" message="검색 결과가 없습니다">
      {suggestions.length > 0 && (
        /*
          줄에 이름을 준다(T037). 이 화면에도 이름 없는 버튼이 여러 개 나란히 서므로,
          `SearchResults`의 `Chips`가 이미 해결해 둔 것과 같은 문제다 — 스크린리더는
          "관세 버튼, 금리 버튼"만 듣고 그것이 무엇을 하는 버튼인지 알 수 없다. 보이는
          라벨(`요즘 많이 언급된:`)은 옆에 놓인 `span`일 뿐 버튼과 이어지지 않는다.
        */
        <div
          role="group"
          aria-label="요즘 많이 언급된 키워드"
          className="flex flex-wrap items-center gap-1.5 text-xs"
        >
          <span className="text-ink-dim">요즘 많이 언급된:</span>
          {suggestions.map((chip) => (
            <Chip key={chip.id} onClick={() => onPick(chip.term)} size="compact" idle="outline">
              {chip.term}
            </Chip>
          ))}
        </div>
      )}
    </EmptyState>
  );
}
