"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useEffect } from "react";
import { COUNTRY_ORDER, type CountryCode } from "@/api/news";
import { buttonClass } from "@/components/ui/Button";
import { countryFlag, countryLabel } from "@/lib/country";
import { loadGlobeGeo } from "@/lib/globe/geo";
import { useGlobeStore } from "@/lib/globe/store";
import { useNewsGlobe } from "@/lib/news";
import { COUNTRY_SECTION } from "./copy";
import { LANDING_FRAME } from "./frame";
import { countryPageId } from "./landingPages";
import { useCountUp } from "./useCountUp";
import { useActiveIndex } from "./useReveal";

/**
 * 나라 다섯 칸 — 스크롤을 내리면 지구본이 그 나라를 정면으로 돌린다 (010 FR-004·017).
 *
 * <h2>왼쪽 문구는 다섯 칸에 걸쳐 하나다 ★</h2>
 * <p>2026-09-08까지는 칸마다 같은 문구를 <b>다시 그리고</b> 있었다. 가만히 보면 붙어 있는 것
 * 같지만 <b>칸이 넘어가는 동안 그 문구도 함께 움직인다</b> — 칸마다 자기 사본을 갖고 있으니
 * 스크롤을 타는 것이 당연하다. 오너 요청대로 <b>진짜 `sticky`</b>로 바꿨다.
 *
 * <p>구조가 그 요구를 그대로 만든다. 다섯 칸을 <b>한 상자</b>에 넣고 그 상자를 두 열 그리드로
 * 두면, 왼쪽 칸의 컨테이닝 블록이 <b>다섯 칸 전체 높이</b>가 된다. `sticky top-0`은 그 안에서만
 * 붙으므로 <b>다섯째 칸이 끝나는 순간(6번 → 7번) 저절로 떠난다.</b> 사라지는 시점을 자바스크립트로
 * 계산하지 않는다 — 계산하면 스냅이 멈추는 위치와 한 프레임씩 어긋난다.
 *
 * <p>`lg` 미만에서는 한 열이라 왼쪽 칸이 자기 행 안에만 갇힌다(`sticky`의 컨테이닝 블록이 그
 * 행이다). 그래서 문구가 맨 위에 한 번 서고 그 아래로 나라가 흐른다 — 좁은 폭에서 화면 절반을
 * 문구가 차지하는 것보다 낫다.
 *
 * <h2>지구본</h2>
 * <p><b>`select()`가 아니라 `spotlight()`를 쓴다.</b> `selectedCountry`가 차면 엔진이 브리핑
 * 패널 자리를 만들어 지구본을 460px 왼쪽으로 밀고 크기를 100%로 키운다(005 FR-033·035).
 * 랜딩에는 패널이 없으므로 필요한 것은 회전과 강조뿐이고, 자리와 크기는 그대로 있어야 한다.
 *
 * <p><b>건수는 실제 값이다</b>(FR-008). 조회에 실패하면 지구본은 그대로 돌아가고
 * <b>건수만 `—`</b>가 된다(005와 같은 처리 · `AGENTS.md §3`).
 */
