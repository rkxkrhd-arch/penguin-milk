"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import type { CountryCode } from "@/api/news";
import { AreaState } from "@/components/shell/AreaState";
import { BriefingPanel } from "@/components/news/BriefingPanel";
import { CountryFallbackList } from "@/components/news/CountryFallbackList";
import { CountryTooltip } from "@/components/news/CountryTooltip";
import { DatePicker } from "@/components/news/DatePicker";
import { GlobeStage } from "@/components/news/GlobeStage";
import { IndustryStatCard } from "@/components/news/IndustryStatCard";
import { OverlapCard } from "@/components/news/OverlapCard";
import { PersonalColumn } from "@/components/news/PersonalColumn";
import { TodayHeadlineCard } from "@/components/news/TodayHeadlineCard";
import { EmptyDayNotice } from "@/components/news/EmptyDayNotice";
import { TrendingKeywordCard } from "@/components/news/TrendingKeywordCard";
import { Skeleton } from "@/components/ui/Skeleton";
import { Surface } from "@/components/ui/Surface";
import { getEngine } from "@/lib/globe/engine";
import { useGlobeStore } from "@/lib/globe/store";
import { RAIL, RAIL_SHIFT, useSideNavStore } from "@/lib/sidenav";
import {
  markDateChange,
  markDateReady,
  markPanelClick,
  markScreenReady,
  SCREEN_ENTRY,
} from "@/lib/perf";
import {
  useNewsGlobe,
  useNewsHeadlines,
  useNewsOverlaps,
  useTrendingKeywords,
} from "@/lib/news";
import { dateOrNull, todayIsoKst } from "@/lib/newsDate";
import { newsHref } from "@/lib/routes";

/**
 * 뉴스 페이지 — 지구본 + 오늘 요약 + 개인 정보 (005 US1·US5 · 009 US2·US3·US4).
 *
 * **지구본을 카드로 감싸지 않는다.** 감싸는 순간 하나 더 늘어난 위젯이 되고, 지구본이 1급인
 * 근거(크기와 조작 가능성, 005 FR-027)가 사라진다.
 *
 * **좌측은 시장, 우측은 나다.** 좌측 세 장은 오늘의 시장을 읽는 장치이고(005 FR-023~025),
 * 우측은 내 지갑이다(001 FR-011). 예전에는 겹침과 키워드가 우측에 있었는데, 개인 정보가
 * 들어올 자리를 만들면서 좌측으로 모았다 — 성격이 같은 것끼리 한 열에 있어야 눈이 좌우로
 * 오가지 않는다.
 *
 * ### 날짜는 URL에 있다 (009 US2 · FR-017 · `plan-serving.md §S7`)
 *
 * `?date=YYYY-MM-DD`가 보는 날짜이고 **소유자는 URL 하나다** — `useState` 사본이 없다(AGENTS.md §8 —
 * 사본을 들면 뒤로 가기가 주소만 되돌리고 화면은 그대로인 어긋남이 생긴다). 없으면 오늘이고 그때
 * 요청에도 `date`가 실리지 않아 1차와 글자 하나까지 같다(FR-009). 형식이 틀리면 `dateOrNull`이
 * 오늘로 떨어뜨린다 — 낡은 링크 하나가 네 조회를 400으로 죽이지 않게.
 *
 * **국가는 여전히 URL에 두지 않는다**(FR-017은 날짜만 요구한다). 국가는 조작이 잦고 공유 요구가 없다
 * — `lib/globe/store.ts`의 결정 그대로다. 그래서 날짜를 바꾸면 고른 나라는 그대로 남고 패널이 그
 * 나라의 그 날짜로 바뀐다(FR-011 — 지구본과 패널이 함께).
 *
 * ⚠️ `useSearchParams`는 Suspense 경계를 요구한다(AGENTS.md §8). 이 화면은 원래 전부 `"use client"`라
 * 잃을 SSR이 없고, 경계 안에서 파라미터를 읽는 것이 `app/stocks/page.tsx`와 같은 형태다.
 */
