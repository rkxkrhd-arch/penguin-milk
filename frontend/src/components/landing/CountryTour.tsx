"use client";

import { useEffect, useState } from "react";
import { COUNTRY_ORDER, type CountryCode } from "@/api/news";
import { countryFlag, countryLabel } from "@/lib/country";
import { loadGlobeGeo } from "@/lib/globe/geo";
import { useGlobeStore } from "@/lib/globe/store";
import { useNewsGlobe } from "@/lib/news";
import { COUNTRY_SECTION } from "./copy";
import { COUNTRY_PAGE_ID } from "./landingPages";
import { LandingSection, SectionLead } from "./LandingSection";
import { prefersReducedMotion } from "./motion";
import { useCountUp } from "./useCountUp";
import { useOnScreen } from "./useReveal";

/**
 * 나라 칸 — **지구본이 왼쪽으로 비키고, 그 바로 오른쪽에서 나라를 고른다** (010 FR-004·017).
 *
 * <h2>★ 다섯 칸이 한 칸이 되었다 (2026-09-09 오너 요청 ⑲)</h2>
 * <p>그전에는 나라마다 칸이 하나씩이었고 <b>스크롤이 나라를 바꿨다.</b> 열 칸 중 다섯이 나라라
 * 인디케이터의 점 절반이 같은 종류였고, 다음 이야기로 가려면 다섯 번을 내려야 했다 —
 * <b>단계가 너무 깊다</b>는 판단이다. 그래서 <b>칸은 하나이고 나라를 고르는 일은 목록이 받는다.</b>
 * `/news`의 `CountryFallbackList`가 이미 같은 방식이므로 두 화면의 조작이 같다.
 *
 * <p><b>목록은 진짜 `button`이다.</b> `div` + `onClick`은 Tab으로 닿지 않고 Enter로 눌리지
 * 않는다. 고른 상태는 색과 크기 말고 <b>`aria-pressed`로도</b> 알린다 — 화면을 다시 그리는
 * 토글이므로 `aria-current`(내비)나 `role="tab"`(패널 짝이 필요하다)이 아니다
 * (`AGENTS.md §6` · `ui/Chip`의 판단과 같다).
 *
 * <h2>★ 2026-09-11 오너 요청 ㉕ — 지구본은 왼쪽, 목록은 그 옆</h2>
 * <p>*"2번 슬라이드 내려오면 지구본이 좌측으로 가고 지구본 바로 우측에 오늘의 토픽 레이블이 있는 국가
 * 선택하는 컨테이너 배치해 달라. 원래 우측에 있던 국가별 오늘의 토픽을 보여주는 건 제거. 선택된 국가는
 * scale 200%, 그 버튼 우측에 토픽 개수. 지구본은 2번 슬라이드에만 좌측으로 배치되고 다른 슬라이드에서는
 * 동일하게 중앙으로."* 같은 날 앞선 요청 ㉔(왼쪽 열을 가장자리로, 오른쪽 박스를 유리로)는 이 요청으로
 * 대체됐다 — 겹침을 피하는 방법이 <b>글자를 옮기는 것</b>에서 <b>지구본을 옮기는 것</b>으로 바뀌었다.
 *
 * <p><b>지구본을 옮기는 것은 엔진이다.</b> 이 칸이 화면에 있는 동안 `setGlobeAside(true)`를 켜고, 엔진이
 * 브리핑 패널이 열릴 때와 같은 장치(`asideInset` → `fitProjection`의 `insetRight`)로 오른쪽에
 * `ASIDE_INSET_PX`(400px)를 비우고 남는 영역의 중앙에 지구본을 놓는다(005 FR-033과 같은 기하). 매 프레임
 * 0.6초 커브로 다가가므로 칸을 넘길 때 미끄러져 간다. <b>반지름은 그대로다</b> — `min(남는 폭, 높이)`가
 * 여전히 높이인 폭(1280×800 · 1366×768 · 1440×900 · 1536×864 · 1920×1080)에서는 크기가 바뀌지 않는다.
 * 칸을 떠나면 끄고 `leaveStage`도 되돌린다 — 남기면 다른 화면의 지구본이 왼쪽에 굳는다
 * (`HeroGlobeSink`와 같은 형태다).
 *
 * <p><b>목록은 지구본 바로 오른쪽에 `absolute`로 선다</b>(`lg`부터). 왼쪽 끝은 지구본의 오른쪽 끝 +
 * 2rem이고, 그 값은 엔진과 같은 식이다 — 중심 `(100vw − 400px)/2`에 반지름 `0.43 × min(100vw − 400px,
 * 100svh)`(`GLOBE_FILL / 2`)를 더한다. 세로는 칸의 가운데(= 지구본의 중심)다. 기준은 `LandingSection`의
 * `<section>`(`relative`)이고, 프레임은 스크림이 없어 포지션드가 아니므로 그 사이에 끼지 않는다.
 * ⚠️ <b>`400px`·`0.43`은 엔진의 `ASIDE_INSET_PX`·`GLOBE_FILL`과 같은 수여야 한다</b> — Tailwind
 * 클래스는 리터럴이라 상수를 못 쓰고, `LandingPage.test`가 두 수가 클래스에 들어 있는지 대조한다.
 * 1440×900에서 지구본은 135~905px, 목록은 937px에서 시작해 인디케이터 자리(1280) 앞에서 끝난다.
 * `lg` 미만에서는 비키지 않고(`asideInset`이 0) 목록이 프레임 안에서 지구본 아래로 쌓인다.
 *
 * <p><b>오른쪽 박스는 없다.</b> 어느 나라인지는 목록의 눌린 버튼이 이미 말하고, 건수는 그 버튼
 * 오른쪽에 붙는다(`TopicCount`). 눌린 버튼은 `text-base`에서 `text-3xl`로 커진다 — "scale 200%"를
 * 글자 사다리로 옮긴 값이다(16px → 30px). `transform: scale`은 배치를 바꾸지 않아 커진 줄이 위아래
 * 줄을 덮으므로 쓰지 않는다. 칸의 제목(`aria-labelledby`)은 `오늘의 토픽`이다 — 2026-09-09~11에는
 * 박스의 나라 이름이 제목이었다.
 *
 * <h2>지구본</h2>
 * <p><b>`select()`가 아니라 `spotlight()`를 쓴다.</b> `selectedCountry`가 차면 엔진이 브리핑
 * 패널 자리를 만들어 지구본을 460px 왼쪽으로 밀고 크기를 100%로 키운다(005 FR-033·035). 랜딩에
 * 필요한 것은 회전과 강조, 그리고 위의 `asideInset`이다 — 크기는 그대로 있어야 한다.
 *
 * <p><b>이 칸을 벗어나면 비추기를 끝낸다.</b> 남기면 다음 화면에서 지구본이 멈춘 채로 굳는다 —
 * `spotlight`가 자전을 멈추기 때문이다(`shouldAutoSpin`).
 *
 * <p><b>건수는 실제 값이다</b>(FR-008). 조회에 실패하면 지구본은 그대로 돌아가고
 * <b>건수만 `—`</b>가 된다(005와 같은 처리 · `AGENTS.md §3`).
 *
 * <h2>★ 2026-09-11 오너 요청 ㉖ — 3초마다 다음 나라로 넘어간다</h2>
 * <p>*"3초마다 선택된 국가가 다음으로 넘어가도록 만들어 달라."* 목록이 스스로 돌아 다섯 나라를
 * 차례로 보인다. 요청 ⑲로 <b>스크롤이 하던 일을 클릭이 받았는데</b>, 그 자동 재생을 시간이 다시
 * 맡는 셈이다 — 다만 클릭은 남아 있고, 누르면 그 자리에서 <b>멈춘다.</b>
 *
 * <p><b>누르면 멈추는 것이 이 연출의 조건이다.</b> 고른 나라를 3초 뒤에 빼앗으면 목록이 조작을
 * 받는 자리라는 사실 자체가 무너진다. 그리고 <b>자동으로 바뀌는 내용에는 멈출 수단이 있어야
 * 한다</b>(WCAG 2.2.2) — 이 화면에서 그 수단이 목록을 누르는 것이다. 한 번 멈추면 이 방문 동안
 * 다시 돌지 않는다. 시간이 지나 되돌아 도는 방식은 <b>같은 빼앗김을 늦출 뿐</b>이다.
 *
 * <p><b>키보드로 목록 안에 있는 동안에도 멈춘다</b>(`held`). Tab으로 훑는 사이에 고른 나라가
 * 바뀌면 지금 어느 줄에 있는지가 흐려진다. 포커스가 목록 밖으로 나가면 다시 돈다 — 누른 것이
 * 아니므로 되돌아온다. 목록 안에서 버튼끼리 옮겨 가는 것은 나가는 것으로 세지 않는다
 * (`relatedTarget`).
 *
 * <p><b>동작 줄이기에서는 돌지 않는다</b>(FR-007 · `motion.ts`). 첫 나라가 선택된 채로 서고,
 * 나라를 보려면 누른다. 이 칸에서 연출을 끄는 것은 최종 상태를 바로 보이는 것이 아니라
 * <b>움직임을 멈추는 것</b>이다 — 자동 전환에는 "최종 상태"가 없다.
 *
 * <p>⚠️ <b>줄 높이를 고정한다</b>(`min-h-12`). 고른 줄만 `text-3xl`이라 선택이 옮겨 갈 때마다
 * 줄 높이가 달라지는데, 3초마다 그러면 <b>목록 전체가 출렁인다.</b> 모든 줄을 가장 큰 줄의
 * 높이로 두면 <b>강조만 위아래로 옮겨 간다.</b> 누르는 자리가 넓어지는 것은 덤이다.
 *
 * <p>칸의 껍데기는 `LandingSection`이다. <b>스크림은 없다</b> — 이 칸이 소개하려는 대상이
 * 지구본이라, 지구본을 옅게 가리는 층을 두면 주어를 가리는 셈이다. 목록이 밤 위에 표면 없이
 * 서므로 글자는 밤의 사다리다(`night-ink`).
 */

