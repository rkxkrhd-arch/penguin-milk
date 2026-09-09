"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { COUNTRY_ORDER, type CountryCode } from "@/api/news";
import { buttonClass } from "@/components/ui/Button";
import { countryFlag, countryLabel } from "@/lib/country";
import { loadGlobeGeo } from "@/lib/globe/geo";
import { useGlobeStore } from "@/lib/globe/store";
import { useNewsGlobe } from "@/lib/news";
import { COUNTRY_SECTION } from "./copy";
import { LANDING_FRAME } from "./frame";
import { COUNTRY_PAGE_ID } from "./landingPages";
import { useCountUp } from "./useCountUp";
import { useOnScreen } from "./useReveal";

/**
 * 나라 칸 — **왼쪽에서 나라를 고르면 지구본이 그 나라를 정면으로 돌린다** (010 FR-004·017).
 *
 * <h2>★ 다섯 칸이 한 칸이 되었다 (2026-09-09 오너 요청 ⑲)</h2>
 * <p>그전에는 나라마다 칸이 하나씩이었고 <b>스크롤이 나라를 바꿨다.</b> 열 칸 중 다섯이 나라라
 * 인디케이터의 점 절반이 같은 종류였고, 다음 이야기로 가려면 다섯 번을 내려야 했다 —
 * <b>단계가 너무 깊다</b>는 판단이다.
 *
 * <p>그래서 <b>칸은 하나이고 나라를 고르는 일은 왼쪽 목록이 받는다.</b> 스크롤이 하던 일을
 * 클릭이 한다. 잃은 것은 "내리면 저절로 돌아가는" 연출이고 얻은 것은 <b>보고 싶은 나라로 바로
 * 가는 것</b>이다 — `/news`의 `CountryFallbackList`가 이미 같은 방식이므로(칩을 눌러 나라를
 * 고른다) 두 화면의 조작이 같아진다.
 *
 * <p><b>목록은 진짜 `button`이다.</b> `div` + `onClick`은 Tab으로 닿지 않고 Enter로 눌리지
 * 않는다. 고른 상태는 색과 굵기 말고 <b>`aria-pressed`로도</b> 알린다 — 화면을 다시 그리는
 * 토글이므로 `aria-current`(내비)나 `role="tab"`(패널 짝이 필요하다)이 아니다
 * (`AGENTS.md §6` · `ui/Chip`의 판단과 같다).
 *
 * <h2>지구본</h2>
 * <p><b>`select()`가 아니라 `spotlight()`를 쓴다.</b> `selectedCountry`가 차면 엔진이 브리핑
 * 패널 자리를 만들어 지구본을 460px 왼쪽으로 밀고 크기를 100%로 키운다(005 FR-033·035).
 * 랜딩에는 패널이 없으므로 필요한 것은 회전과 강조뿐이고, 자리와 크기는 그대로 있어야 한다.
 *
 * <p><b>이 칸을 벗어나면 비추기를 끝낸다.</b> 남기면 다음 화면에서 지구본이 멈춘 채로 굳는다 —
 * `spotlight`가 자전을 멈추기 때문이다(`shouldAutoSpin`).
 *
 * <p><b>건수는 실제 값이다</b>(FR-008). 조회에 실패하면 지구본은 그대로 돌아가고
 * <b>건수만 `—`</b>가 된다(005와 같은 처리 · `AGENTS.md §3`).
 */