export default function NewsPage() {
  return (
    /*
     * fallback은 조회 중과 같은 골격이다(§3 — 로딩 자리는 `Skeleton`). 화면 전체가 파라미터에
     * 매여 있어 자리만 잡아 둔다 — 국가 목록이 서는 자리와 높이를 맞춰, 경계가 풀리는 순간
     * 지구본 아래가 튀지 않게 한다.
     */
    <Suspense
      fallback={
        <div className="-mx-4 -my-6 flex min-h-[70vh] flex-col px-4 py-6" aria-busy="true">
          <span className="sr-only">뉴스 화면을 불러오는 중</span>
          <Skeleton radius="full" className="mt-auto h-8 w-64 self-center" />
        </div>
      }
    >
      <NewsScreen />
    </Suspense>
  );
}

/**
 * 날짜를 URL에서 읽어 화면을 그린다 — 위 §날짜는 URL에 있다.
 */
function NewsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  /*
   * 오늘과 같은 날짜가 실려 왔으면 `null`로 본다 — 그래야 `date=오늘`과 `date` 없음이 같은 캐시 칸을
   * 쓰고, 요청도 1차와 같다. 주소를 고쳐 쓰지는 않는다(들어온 링크를 사용자 몰래 바꾸지 않는다).
   */
  const requested = dateOrNull(params.get("date"));
  const date = requested === todayIsoKst() ? null : requested;

  /**
   * 날짜를 바꾸는 유일한 길(FR-010·FR-012·FR-014). 주소는 `newsHref`가 만들고 화면은 문자열을 잇지
   * 않는다(S29). **`replace`이지 `push`가 아니다** — `◀`를 열 번 누른 사용자가 뒤로 가기를 열 번
   * 눌러야 오던 화면으로 돌아가게 두지 않는다(스크리너의 칩과 같은 판단). 주소창에는 그대로
   * 반영되므로 공유는 된다. `scroll: false`인 것은 같은 화면의 날짜만 갈리는 이동이라서다.
   */
  function go(next: string | null) {
    const normalized = next === todayIsoKst() ? null : next;
    markDateChange();
    router.replace(newsHref(normalized), { scroll: false });
  }

  const globe = useNewsGlobe(date);
  const overlaps = useNewsOverlaps(date);
  // 급증 키워드는 날짜를 받지 않는다 — "최근 7일"은 오늘 기준의 창이다(`useTrendingKeywords`).
  const trending = useTrendingKeywords();
  /*
   * 그 날의 헤드라인 — **기사가 가장 많이 붙은 토픽 3건**이다(005 FR-037).
   *
   * 국가로 좁히지 않으므로 지구본 응답을 기다리지 않고 곧바로 나간다. 예전에는 "토픽이 가장
   * 많은 나라"를 먼저 골라야 해서 `useNewsGlobe`에 매여 있었다.
   */
  const headlines = useNewsHeadlines(3, date);

  /*
   * 미생성 날짜(009 FR-013). 세 응답 중 하나라도 "아직 안 채웠다"고 하면 안내를 세운다 — 지구본이
   * 실패한 날에도 헤드라인이 그 사실을 알 수 있다. 화면의 값은 지우지 않는다: 훅이 직전에 보던
   * 준비된 응답을 그대로 내놓는다(`useKeepPrepared`).
   */
  const notPrepared = [globe, headlines, overlaps].some((q) => q.dayStatus?.prepared === false);

  /*
   * 날짜를 바꾼 뒤 **그 날짜의 답**이 지구본에 그려진 순간을 잰다(009 SC-004 · S32). 임시로 보이는
   * 직전 날짜 값(`isPlaceholderData`)은 아직 답이 아니다. `markDateReady`는 시작 표시가 없으면
   * 아무 일도 하지 않으므로 첫 진입에서는 기록되지 않는다 — 그건 `news:ready`가 잰다.
   */
  const dateAnswered = globe.dayStatus !== undefined && !globe.isPlaceholderData;
  useEffect(() => {
    if (dateAnswered) markDateReady();
  }, [dateAnswered, date]);

  const selected = useGlobeStore((s) => s.selectedCountry);
  const select = useGlobeStore((s) => s.select);
  const grabbing = useGlobeStore((st) => st.grabbing);
  /*
   * 호버 상태에는 <b>나라만 둔다</b>(005 FR-004 · 2026-09-21). 커서 좌표까지 든 툴팁 객체를
   * 여기서 갱신하면 같은 나라 안에서 움직이는 동안 날짜 선택기·지표 카드·개인 열·브리핑 패널까지
   * 뉴스 화면 전체가 다시 그려진다. 좌표는 `GlobeStage`가 소유하고 이 화면은 나라가 바뀔 때만
   * 이름과 토픽 건수를 다시 고른다.
   */
  const [hoveredCode, setHoveredCode] = useState<CountryCode | null>(null);

  const countries = globe.data?.countries ?? [];

  /*
   * 오늘 토픽이 있는 나라를 지구본에 알린다(2026-09-15). 엔진은 건수를 모르므로 화면이
   * 나른다. **키로 비교한다** — `countries`는 매 렌더 새 배열이라 그대로 의존성에 넣으면
   * 효과가 끝없이 돈다.
   */
  const setTopicCountries = useGlobeStore((s) => s.setTopicCountries);
  const topicKey = countries
    .filter((c) => (c.topicCount ?? 0) > 0)
    .map((c) => c.code)
    .join(",");
  useEffect(() => {
    setTopicCountries(topicKey === "" ? [] : (topicKey.split(",") as CountryCode[]));
  }, [topicKey, setTopicCountries]);
  const hoveredCountry = hoveredCode ? countries.find((c) => c.code === hoveredCode) : undefined;
  const selectedCountry = countries.find((c) => c.code === selected) ?? null;

  /*
   * **데이터가 없는 카드는 통째로 숨긴다**(005 FR-026 · T077).
   * `AreaState`의 `empty`를 쓰지 않는 것이 의도다 — 그건 "이 영역은 비었습니다"를 그리는데,
   * 여기서 요구되는 것은 **자리 자체를 없애는 것**이다. `0건` 카드가 남으면 첫 화면이
   * 빈 상자로 채워지고 지구본이 그만큼 밀린다.
   *
   * 로딩 중에도 그리지 않는다. 스켈레톤 카드 셋이 떴다가 사라지면 화면이 덜컹인다 —
   * 이 카드들은 지구본을 읽는 보조 장치라 늦게 나타나도 손해가 없다.
   *
   * **우측 개인 열만 예외다**(005 FR-026) — 그릴 데이터가 없어도 안내 카드로 폭을 유지한다.
   * 그 열이 사라지면 지구본이 중앙에서 벗어난다.
   */
  const industries = globe.data?.industries ?? [];
  const overlapItems = overlaps.data?.items ?? [];
  const keywords = trending.data ?? [];
  const headlineItems = headlines.data?.items ?? [];
  const hasIndicators =
    headlineItems.length > 0 ||
    industries.length > 0 ||
    overlapItems.length > 0 ||
    keywords.length > 0;

  /*
   * 스켈레톤이 물러난 순간을 잰다(S15P21E103-226). **네 조회가 다 끝난 순간이 아니라 첫 카드가
   * 그려진 순간이다** — 바로 아래 `IndicatorSkeleton`이 자리를 내주는 조건이 이 값이고,
   * 사용자가 "빈 화면이 끝났다"고 느끼는 시점도 거기다.
   *
   * 오늘 토픽이 하나도 없으면 넷 다 비어 영영 참이 되지 않는다. 그때는 기록하지 않는 것이
   * 맞다 — 그릴 것이 없어서 안 그린 시간을 느린 것으로 셀 수는 없다.
   */
  useEffect(() => {
    if (hasIndicators) markScreenReady(SCREEN_ENTRY.news);
  }, [hasIndicators]);

  /*
   * **네 조회가 도착하기 전에도 지표 열의 자리를 지킨다**(`AGENTS.md §3` — 로딩은
   * `Skeleton`이고 `빈 화면`이 아니다).
   *
   * 이 값이 없던 동안 `hasIndicators`만으로 열을 그렸는데, 도착 전에는 그것이 거짓이라
   * **flex 줄에 자식이 개인 열 하나뿐**이었다. `justify-between`은 자식이 하나면 그것을
   * 시작 쪽에 붙이므로 개인 열이 좌상단에 있다가, 조회가 도착하는 순간 지표 열이 생기며
   * 오른쪽으로 튀었다 — 사용자에게는 화면이 새로고침된 것으로 보였다(2026-09-09 보고).
   *
   * **다 비어서 안 그리는 것과는 갈라야 한다.** 오늘 토픽이 없어 넷 다 빈 경우에는 열이
   * 아예 서지 않고, 그때는 튀는 일도 없다 — 처음부터 끝까지 한 자리에 있으므로.
   */
  const indicatorsPending =
    headlines.isPending || globe.isPending || overlaps.isPending || trending.isPending;

  /*
   * 나라를 고르면 **우측 열의 내용이 바뀐다**(2026-09-15 오너 요청).
   *
   * <p>2026-09-03~09-14에는 나라를 고르면 좌우 카드를 자리까지 비우고 지구본과 패널만 남겼다
   * (005 FR-031). 그러면 같은 화면인데 고르기 전후로 구조가 통째로 바뀌어, 닫고 나서야 원래
   * 무엇이 있었는지 알 수 있었다. 이제 **좌측 지표 열은 그대로 두고** 우측만 그 나라의 오늘로
   * 바꾼다 — 지갑·랭킹 자리에 산업 분포와 뉴스 카드가 들어온다.
   *
   * <p>`focused`가 아직 쓰이는 곳은 요약 줄(나라를 고르면 그 나라 머리글이 대신한다)과
   * 국가 목록의 좌우 정렬뿐이다.
   *
   * **국가 폴백 목록은 비우지 않는다.** 지구본에는 키보드 조작이 없으므로 그 목록이 나라를
   * 바꾸는 유일한 키보드 경로다(005 FR-007 · 005 FR-007). 패널이 열린 동안 그것을 없애면,
   * 마우스 사용자는 지구본을 눌러 나라를 바꿀 수 있는데 키보드 사용자는 패널을 닫아야만 바꿀
   * 수 있는 비대칭이 생긴다. FR-007이 막으려는 것이 바로 그 상황이다. 목록은 지구본에 딸린
   * 조작이라 "나머지 카드나 버튼"이 아니라 지구본 쪽에 묶는다.
   */
  const focused = selected !== null;
  // 레일 폭은 접힘·펼침으로 둘이다. 손으로 적으면 펼칠 때 이 목록이 레일 밑으로 들어간다.
  const rail = useSideNavStore((s) => s.open) ? RAIL.open : RAIL.closed;

  return (
    /*
     * 누르고 있는 동안 **콘텐츠만 반투명해진다**(005 FR-032).
     *
     * 지구본 캔버스는 이 트리 밖(배경 슬롯)에 있으므로 여기에 `opacity`를 걸어도 지구본은
     * 그대로다. 그래서 카드마다 따로 손볼 것이 없다 — 이 한 줄이 "지구본만 남는다"를 만든다.
     */
    <div
      className={
        // `pointer-events-none`이 핵심이다. `GlobeStage`의 조작 판은 `-z-10`이라 흐름 안의
        // 블록보다 **아래에** 그려지고, 히트 테스트는 그리는 순서를 따른다 — 배경만 칠하는
        // 이 상자도 판보다 위라서 포인터를 통째로 먹었다. 그래서 지구본이 안 돌아갔다.
        // 화면을 덮는 상자는 투명하게 두고 **실제로 보이는 부분만 되살린다**(`AGENTS.md §7`).
        "pointer-events-none -mx-4 -my-6 flex min-h-[70vh] flex-col gap-6 px-4 py-6 transition-opacity duration-150 " +
        (grabbing ? "opacity-30" : "opacity-100")
      }
    >
      {/* 조작을 받는 투명한 판. 뷰포트를 덮고 흐름 안의 콘텐츠 아래에 깔린다. */}
      <GlobeStage
        onPick={pickFromGlobe}
        onHoverChange={setHoveredCode}
        tooltip={
          hoveredCountry
            ? (clientX, clientY) => (
                <CountryTooltip
                  code={hoveredCountry.code}
                  name={hoveredCountry.name}
                  // 조회에 실패하면 지구본은 그대로 있고 **건수만 `—`** 가 된다.
                  topicCount={globe.isError ? null : (hoveredCountry.topicCount ?? null)}
                  clientX={clientX}
                  clientY={clientY}
                />
              )
            : undefined
        }
      />

      {/*
        ⚠️ **오늘의 집계는 여기 없다**(2026-09-15 오너 요청). `오늘 토픽 24건 · 5개국 · 6업종`이
        이 자리에 있었는데, 같은 숫자가 우측 열의 카드에도 서면서 한 화면이 같은 말을 두 번
        하게 됐다. 숫자는 카드가 갖는다.

        남은 것은 **오늘 볼 것이 하나도 없을 때의 안내** 하나다 — 그때는 우측 카드도 그릴 것이
        없어 조용해지므로, 이 줄마저 없으면 화면이 고장과 구분되지 않는다.

        표면은 그 컴포넌트가 자기 안에 갖는다 — 여기서 씌우면 오늘 볼 것이 있는 날에 빈
        유리 알약만 남는다.

        **날짜 선택기가 그 위에 선다**(009 FR-009). 나라를 골라도 남는다: 날짜를 바꾸면 지구본과
        패널이 **함께** 바뀌어야 하므로(FR-011) 패널이 열린 동안 치우면 그 조작을 잃는다.

        ⚠️ **자리가 가운데에서 좌측 상단으로 옮겨졌다**(2026-09-17 오너 요청). 선택기가 달력이
        되면서 높이가 한 줄에서 한 판으로 늘었고, 가운데에 두면 **지구본을 정면으로 가린다** —
        이 화면의 1급은 지구본이다(005 FR-027). 왼쪽은 이미 지표 열이 서는 쪽이라 같은 열의
        맨 위가 되고, 지구본은 가운데를 그대로 쓴다.

        ⚠️ **미생성 안내를 여기서 걷었다**(2026-09-17 오너 요청). `이 시기는 아직 준비되지
        않았습니다`가 선택기 아래 알약으로 섰는데, 그 말을 **헤드라인 카드가 직접 하도록**
        옮겼다(`TodayHeadlineCard`의 `NO_NEWS_FOR_DATE_MESSAGE`). 없는 것이 뉴스이므로 뉴스를
        보여 주는 자리가 그 사실을 말한다.

        **빈 날 안내는 남는다** — 그쪽은 "볼 것이 없다"가 아니라 **이 화면을 어떻게 쓰는가**를
        말하는 줄이라 대신할 카드가 없다(`EmptyDayNotice`).
      */}
      <div className="flex flex-col items-start gap-2 self-start">
        <DatePicker date={date} onChange={go} />
        {!notPrepared && globe.data && !focused && <EmptyDayNotice globe={globe.data} />}
      </div>

      {/*
        좌 지표 · 우 개인 정보. **가운데는 비운다** — 지구본이 그 자리를 배경으로 채운다
        (005 FR-028). 예전에는 620px 지구본이 흐름 안의 가운데 열이었는데, 이제 캔버스가
        배경 슬롯을 떠나지 않으므로 열이 둘이고 `justify-between`으로 양끝에 붙는다.

        **3열은 `xl`(1280)부터 켠다.** `lg`(1024)에서는 좌우 300 + 지구본 620 + 간격 48 = 1268이
        필요한데 쓸 수 있는 폭이 928이라 319px이 넘쳐 가로 스크롤이 생겼다(001 FR-034).

        세로 스택 순서는 `order-*`가 정한다(005 FR-030): 개인 → 지표.
        비로그인 안내만 맨 뒤로 가고, 그 판단은 `PersonalColumn`이 자기 안에서 한다.
      */}
      <div className="flex w-full flex-col items-center gap-6 xl:flex-row xl:items-start xl:justify-between">
        {/*
          `notPrepared`가 조건에 함께 있는 이유: 주소로 미생성 날짜에 바로 들어오면 지킬 직전
          날짜가 없어 네 조회가 모두 비고, 그러면 열이 서지 않아 **없다는 말을 할 자리도
          사라진다**(2026-09-17).
        */}
        {(hasIndicators || indicatorsPending || notPrepared) && !focused && (
          <div
            /*
              카드 사이가 8px이다(2026-09-15 오너 요청 — *"카드가 각각 독립적으로 둥둥 떠
              보이지 않게 연결감 강화"*). 16px에서는 유리 카드 넷이 지구본 위에 따로 떠 있는
              판때기로 보였다. 간격을 반으로 줄이면 넷이 **하나의 열**로 읽히고, 그래야 이
              자리가 "오늘을 집계로 읽는 곳"이라는 역할을 갖는다. 붙여서 없애지는 않는다 —
              카드의 경계가 사라지면 어디까지가 한 지표인지 알 수 없다.
            */
            className={
              "pointer-events-auto order-3 flex w-full flex-col gap-2 xl:order-1 xl:w-auto xl:max-w-[360px] xl:flex-1 " +
              // 아직 골격뿐이면 큰 화면에서만 선다 — 이유는 `IndicatorSkeleton`에 있다.
              (hasIndicators ? "" : "hidden xl:flex")
            }
          >
            {/*
              헤드라인이 맨 위다. 나머지 셋은 오늘을 **집계로** 읽는 장치이고 이것만 오늘
              무슨 일이 있었는지를 말로 한다 — 읽는 순서가 그래야 카드 셋이 이유를 갖는다.
            */}
            {/* 한 장도 도착하지 않았으면 골격이 자리를 든다. 첫 카드가 오면 물러난다. */}
            {!hasIndicators && !notPrepared && <IndicatorSkeleton />}
            {/*
              **미생성 날짜에는 빈 배열을 넘긴다.** 훅이 직전에 보던 날짜의 헤드라인을 그대로
              내놓으므로(`useKeepPrepared`), 그대로 그리면 고른 날짜의 뉴스인 것처럼 보인다.
              카드는 빈 배열을 "이 날짜에는 뉴스가 없다"로 읽고 그 말을 대신 그린다.
            */}
            {(headlineItems.length > 0 || notPrepared) && (
              <TodayHeadlineCard items={notPrepared ? [] : headlineItems} />
            )}
            {/*
              키워드가 헤드라인 바로 아래다(2026-09-08 오너 결정). 둘은 **오늘 무슨 말이
              오갔나**를 말하고, 아래 둘은 **그것이 어디로 이어지나**(업종·종목)를 말한다 —
              성격이 같은 것끼리 붙어 있어야 위에서 아래로 한 번에 읽힌다.
            */}
            {/*
              ⚠️ **키워드에는 `notPrepared`가 붙지 않는다.** `최근 7일 급증 키워드`는 고른 날짜를
              받지 않는 조회라(006 소유 · `useTrendingKeywords`에 `date` 인자가 없다) 어느 날을
              보고 있든 같은 값이다. 여기에 조건을 달면 **맞는 값을 숨기게 된다.**
            */}
            {keywords.length > 0 && <TrendingKeywordCard keywords={keywords} />}
            {/*
              **아래 둘은 미생성 날짜에서 감춘다**(2026-09-17 오너 요청). 둘 다 날짜를 받는
              조회이고 훅이 직전 날짜 값을 그대로 내놓으므로(`useKeepPrepared`), 그리면 헤드라인
              카드가 "이 날짜에는 뉴스가 없다"고 말하는 옆에서 **그 날짜의 집계인 척하는 막대와
              배수**가 선다. 한 열이 같은 날짜에 대해 서로 다른 말을 하게 된다.
            */}
            {!notPrepared && industries.length > 0 && (
              <IndustryStatCard industries={industries} />
            )}
            {!notPrepared && overlapItems.length > 0 && <OverlapCard items={overlapItems} />}
          </div>
        )}

        {/*
          우측은 **맥락에 따라 내용이 바뀌는 한 자리**다(2026-09-15). 나라를 고르면 그 나라의
          오늘이, 아니면 내 지갑과 랭킹이 온다. 자리와 폭이 같으므로 전환에 레이아웃이 튀지 않는다.

          `BriefingPanel`은 `xl` 미만에서 스스로 `fixed`가 되어 이 흐름에서 빠진다 — 좁은 화면에는
          열을 둘 자리가 없고, 그때는 덮는 패널이 맞다.
        */}
        {focused ? (
          <BriefingPanel country={selectedCountry} date={date} onClose={() => select(null, null)} />
        ) : (
          <PersonalColumn />
        )}
      </div>

      {/*
        국가 목록은 **조건 없이 항상 있다**(005 FR-007). 지구본이 실패했을 때만 띄우면
        키보드 사용자는 영영 못 쓴다 — 캔버스는 정상이고 실패한 적이 없기 때문이다.
        지구본이 배경으로 내려가면서 이 목록이 지구본을 조작하는 **유일한 눈에 보이는 장치**가
        되었으므로, 화면 아래쪽 가운데에 둔다.

        **높이는 선택 여부와 무관하게 같다**(005 FR-007). 예전에는 고르기 전에는 흐름 안의
        맨 아래, 고른 뒤에는 `bottom-6`이라 y가 튀었다. 이제 `sm:` 이상에서 **항상 `bottom-6`에
        고정**하고 **x만 바뀐다** — 고르기 전에는 콘텐츠 중앙, 고른 뒤에는 좌측이다.
        우측은 패널이 차지하므로 남는 자리가 좌측이고, 왼쪽 값은 내비 폭 + 콘텐츠 여백
        16px이라 본문의 왼쪽 끝과 같은 선이다.

        `sm:` 미만에서는 흐름 안에 둔다 — 그 폭에서 패널은 하단 시트라 고정해 두면 시트와
        탭 바 사이에 끼인다.

        **표면은 항상 갖는다**(005 FR-028). 지구본이 뷰포트를 채우므로 이 칩들은 늘 지형 위에
        얹힌다. `glass`는 뒤를 흐려 주므로 지구본이 무엇이든 그 위 글자가 일정한 배경을 얻는다.
      */}
      <div
        data-tour="countries"
        className={
          "glass pointer-events-auto mt-auto w-fit self-center rounded-full px-2 py-1.5 " +
          "sm:fixed sm:bottom-6 sm:z-30 sm:mt-0 sm:self-auto sm:transition-[left] " +
          RAIL_SHIFT +
          " " +
          // `inset-x-0`은 `left`도 함께 써서 `left-*`와 다투므로 좌우를 따로 준다.
          (focused ? rail.contentLeft : `${rail.inset} sm:right-0 sm:mx-auto`)
        }
      >
        <AreaState
          isPending={globe.isPending}
          error={globe.error}
          hasData={globe.data !== undefined}
          onRetry={() => void globe.refetch()}
          skeleton={<Skeleton radius="full" className="h-8 w-64" />}
        >
          <CountryFallbackList
            countries={countries}
            selected={selected}
            onSelect={pickFromList}
          />
        </AreaState>
      </div>

    </div>
  );

  /**
   * 폴백 목록에서 고를 때도 지구본이 그 나라로 돈다(FR-006·007).
   * 중심 좌표는 지형에서 오므로 아직 로드 전이면 회전 없이 패널만 연다 —
   * 목록으로 고르는 사람에게 지형 로딩을 기다리게 하지 않는다.
   */
  function pickFromList(code: CountryCode) {
    const found = getEngine()?.geo?.countries.find((c) => c.code === code);
    pickFromGlobe(code, found?.centroid ?? null);
  }

  /** 지구본·목록 어느 쪽으로 골라도 같은 지점에서 계측이 시작된다(SC-001). */
  function pickFromGlobe(code: CountryCode, centroid: [number, number] | null) {
    markPanelClick();
    select(code, centroid);
  }
}