export function CountryTour() {
  const globe = useNewsGlobe();
  const spotlight = useGlobeStore((s) => s.spotlight);

  const { setRef, active } = useActiveIndex(COUNTRY_ORDER.length, { threshold: 0.5 });

  /*
   * 지형에서 중심 좌표를 얻어 그 나라를 정면으로 돌린다.
   *
   * **`loadGlobeGeo()`를 다시 부르는 것이 낭비가 아니다** — 그 함수가 프로미스를 캐시하므로
   * 엔진이 이미 받아 둔 105KB를 두 번 내려받지 않는다. 엔진의 `geo` 필드를 직접 읽으면
   * 아직 도착하지 않은 순간에 `null`이고, 도착을 알려 주는 신호가 없어 영영 회전하지 않는다.
   *
   * **좌표가 없으면 비추지 않는다.** `spotlight`는 자전을 멈추므로(`shouldAutoSpin`), 회전
   * 목표 없이 나라만 넣으면 지구본이 그 자리에 굳는다. 지형이 오기 전에는 도는 편이 낫다.
   */
  useEffect(() => {
    if (active === null) {
      spotlight(null);
      return;
    }

    const code: CountryCode = COUNTRY_ORDER[active];
    let cancelled = false;

    loadGlobeGeo()
      .then((geo) => {
        if (cancelled) return;
        const centroid = geo.countries.find((c) => c.code === code)?.centroid;
        if (centroid) spotlight(code, centroid);
      })
      .catch(() => {
        // 지형을 못 받아도 배경은 계속 돈다. 랜딩에 조회 실패 안내를 세우지 않는다 —
        // 이 칸의 본문은 카드에 적힌 건수이고 지구본은 그것을 거드는 그림이다.
      });

    return () => {
      cancelled = true;
    };
  }, [active, spotlight]);

  /** 칸들을 떠나면 비추기를 끝낸다 — 남기면 다음 화면에서 지구본이 멈춘 채로 굳는다. */
  useEffect(() => () => spotlight(null), [spotlight]);

  return (
    <div className={LANDING_FRAME}>
      {/*
        **두 열을 반씩 나눈다**(2026-09-08 오너 결정). 상자가 뷰포트 가운데에 정렬되어 있으므로
        오른쪽 열의 시작이 곧 **지구본의 중앙**이다 — 나라 이름·건수·링크가 한 덩어리로 그
        오른쪽에 선다. 왼쪽 열을 22rem으로 고정했던 판에서는 오른쪽 열이 중앙보다 왼쪽에서
        시작해 지구본 위를 덮었다.

        글자 폭은 왼쪽 칸 안에서 22rem으로 묶는다 — 열이 넓어졌다고 문구가 늘어나면 한 줄이
        너무 길어 읽기 어렵다.
      */}
      <div className="grid gap-x-12 lg:grid-cols-2">
        {/*
          ★ **다섯 칸에 걸쳐 붙어 있는 문구.** `self-start`가 없으면 이 칸이 그리드 행 높이만큼
          늘어나 붙을 여지가 사라지고, `h-svh`가 없으면 붙은 상자가 뷰포트보다 짧아 세로 가운데
          정렬이 화면 가운데와 어긋난다.
        */}
        <div className="flex flex-col justify-center gap-4 pt-24 lg:sticky lg:top-0 lg:h-svh lg:max-w-[22rem] lg:self-start lg:pt-0">
          {/*
            이 다섯 칸이 한 묶음이라는 것만 말한다 — 제목은 오른쪽의 나라 이름이다.

            ⚠️ **밤의 사다리를 쓴다**(2026-09-09). 나라 칸은 하늘이 아직 검정 76% 이상인
            구간이고 이 글자는 **표면 없이** 그 위에 놓인다 — `ink`는 거기서 1.1:1이다.
            오른쪽 박스도 2026-09-09에 표면을 잃었으므로(아래 `CountryCard`) 같은 사다리를 쓴다.
          */}
          <p className="text-sm font-semibold text-night-ink-faint">{COUNTRY_SECTION.title}</p>
          <p className="text-base leading-relaxed text-night-ink-dim sm:text-lg">
            {COUNTRY_SECTION.lead}
          </p>

          {/*
            진행 표시. **`aria-current`로도 알린다** — 강조가 색과 굵기에만 실리면 그 정보가
            보조 기술에서 사라진다(`AGENTS.md §6`). 목록이 하나뿐이라 지금 칸도 하나다.
          */}
          <ol aria-label={COUNTRY_SECTION.progressLabel} className="flex flex-col gap-1">
            {COUNTRY_ORDER.map((code, index) => {
              const here = active === index;
              return (
                <li
                  key={code}
                  aria-current={here ? "true" : undefined}
                  className={
                    "flex items-center gap-2 border-l-2 py-1 pl-3 text-base transition-colors " +
                    (here
                      ? "border-neon-blue font-semibold text-night-ink"
                      : "border-night-border/50 text-night-ink-faint")
                  }
                >
                  <span aria-hidden>{countryFlag(code)}</span>
                  {countryLabel(code)}
                </li>
              );
            })}
          </ol>
        </div>

        {/*
          오른쪽만 흐른다. 스냅 지점은 이 안의 칸들이다 — 스크롤 컨테이너의 직계 자식일
          필요는 없다.

          `lg:pr-40`이 **인디케이터 자리를 비운다**(010 FR-017). 이것이 없으면 나라 이름과
          링크가 뷰포트 오른쪽에 고정된 인디케이터 아래로 흘러 들어가 가려진다.

          **`xl`부터는 상자가 그 몫을 양쪽에서 빼므로 여기서는 끈다**(`frame.ts`). 두 번 빼면
          박스가 지구본 쪽으로 밀린다. **상자의 좌우 여백이 같아야 두 열의 경계가 화면 중앙,
          곧 지구본의 중앙에 오므로** 이 칸은 상자를 대칭으로 두고 비우는 일만 열에 맡긴다.
        */}
        <div className="flex flex-col lg:pr-40 xl:pr-0">
          {COUNTRY_ORDER.map((code, index) => {
            const country = globe.data?.countries.find((c) => c.code === code);
            const id = countryPageId(code);

            return (
              <section
                key={code}
                id={id}
                ref={setRef(index)}
                aria-labelledby={`${id}-title`}
                className="flex min-h-svh snap-start flex-col justify-center"
              >
                <CountryPanel
                  code={code}
                  titleId={`${id}-title`}
                  name={country?.name ?? countryLabel(code)}
                  /* 조회 실패는 `—`다. `0`으로 채우면 "오늘 뉴스가 없다"는 거짓말이 된다. */
                  topicCount={globe.isError ? null : (country?.topicCount ?? null)}
                  active={active === index}
                />
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * 나라 하나 — **국기와 이름 · 건수 · 링크를 한 박스에 세로로 묶는다** (010 FR-004).
 *
 * <p><b>박스는 묶기만 하고 배경은 갖지 않는다</b>(2026-09-09 오너 결정 ②). 셋을 한 덩어리로
 * 세우고 폭을 26rem으로 묶는 일은 그대로 하되, 그 상자에 `glass`를 깔지 않는다 — 이 칸이
 * 소개하려는 대상은 지구본이고, 오른쪽 절반에 뜬 판은 그것을 그만큼 가린다. 같은 날 히어로가
 * 표면을 걷은 것과 한 짝이다(`LandingHero`).
 *
 * <p>⚠️ <b>그래서 이 자리에 `FR-014` 예외가 돌아왔고, 그 값은 글자색이 치른다.</b> 판이
 * 뒤를 흐려 주지 않으므로 지형이 그대로 글자 뒤에 온다 — <b>박스 안 글자를 모두 1급 색으로
 * 둔다.</b> 지구본의 음영진 자리에서 `ink-dim`은 <b>2.69:1</b>로 AA에 미달하고 `ink`는
 * 5.39:1이다(육지 위에서는 5.88:1과 11.77:1이다). 링크가 `outlineStrong`인 이유도 그것뿐이다
 * — `outline`의 2급 글자는 <b>표면 위에서만</b> 4.5:1을 넘는다.
 *
 * <p><b>위계는 색이 아니라 크기와 굵기가 만든다</b>(FR-018). 이름과 건수가 `text-4xl`
 * `font-bold`이고 라벨은 `text-base`다 — 같은 색이어도 무엇이 주어인지 읽힌다.
 *
 * <p>건수는 칸이 화면에 들어온 뒤에 올라간다(`active`) — 스크롤이 닿기 전에 끝나 있으면
 * 연출이 없는 것과 같다. 값이 아직 없으면 세지 않고 `—`를 쓴다(`AGENTS.md §3`).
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
