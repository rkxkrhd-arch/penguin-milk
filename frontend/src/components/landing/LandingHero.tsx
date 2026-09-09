import { ChevronDown } from "lucide-react";
import { HERO } from "./copy";
import { HeroAurora } from "./HeroAurora";
import { LANDING_FRAME } from "./frame";
import { LandingCta } from "./LandingCta";

/**
 * 히어로 — 랜딩의 첫 칸 (010 FR-003·006·014·017·018).
 *
 * <p><b>가운데에 한 덩어리, 화면 아래에 안내뿐이다</b>(2026-09-08 오너 결정). 예전에는 오른쪽에
 * 오늘 집계 카드가 서 있었다 — 첫 화면이 그 주장을 증명해야 한다고 보았기 때문인데, 두 카드가
 * 좌우로 서면 <b>지구본이 그 사이로만 보인다.</b> 이 칸의 1급은 지구본이므로 하나로 줄이고
 * 가운데로 모았다. 오늘 실제 값은 나라 칸(건수)과 흐름 칸(헤드라인)이 계속 보여 준다.
 *
 * <p><b>그 안은 넷뿐이다 — 브랜드 · 제목 · 사실 한 줄 · CTA.</b> 제목이 서른 글자이고 그
 * 내용을 부제가 다시 설명하던 판을 걷었다. 첫 화면에서 문장을 두 번 읽게 하면 읽지 않고
 * 넘긴다 — 뒤의 여덟 칸이 각각 자기 주장을 설명하므로 여기서 다 말할 필요가 없다.
 *
 * <p><b>상단 바가 없다</b>(FR-016). 그래서 세로는 `100svh` 그대로이고, 들어가는 길은 여기의
 * CTA와 마지막 칸의 CTA다. 브랜드는 첫 줄이 갖는다 — 헤더를 걷어도 이 화면이 무엇인지는
 * 남아야 한다.
 *
 * <p><b>관찰자를 쓰지 않는다</b>(FR-006). 제목·부제·CTA는 `animate-rise-in`으로 스스로 올라온다.
 * `data-reveal`은 숨김에서 출발해 스크립트가 보이게 만드는 방식이라, 자바스크립트가 실행되지
 * 않으면 첫 화면이 통째로 비어 버린다. 애니메이션은 자기 힘으로 끝 상태에 도착하고(`both`)
 * 동작 줄이기에서는 재생되지 않아 요소가 원래 자리에 그대로 있다.
 *
 * <p><b>지연은 리터럴 클래스로 준다.</b> `[--rise-delay:120ms]`는 빌드 때 Tailwind가 보는
 * 문자열이다 — 문자열을 조립하거나 인라인 `style`로 주지 않는다(`AGENTS.md §0`·§1).
 *
 * <p><b>표면 대신 지구본을 내렸다</b>(FR-003a · FR-014 · 005 FR-028). 이 칸의 지구본은 흐림
 * 없이 100%이므로 지형 위의 배경 없는 글자는 대비 4.5:1이 무너진다 — 음영진 자리에서
 * <code>ink-dim</code>이 2.69:1이다. 판을 깔아 그것을 막던 것을 <b>지구본을 화면 아래로 내려서</b>
 * 막는다. 글자와 지구본이 겹치지 않으면 판이 할 일이 없다.
 *
 * <p><b>그래서 이 칸의 글자는 색으로 위계를 만들지 않는다.</b> 잠긴 지구본의 위쪽 끝은
 * 1440×900에서 화면 아래 231px, 1440×700에서 179px에 온다(`GLOBE_PEEK` × 지름). 가운데
 * 덩어리는 그 위에서 끝나지만 <b>세로가 짧아질수록 여유가 30px 남짓까지 줄고, 아래 안내는
 * 애초에 그 띠 안에 있다.</b> 화면 높이마다 달라지는 값에 대비를 맡기지 않으려고 <b>맨몸 글자를
 * 모두 1급 색</b>으로 둔다 — 음영 위에서도 `ink`는 5.39:1로 AA를 넘고 `ink-dim`은 2.69:1이다.
 * 위계는 크기와 굵기가 만든다: 브랜드 `text-sm`, 제목 `text-5xl font-bold`, 사실 한 줄
 * `text-lg`, 안내 `text-sm`.
 *
 * <p>서버 컴포넌트다 — 조작하는 것은 CTA 하나뿐이고 그것만 클라이언트다(`AGENTS.md §8`).
 */