/**
 * 지표 열이 아직 비어 있는 동안의 골격 (`AGENTS.md §3` — 로딩은 `Skeleton`이다).
 *
 * <p><b>카드 넷을 다 그리지 않는다.</b> 열의 자리를 잡는 것은 폭이고(`xl:flex-1`), 높이까지
 * 실제와 맞추려 들면 도착한 카드 수에 따라 골격이 남거나 모자라 보인다. 두 장이면 "여기에
 * 무언가 온다"가 읽히고, 첫 카드가 도착하는 순간 물러난다.
 *
 * <p><b>`sr-only`는 첫 장에만 둔다.</b> 장마다 붙이면 보조 기술이 같은 말을 두 번 읽는다.
 *
 * <p><b>`xl` 미만에서는 이 열을 세우지 않는다</b>(감싸는 쪽의 `hidden xl:flex`).
 * `PersonalColumn`이 <b>지표 카드에 골격을 두지 않기로</b> 적어 둔 이유가 좁은 폭에 있다 —
 * 그 폭은 열이 아니라 세로 스택이라 상자가 생기고 사라지며 지구본이 덜컹인다. 그리고
 * <b>고치려던 증상 자체가 `xl`에서만 생긴다</b>: 좌우로 튀는 것은 `xl:flex-row`와
 * `justify-between`이 만드는 것이고, 그 아래는 `flex-col`이라 튈 방향이 없다.
 * 같은 주석이 "데스크톱은 열 위치가 고정이라 덜컹임이 없으므로 골격을 둔다"고 이미
 * 갈라 두었고, 이 선이 그 선이다.
 */
function IndicatorSkeleton() {
  return (
    <>
      {[0, 1].map((i) => (
        <Surface key={i} aria-busy="true" className="flex flex-col gap-3">
          {i === 0 && <span className="sr-only">오늘 요약을 불러오는 중</span>}
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-16" />
        </Surface>
      ))}
    </>
  );
}