/**
 * 다음 나라로 넘어가는 간격 (2026-09-11 오너 요청 ㉖).
 *
 * 지구본의 정면 회전이 약 0.6초, 건수 세기가 0.9초다(`useCountUp`) — 3초는 그 둘이 끝나고 읽을
 * 틈이 남는 값이다. 줄이면 회전이 끝나기 전에 다음 나라가 오고, 다섯 나라를 한 바퀴 도는 데
 * 15초라 칸에 머무는 동안 전부 볼 수 있다.
 */
export const AUTO_ADVANCE_MS = 3_000;
export function CountryTour() {
  const globe = useNewsGlobe();
  const spotlight = useGlobeStore((s) => s.spotlight);
  const setGlobeAside = useGlobeStore((s) => s.setGlobeAside);

  /**
   * 고른 나라. **첫 나라가 기본값이다** — `null`로 두면 이 칸이 화면에 들어온 순간 아무 나라도
   * 크지 않고 지구본도 아무 곳을 보지 않는다. 목록의 순서는 `COUNTRY_ORDER`가 정한다.
   */
  const [picked, setPicked] = useState<CountryCode>(COUNTRY_ORDER[0]);

  /** 사용자가 나라를 눌렀는가. 한 번 참이 되면 자동 전환은 이 방문 동안 다시 돌지 않는다. */
  const [manual, setManual] = useState(false);
  /** 포커스가 목록 안에 있는가. 있는 동안만 멈추고, 나가면 다시 돈다. */
  const [held, setHeld] = useState(false);

  /*
   * 이 칸이 화면에 있는가. 절반(0.5)을 기준으로 두어 다음 칸으로 넘어가는 순간 비추기와
   * 비킴이 함께 풀린다. 관찰 대상은 `LandingSection`의 `<section>`이다(`ref`).
   */
  const { ref, onScreen } = useOnScreen<HTMLElement>({ threshold: 0.5 });

  /*
   * 지형에서 중심 좌표를 얻어 고른 나라를 정면으로 돌린다.
   *
   * **`loadGlobeGeo()`를 다시 부르는 것이 낭비가 아니다** — 그 함수가 프로미스를 캐시하므로
   * 엔진이 이미 받아 둔 105KB를 두 번 내려받지 않는다. 엔진의 `geo` 필드를 직접 읽으면
   * 아직 도착하지 않은 순간에 `null`이고, 도착을 알려 주는 신호가 없어 영영 회전하지 않는다.
   *
   * **좌표가 없으면 비추지 않는다.** `spotlight`는 자전을 멈추므로(`shouldAutoSpin`), 회전
   * 목표 없이 나라만 넣으면 지구본이 그 자리에 굳는다. 지형이 오기 전에는 도는 편이 낫다.
   */
  useEffect(() => {
    if (!onScreen) {
      spotlight(null);
      return;
    }

    let cancelled = false;

    loadGlobeGeo()
      .then((geo) => {
        if (cancelled) return;
        const centroid = geo.countries.find((c) => c.code === picked)?.centroid;
        if (centroid) spotlight(picked, centroid);
      })
      .catch(() => {
        // 지형을 못 받아도 배경은 계속 돈다. 랜딩에 조회 실패 안내를 세우지 않는다 —
        // 이 칸의 본문은 목록에 적힌 건수이고 지구본은 그것을 거드는 그림이다.
      });

    return () => {
      cancelled = true;
    };
  }, [onScreen, picked, spotlight]);

  /*
   * 3초마다 다음 나라로 넘어간다(2026-09-11 요청 ㉖ · 위 문단).
   *
   * **다음 나라는 갱신 함수 안에서 고른다.** `picked`를 의존성에 넣으면 나라가 바뀔 때마다
   * 타이머가 새로 서서 **누른 직후 남은 시간이 3초로 되돌아간다** — 리듬이 클릭에 흔들린다.
   * 목록의 순서는 `COUNTRY_ORDER`가 정하고 마지막에서 첫 나라로 돌아온다.
   *
   * `setInterval` 하나를 쓴다 — `useSequence`와 같은 이유다(항목마다 타이머를 걸면 지울 것이
   * 늘고 하나를 빠뜨리면 사라진 컴포넌트에 `setState`가 날아간다).
   */
  useEffect(() => {
    if (!onScreen || manual || held || prefersReducedMotion()) return;

    const timer = setInterval(() => {
      setPicked((prev) => COUNTRY_ORDER[(COUNTRY_ORDER.indexOf(prev) + 1) % COUNTRY_ORDER.length]);
    }, AUTO_ADVANCE_MS);

    return () => clearInterval(timer);
  }, [onScreen, manual, held]);

  /** 칸에 있는 동안 지구본을 왼쪽으로 비킨다. 떠나면 되돌린다 — `HeroGlobeSink`와 같은 형태다. */
  useEffect(() => {
    setGlobeAside(onScreen);
    return () => setGlobeAside(false);
  }, [onScreen, setGlobeAside]);

  /** 칸을 떠나면 비추기를 끝낸다 — 남기면 다음 화면에서 지구본이 멈춘 채로 굳는다. */
  useEffect(() => () => spotlight(null), [spotlight]);

  /*
   * ★ **오늘 토픽이 있는 나라를 지구본에 알린다** (2026-09-17 오너 보고 — *"랜딩 페이지에는
   * 국기가 연하게 보이던데"*).
   *
   * <p>이 목록이 비어 있으면 `render.ts`의 `countryFillAlpha`가 다섯 나라를 모두 18%로
   * 떨어뜨린다. 그 값은 <b>"열람 대상이지만 오늘 볼 것이 없다"</b>는 뜻인데, 랜딩은 이 줄이
   * 없어서 <b>토픽이 있는 날에도 전부 그 상태로 그려지고 있었다.</b> 국기를 얹기 전에는 옅은
   * 국가색이라 티가 덜 났고, 국기가 들어오면서 흐린 얼룩으로 드러났다.
   *
   * <p><b>그래서 FR-004의 "그 나라만 밝힌다"도 함께 죽어 있었다.</b> 비추는 나라는
   * `countryPaint`가 100%를 주는데 `countryFillAlpha`가 토픽이 없다는 이유로 18%로 덮었다.
   * 다섯이 같은 세기라 목록에서 나라를 넘겨도 지구본은 가만히 있었다.
   *
   * <p><b>뉴스 화면과 같은 방식이다</b>(`app/news/page.tsx`). 엔진은 건수를 모르므로 화면이
   * 나르고, <b>키로 비교한다</b> — `countries`는 매 렌더 새 배열이라 그대로 의존성에 넣으면
   * 효과가 끝없이 돈다.
   *
   * <p><b>떠날 때 비운다.</b> `spotlight(null)`과 같은 이유다. 남겨 두면 뉴스 화면이 자기 값을
   * 넣기 전 한 프레임 동안 랜딩의 목록으로 그려진다.
   */
  const setTopicCountries = useGlobeStore((s) => s.setTopicCountries);
  const topicKey = (globe.data?.countries ?? [])
    .filter((c) => (c.topicCount ?? 0) > 0)
    .map((c) => c.code)
    .join(",");
  useEffect(() => {
    setTopicCountries(topicKey === "" ? [] : (topicKey.split(",") as CountryCode[]));
    return () => setTopicCountries([]);
  }, [topicKey, setTopicCountries]);

  const country = globe.data?.countries.find((c) => c.code === picked);
  /* 조회 실패는 `—`다. `0`으로 채우면 "오늘 뉴스가 없다"는 거짓말이 된다. */
  const topicCount = globe.isError ? null : (country?.topicCount ?? null);

  return (
    <LandingSection id={COUNTRY_PAGE_ID} ref={ref}>
      {/*
        **지구본 바로 오른쪽에 선다**(`lg`부터 `absolute`). 왼쪽 끝은 엔진이 지구본을 놓는 식과 같다 —
        오른쪽에 400px을 비운 영역의 중앙 `(100vw − 400px)/2`에 반지름 `0.43 × min(100vw − 400px, 100svh)`
        를 더하고 2rem을 띈다. 세로는 칸(= 지구본)의 가운데다. 위 문단의 ⚠️ — 두 수는 엔진 상수와 같아야
        한다. 폭은 22rem으로 묶는다 — 설명이 한 줄로 길어지지 않게.

        `lg` 미만에서는 보통 흐름이다 — 그 폭에서는 지구본이 비키지 않으므로(`asideInset`) 목록이
        프레임 안에 그대로 선다.
      */}
      <div className="flex flex-col gap-4 lg:absolute lg:top-1/2 lg:left-[calc((100vw_-_400px)/2_+_0.39*min(100vw_-_400px,100svh)_+_2rem)] lg:max-w-[22rem] lg:-translate-y-1/2">
        {/*
          칸의 제목이다(`aria-labelledby`). 라벨 급으로 작지만 이 칸이 무엇을 보이는 자리인지 말하는
          것은 이 줄이다 — 나라 이름은 목록의 눌린 버튼이 말한다.

          ⚠️ **밤의 사다리를 쓴다.** 목록은 지구본 옆 검정 하늘 위에 표면 없이 선다 — `ink`는 거기서
          1.1:1이다.
        */}
        <h2 id={`${COUNTRY_PAGE_ID}-title`} className="text-sm font-semibold text-night-ink-faint">
          {COUNTRY_SECTION.title}
        </h2>
        <SectionLead>{COUNTRY_SECTION.lead}</SectionLead>

        {/*
          ★ **나라를 고르는 목록.** `ul`에 이름을 달아 다섯 개짜리 묶음이라는 것을 먼저 알린다.
          항목마다 이름을 반복하지 않아도 "나라 고르기, 목록, 항목 5개"로 읽힌다.

          **눌린 나라는 크고 그 오른쪽에 건수가 선다**(2026-09-11 요청 ㉕). 크기는 글자 사다리로 바꾼다 —
          `text-base` → `text-3xl`. `transition-all`이 색과 함께 글자 크기도 잇는다.
        */}
        <ul
          aria-label={COUNTRY_SECTION.pickerLabel}
          className="flex flex-col gap-1"
          /*
            포커스가 목록 안에 있는 동안 자동 전환을 멈춘다(위 문단). React의 `onFocus`·`onBlur`는
            `focusin`·`focusout`이라 자식에서 올라온다. **버튼끼리 옮겨 가는 것은 나가는 것이
            아니다** — `relatedTarget`이 아직 이 목록 안이면 멈춘 채로 둔다.
          */
          onFocus={() => setHeld(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false);
          }}
        >
          {COUNTRY_ORDER.map((code) => {
            const here = picked === code;
            return (
              <li key={code} className="flex items-baseline gap-3">
                <button
                  type="button"
                  /* 고른 것을 색·크기 말고 의미로도 알린다(`AGENTS.md §6`). */
                  aria-pressed={here}
                  onClick={() => {
                    setPicked(code);
                    // 누른 순간 자동 전환이 멈춘다 — 고른 나라를 3초 뒤에 빼앗지 않는다.
                    setManual(true);
                  }}
                  /*
                    ⚠️ **`outline-none`은 `focus-visible:ring`과 반드시 함께 쓴다**
                    (`stock/ScreenerFilters`와 같은 판단). 키보드 사용자가 지금 어느 나라에
                    있는지 놓치면 이 목록은 마우스 전용이 된다.
                  */
                  className={
                    "flex min-h-12 items-center gap-2 border-l-2 py-1.5 pl-3 text-left outline-none transition-all " +
                    "focus-visible:ring-2 focus-visible:ring-neon-blue " +
                    (here
                      ? "border-neon-blue text-3xl font-bold text-night-ink"
                      : "border-night-border/50 text-base text-night-ink-faint hover:border-night-ink-dim hover:text-night-ink-dim")
                  }
                >
                  {/* 국기는 국가명과 항상 병기한다 — 색·이모지만으로 구분하지 않는다(`screens.md §2-3`). */}
                  <span aria-hidden>{countryFlag(code)}</span>
                  {countryLabel(code)}
                </button>
                {here && <TopicCount count={topicCount} active={onScreen} />}
              </li>
            );
          })}
        </ul>
      </div>
    </LandingSection>
  );
}