export function LandingHero() {
  return (
    <section
      id="landing-hero"
      aria-labelledby="landing-hero-title"
      className="relative flex min-h-svh snap-start flex-col items-center justify-center py-10"
    >
      {/*
        **상자는 열 칸이 공유한다**(`frame.ts`). 이 칸의 내용은 42rem이라 그 안에서 남으므로
        보이는 결과가 달라지지는 않지만, **폭을 정하는 자리가 한 곳**이어야 칸마다 갈리지 않는다.

        **이 칸은 랜딩 하늘의 맨 위다**(2026-09-09 오너 요청). 열 칸을 덮는 한 장이 여기서
        완전한 검정으로 시작해 여덟째 칸(확인 항목)에서 `void`가 된다.

        ⚠️ **그 층은 여기 없다.** `ShellFrame`이 배경 슬롯(`#globe-backdrop`) **바로 앞에**
        `LandingSky`를 놓는다 — `main`이 `z-20`이라 이 칸 안에 두면 잠긴 지구본이 검정에
        덮인다. 곡선과 별은 `globals.css`의 `landing-sky`·`landing-stars`에 있다.
      */}

      {/*
        **밤하늘 위 한 뼘의 오로라**(React Bits `Backgrounds/Aurora`). 밤이 생겼으므로 원본이
        의도한 대로 어둠 위에 빛을 더한다 — 흰 바닥에서 쓰던 `lightMode`는 물러섬이었다.

        ⚠️ **가운데 덩어리보다 위에서 끝난다.** 띠의 밝은 쪽이 글자 뒤로 오면 흰 글자가 라임
        위에 앉아 2.5:1이 된다. 그 계산은 `HeroAurora`에 있다.
      */}
      <HeroAurora />

      <div className={LANDING_FRAME}>
        {/*
          **표면이 없다**(2026-09-09 오너 결정). 이 상자가 하는 일은 넷을 한 덩어리로 묶고 폭을
          정하는 것뿐이고, 배경과 테두리는 없다 — 지구본이 아래로 잠겨 있어(`HeroGlobeSink`)
          글자 뒤에 오지 않으므로 **글자를 읽히게 하려고 깔던 판이 필요 없어졌다**(아래 대비 문단).

          폭을 42rem으로 묶는 이유는 남는다. 화면이 넓어졌다고 제목 한 줄이 늘어나면 읽기
          어렵고, 이 덩어리는 화면 가운데에 있으므로 폭이 곧 좌우 여백을 정한다.

          ⚠️ **글자는 밤의 사다리를 쓴다**(`night-ink`). 이 칸의 하늘은 완전한 검정이고 이
          덩어리에는 표면이 없다 — `ink`는 그 위에서 **1.1:1**이다. 아래 문단의 지구본 대비
          계산은 하늘이 밝던 시절의 것이다.

          **`relative z-20`은 오로라 위에 서기 위한 것이다**(`screens.md §3` — 배경 0 ·
          콘텐츠 20). 자리를 갖지 않은 요소는 자리를 가진 배경 층보다 먼저 그려지므로, 이것이
          없으면 덩어리가 오로라 아래로 들어간다.
        */}
        <div className="animate-rise-in relative z-20 mx-auto flex w-full max-w-[42rem] flex-col items-center gap-6 text-center">
          <p className="flex items-center gap-2 text-sm font-semibold text-night-ink">
            {/* 이모지를 아이콘으로 쓰지 않는다는 규칙의 유일한 예외 — 브랜드 마크다(`AGENTS.md §6`). */}
            <span aria-hidden>🐧</span>
            {HERO.brand}
          </p>

          <h1
            id="landing-hero-title"
            className="text-3xl font-bold leading-tight text-night-ink sm:text-5xl"
          >
            {HERO.title}
          </h1>

          {/* 사실 한 줄 — 확정 상수다(`spec/plan.md §14`). 숫자가 대부분이라 `num`을 쓴다. */}
          <p className="num animate-rise-in text-base text-night-ink [--rise-delay:120ms] sm:text-lg">
            {HERO.facts}
          </p>

          <LandingCta tone="night" className="animate-rise-in justify-center [--rise-delay:240ms]" />
        </div>
      </div>

      {/*
        아래로 내리라는 안내 — **화면 아래에서 16px**(2026-09-08 오너 결정). 문구 바로 아래에
        두었을 때는 위의 덩어리에 붙어 보여서 그 덩어리가 길어진 것처럼 읽혔다. 첫 화면의 맨
        아래에 있어야 "여기서 끝이 아니다"를 말한다.

        `absolute`의 기준은 이 칸이다(`relative`). 흐름에서 빼는 것이 의도다 — 흐름 안에 두면
        위 덩어리의 세로 중앙 정렬이 이 상자의 높이만큼 위로 밀린다.

        ⚠️ **이 글자는 잠긴 지구본 위에 앉는다.** 아래에 남는 30%가 정확히 이 자리이므로
        1급 색이어야 한다 — `ink-dim`은 지구본의 음영 위에서 2.69:1이다(위 대비 문단).

        **여기만 `ink`로 남는다.** 덩어리는 밤 위라 `night-ink`인데 이 자리는 그라디언트가
        이미 놓아 준 뒤여서 `void`에 가깝다 — 밤의 사다리를 가져오면 흰 글자가 흰 바닥에 앉는다.

        **글자와 아이콘을 함께 둔다** — 아이콘만 두면 그 뜻이 색과 모양에만 실린다
        (`AGENTS.md §6`). 스크롤 자체가 조작이므로 링크나 버튼으로 만들지 않는다.

        **둘을 한 상자에 묶어 그 상자가 튄다.** 각각 애니메이션을 걸면 같은 키프레임이라도
        시작 시각이 어긋나 둘이 따로 움직인다.

        ⚠️ **진입과 반복을 같은 요소에 걸지 않는다.** 두 유틸이 모두 `animation`을 쓰므로
        나중에 정의된 쪽이 이긴다 — 상자를 하나 더 두어 겉은 올라오고 안이 튄다.
      */}
      <div className="animate-rise-in absolute bottom-4 left-1/2 -translate-x-1/2 [--rise-delay:400ms]">
        <p className="animate-bounce-hint flex flex-col items-center gap-1 text-sm text-ink">
          {HERO.scrollHint}
          <ChevronDown aria-hidden className="size-5" />
        </p>
      </div>
    </section>
  );
}