export function CountryTour() {
  const globe = useNewsGlobe();
  const spotlight = useGlobeStore((s) => s.spotlight);

  /**
   * 고른 나라. **첫 나라가 기본값이다** — `null`로 두면 이 칸이 화면에 들어온 순간 오른쪽이
   * 비고 지구본도 아무 곳을 보지 않는다. 목록의 순서는 `COUNTRY_ORDER`가 정한다.
   */
  const [picked, setPicked] = useState<CountryCode>(COUNTRY_ORDER[0]);

  /*
   * 이 칸이 화면에 있는가. **`useActiveIndex`를 쓰던 자리다** — 관찰 대상이 다섯에서 하나로
   * 줄었으므로 인덱스가 아니라 참·거짓이면 된다. 절반(0.5)을 기준으로 두어 다음 칸으로
   * 넘어가는 순간 비추기가 풀린다.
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
        // 이 칸의 본문은 박스에 적힌 건수이고 지구본은 그것을 거드는 그림이다.
      });

    return () => {
      cancelled = true;
    };
  }, [onScreen, picked, spotlight]);

  /** 칸을 떠나면 비추기를 끝낸다 — 남기면 다음 화면에서 지구본이 멈춘 채로 굳는다. */
  useEffect(() => () => spotlight(null), [spotlight]);

  const country = globe.data?.countries.find((c) => c.code === picked);

  return (
    <section
      id={COUNTRY_PAGE_ID}
      ref={ref}
      aria-labelledby={`${COUNTRY_PAGE_ID}-title`}
      className="flex min-h-svh snap-start flex-col justify-center"
    >
      <div className={LANDING_FRAME}>
        {/*
          **두 열을 반씩 나눈다**(2026-09-08 오너 결정). 상자가 뷰포트 가운데에 정렬되어 있으므로
          오른쪽 열의 시작이 곧 **지구본의 중앙**이다 — 나라 이름·건수·링크가 한 덩어리로 그
          오른쪽에 선다. 왼쪽 열을 22rem으로 고정했던 판에서는 오른쪽 열이 중앙보다 왼쪽에서
          시작해 지구본 위를 덮었다.

          글자 폭은 왼쪽 칸 안에서 22rem으로 묶는다 — 열이 넓어졌다고 문구가 늘어나면 한 줄이
          너무 길어 읽기 어렵다.

          `lg` 미만에서는 한 열로 쌓인다. **고르는 목록이 위, 고른 나라가 아래다** — 누른 결과가
          누른 자리보다 위에 있으면 무엇이 바뀌었는지 보이지 않는다.
        */}
        <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2 lg:items-center">
          <div className="flex min-w-0 flex-col gap-4 lg:max-w-[22rem]">
            {/*
              이 칸이 무엇을 보이는 자리인지만 말한다 — 제목은 오른쪽의 나라 이름이다.

              ⚠️ **밤의 사다리를 쓴다**(2026-09-09). 나라 칸은 하늘이 아직 검정 76% 이상인
              구간이고 이 글자는 **표면 없이** 그 위에 놓인다 — `ink`는 거기서 1.1:1이다.
              오른쪽 박스도 2026-09-09에 표면을 잃었으므로(아래 `CountryPanel`) 같은 사다리를 쓴다.
            */}
            <p className="text-sm font-semibold text-night-ink-faint">{COUNTRY_SECTION.title}</p>
            <p className="text-base leading-relaxed text-night-ink-dim sm:text-lg">
              {COUNTRY_SECTION.lead}
            </p>

            {/*
              ★ **나라를 고르는 목록.** 2026-09-09까지 이 자리는 스크롤이 어디까지 왔는지만
              알리는 표시였다 — 이제 그 자리가 조작을 받는다.

              `ul`에 이름을 달아 다섯 개짜리 묶음이라는 것을 먼저 알린다. 항목마다 이름을
              반복하지 않아도 "나라 고르기, 목록, 항목 5개"로 읽힌다.
            */}
            <ul aria-label={COUNTRY_SECTION.pickerLabel} className="flex flex-col gap-1">
              {COUNTRY_ORDER.map((code) => {
                const here = picked === code;
                return (
                  <li key={code}>
                    <button
                      type="button"
                      /* 고른 것을 색·굵기 말고 의미로도 알린다(`AGENTS.md §6`). */
                      aria-pressed={here}
                      onClick={() => setPicked(code)}
                      /*
                        **줄 전체가 누르는 자리다**(`w-full`) — 국기와 이름만 누를 수 있으면
                        목표가 좁아 빗나간다.

                        ⚠️ **`outline-none`은 `focus-visible:ring`과 반드시 함께 쓴다**
                        (`stock/ScreenerFilters`와 같은 판단). 키보드 사용자가 지금 어느 나라에
                        있는지 놓치면 이 목록은 마우스 전용이 된다.
                      */
                      className={
                        "flex w-full items-center gap-2 border-l-2 py-1.5 pl-3 text-left text-base " +
                        "outline-none transition-colors focus-visible:ring-2 focus-visible:ring-neon-blue " +
                        (here
                          ? "border-neon-blue font-semibold text-night-ink"
                          : "border-night-border/50 text-night-ink-faint hover:border-night-ink-dim hover:text-night-ink-dim")
                      }
                    >
                      {/* 국기는 국가명과 항상 병기한다 — 색·이모지만으로 구분하지 않는다(`screens.md §2-3`). */}
                      <span aria-hidden>{countryFlag(code)}</span>
                      {countryLabel(code)}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/*
            `lg:pr-40`이 **인디케이터 자리를 비운다**(010 FR-017). 이것이 없으면 나라 이름과
            링크가 뷰포트 오른쪽에 고정된 인디케이터 아래로 흘러 들어가 가려진다.

            **`xl`부터는 상자가 그 몫을 양쪽에서 빼므로 여기서는 끈다**(`frame.ts`). 두 번 빼면
            박스가 지구본 쪽으로 밀린다. **상자의 좌우 여백이 같아야 두 열의 경계가 화면 중앙,
            곧 지구본의 중앙에 오므로** 이 칸은 상자를 대칭으로 두고 비우는 일만 열에 맡긴다.
          */}
          <div className="flex min-w-0 flex-col lg:pr-40 xl:pr-0">
            <CountryPanel
              code={picked}
              titleId={`${COUNTRY_PAGE_ID}-title`}
              name={country?.name ?? countryLabel(picked)}
              /* 조회 실패는 `—`다. `0`으로 채우면 "오늘 뉴스가 없다"는 거짓말이 된다. */
              topicCount={globe.isError ? null : (country?.topicCount ?? null)}
              active={onScreen}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * 고른 나라 — **국기와 이름 · 건수 · 링크를 한 박스에 세로로 묶는다** (010 FR-004).
 *
 * <p><b>박스는 묶기만 하고 배경은 갖지 않는다</b>(2026-09-09 오너 결정 ②). 셋을 한 덩어리로
 * 세우고 폭을 내용에 맞추는 일은 그대로 하되, 그 상자에 `glass`를 깔지 않는다 — 이 칸이
 * 소개하려는 대상은 지구본이고, 오른쪽 절반에 뜬 판은 그것을 그만큼 가린다. 같은 날 히어로가
 * 표면을 걷은 것과 한 짝이다(`LandingHero`).
 *
 * <p>⚠️ <b>그래서 이 자리에 `FR-014` 예외가 돌아왔고, 그 값은 글자색이 치른다.</b> 판이
 * 뒤를 흐려 주지 않으므로 지형이 그대로 글자 뒤에 온다 — <b>박스 안 글자를 모두 1급 색으로
 * 둔다.</b> 지구본의 음영진 자리에서 `ink-dim`은 <b>2.69:1</b>로 AA에 미달하고 `ink`는
 * 5.39:1이다(육지 위에서는 5.88:1과 11.77:1이다). 링크가 `outline-night`인 이유도 그것뿐이다.
 *
 * <p><b>위계는 색이 아니라 크기와 굵기가 만든다</b>(FR-018). 이름과 건수가 `text-4xl`
 * `font-bold`이고 라벨은 `text-base`다 — 같은 색이어도 무엇이 주어인지 읽힌다.
 *
 * <p>건수는 칸이 화면에 들어온 뒤에 올라간다(`active`) — 스크롤이 닿기 전에 끝나 있으면
 * 연출이 없는 것과 같다. <b>나라를 바꾸면 목표가 바뀌므로 다시 올라간다</b>(`useCountUp`이
 * `target`을 의존성으로 갖는다). 값이 아직 없으면 세지 않고 `—`를 쓴다(`AGENTS.md §3`).
 *
 * <p>이름은 <b>서버가 준 것</b>을 쓴다(`Country.name`). `lib/country`의 라벨은 응답이 오기
 * 전의 자리를 메우는 용도다.
 */
function CountryPanel({
  code,
  titleId,
  name,
  topicCount,
  active,
}: {
  code: CountryCode;
  titleId: string;
  name: string;
  topicCount: number | null;
  active: boolean;
}) {
  const shown = useCountUp(topicCount, active);

  return (
    /*
      **셋을 한 박스에 세로로 쌓는다**(2026-09-09 오너 결정). 이 상자가 하는 일은 셋을 한
      덩어리로 묶고 폭을 정하는 것뿐이다 — 배경도 테두리도 그림자도 없으므로 `Surface`가
      아니라 맨 `div`다. 안쪽 여백도 두지 않는다: 판이 없으면 그 여백은 글자를 열의 왼쪽
      끝에서 안으로 들여쓸 뿐이고, 그 끝이 곧 지구본의 중앙이라 기준선이 흐려진다.

      **폭은 내용에 맞춘다**(`w-fit`, 2026-09-09 오너 요청 ⑫). 26rem으로 묶어 두었을 때는
      이름이 짧은 나라에서도 상자가 416px을 차지했고, 그만큼이 지구본을 덮었다. 덮는 면적은
      글자가 실제로 차지하는 만큼이면 된다.

      ⚠️ **그리고 자기 폭만큼 오른쪽으로 물러난다**(`lg:translate-x-full`). 지구본은 고른 나라를
      정면으로 돌리므로 **그 나라의 영토가 화면 중앙에 온다.** 상자는 그 바로 오른쪽에서
      시작하니 영토를 덮고 있었다. 자기 폭만큼 밀면 영토 오른쪽으로 비켜선다.

      `translate`는 배치를 바꾸지 않으므로 밀어낸 만큼이 화면 밖으로 나갈 수 있다. 1024부터
      2560까지 재서 **가로 스크롤이 생기지 않고 인디케이터 라벨과도 겹치지 않는 것**을
      확인했다(1024에서 여유 21px이 가장 좁다). 상자를 더 줄이거나 이름이 더 긴 나라가
      들어오면 이 값을 다시 재야 한다.

      `wide`(1440)에서만 글자를 한 단계 키운다.
    */
    <div className="flex w-fit flex-col gap-5 lg:translate-x-full">
      <h2
        id={titleId}
        className="flex items-center gap-3 text-4xl font-bold text-night-ink wide:text-5xl"
      >
        {/* 국기는 국가명과 항상 병기한다 — 색·이모지만으로 구분하지 않는다(`screens.md §2-3`). */}
        <span aria-hidden>{countryFlag(code)}</span>
        {name}
      </h2>

      {/* ⚠️ 라벨과 단위도 1급 색이다 — 표면이 없으므로 `ink-dim`은 음영진 지형 위에서 2.69:1이다. */}
      <p className="flex items-baseline gap-2">
        <span className="text-base text-night-ink">{COUNTRY_SECTION.cardCountLabel}</span>
        <span className="num text-4xl font-bold text-night-ink wide:text-5xl">
          {shown === null ? "—" : shown}
        </span>
        <span className="text-base text-night-ink">건</span>
      </p>

      {/*
        ⚠️ **`outlineStrong`이 아니라 `outline-night`이다**(2026-09-09 하늘 이후). 표면이
        없어 이 버튼도 배경 위에 직접 서는 것은 같은데, **나라 칸의 배경이 이제 밤이다** —
        `outlineStrong`의 테두리 `glass-border`는 검정 위에서 보이지 않고 글자 `ink`는 1.1:1이다.
        판단은 그대로이고 어느 쪽이 1급인지만 바뀌었다.
      */}
      <Link
        href="/news"
        className={
          buttonClass({ variant: "outline-night", size: "lg", shape: "pill" }) + " self-start"
        }
      >
        {COUNTRY_SECTION.cardLink}
        <ArrowRight aria-hidden className="size-4" />
      </Link>
    </div>
  );
}