/**
 * 눌린 나라의 오늘 토픽 건수 — 그 버튼 바로 오른쪽 (010 FR-004·008 · 2026-09-11 요청 ㉕).
 *
 * <p>칸이 화면에 들어온 뒤에 0에서 올라간다(`active`) — 스크롤이 닿기 전에 끝나 있으면 연출이
 * 없는 것과 같다. <b>나라를 바꾸면 이 컴포넌트가 새로 마운트되므로 다시 올라간다.</b> 값이 아직
 * 없으면 세지 않고 `—`를 쓴다(`AGENTS.md §3`).
 *
 * <p><b>눈에는 `2건`만 보인다.</b> 어느 나라의 것인지는 옆의 눌린 버튼이 말한다. 보조 기술에는
 * `오늘 토픽`을 앞에 붙여 읽힌다 — 숫자만 읽히면 무엇의 수인지 알 수 없다. 숫자와 단위는 같은
 * `span` 안에 있어 `items-baseline`으로 버튼 글자와 밑줄이 맞는다.
 */
function TopicCount({ count, active }: { count: number | null; active: boolean }) {
  const shown = useCountUp(count, active);

  return (
    <span className="num text-3xl font-bold text-night-ink">
      <span className="sr-only">{COUNTRY_SECTION.cardCountLabel} </span>
      {shown === null ? "—" : shown}
      <span className="ml-1 text-base font-normal">건</span>
    </span>
  );
}
