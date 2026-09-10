import type { ReactNode } from "react";
import { LANDING_FRAME } from "./frame";

/**
 * 랜딩의 한 칸 — **스냅 한 칸이 한 화면이다** (010 FR-002a·017).
 *
 * <p>세로는 `100svh`이고 `snap-start`로 스냅 지점이 된다. 그래서 스크롤을 내리면
 * <b>칸이 한 번에 하나씩</b> 넘어간다. 2026-09-08까지는 상단 바(3.5rem)를 뺀 값이었는데
 * 그 바를 걷어냈다(010 FR-016).
 *
 * <p><b>왼쪽은 그 칸이 하려는 말이고 오른쪽은 내용이다.</b> 절마다 카드 한 장을 화면 가운데
 * 놓으면 스크롤을 내리는 동안 화면의 대부분이 빈 채로 지나간다 — 소개할 것이 여섯 칸인데
 * 여섯 번 빈 화면을 보게 된다.
 *
 * <p><b>왼쪽에 `sticky`를 남겨 둔 것은 스냅이 꺼진 경우를 위해서다.</b> 세로가 699px 이하이거나
 * 640px 미만이면 스냅을 끄는데(`globals.css` ⚠️ — `mandatory`는 칸이 뷰포트보다 길 때 그
 * 아래쪽을 못 보게 가둔다), 그때는 칸이 뷰포트보다 길어져 안에서 스크롤이 생긴다. 그 상황에서
 * 왼쪽이 붙어 있으면 맥락이 화면에 남는다. 스냅이 켜진 폭에서는 칸 안에 스크롤이 없으므로
 * `sticky`가 발동할 일이 없다. `top-10`은 상단 바가 없어진 뒤의 값이다(그전에는 `top-20`).
 *
 * <p>서버 컴포넌트다. `head`와 `children`을 받아 배치만 하므로 부르는 쪽이 클라이언트여도
 * 이 껍데기는 서버에 남는다(`AGENTS.md §8`).
 *
 * <p><b>지구본과 콘텐츠 사이에 스크림을 한 겹 둔다</b>(2026-09-10 오너 요청). 이 세 칸(흐름·
 * 판단·랭킹)은 지구본이 무대에 계속 떠 있는 채로 그 위에 맨몸 글자(`night-ink`)를 얹는데,
 * 지구본이 밝을수록 글자 대비가 무너진다. `landing-globe-scrim`(`globals.css`)이 지구본만
 * 옅게 가리고, 이 칸의 실제 콘텐츠(`head`·`children`)는 그 뒤(DOM 순서상 나중)에 그려져
 * 스크림 위에 그대로 선다 — 가려지는 것은 지구본뿐이다.
 */
export function StickySection({
  id,
  head,
  children,
  className = "",
}: {
  /** 인디케이터의 링크 목적지. `landingPages.ts`의 값과 같아야 한다. */
  id: string;
  /** 왼쪽에 서는 것 — 제목과 설명, 그리고 그 칸의 요약. */
  head: ReactNode;
  /** 오른쪽에 서는 것. */
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`relative flex min-h-svh snap-start flex-col justify-center ${className}`}
    >
      {/*
        지구본 스크림. **`relative`를 준 것이 위 `<section>`이다** — 그래야 이 칸 하나의
        높이에만 덮인다. `main`(z-20)에 기대면 여섯 칸 전체를 덮어 버린다. 지구본(배경, z-0)
        보다는 이미 위다 — 이 칸도 `main`의 자손이다.

        ⚠️ **아래 콘텐츠 상자에도 `relative`가 붙어 있다 — 없으면 이 스크림이 그 위로 올라온다.**
        `position: absolute`인 요소는 같은 쌓임 문맥에서 **보통 흐름의 형제보다 나중에 그려진다**
        (DOM 순서와 무관하다) — 이 스크림이 먼저 와도 콘텐츠 상자가 `position` 없는 보통 흐름이면
        스크림 뒤가 아니라 **앞**에 선다. 콘텐츠 상자도 `relative`(위치는 안 바뀌지만 "포지션드"가
        된다)로 만들어야 둘이 같은 무리에 들어가 그때는 DOM 순서(스크림이 먼저, 콘텐츠가 나중)가
        그려지는 순서를 정한다.
      */}
      <div aria-hidden className="landing-globe-scrim pointer-events-none absolute inset-0" />

      {/*
        **상자는 여섯 칸이 공유한다**(`frame.ts`). 인디케이터 자리를 비우는 여백도 거기에
        들어 있고, **양쪽에 같은 값**이라 이 칸의 내용이 화면 중앙에 선다. 2026-09-09까지는
        오른쪽만 비워서 이 세 칸의 내용이 화면 왼쪽 끝에 붙어 있었다.
      */}
      <div className={`relative ${LANDING_FRAME}`}>
        {/*
          **인디케이터 자리를 비운다**(010 FR-017). 비워야 하는 폭은 160px인데 상자가 이미
          `sm:px-8`로 32px을 갖고 있으므로 **여기서는 128px만 더 뺀다**(`pr-32`). 그냥 `pr-40`을
          주면 합이 192px이 되어, 1024에서 오른쪽 열이 400px로 줄고 **랭킹 표(416px)의 확인율
          칸이 잘린다.**

          `xl`부터는 상자가 그 몫을 양쪽에서 빼므로 끈다(`frame.ts`).
        */}
        <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-center lg:pr-32 xl:pr-0">
          {/*
            ⚠️ **두 칸 모두 `min-w-0`이다.** 그리드 항목의 기본 `min-width`는 `auto`라서 **안에
            있는 가장 넓은 것보다 좁아지지 않는다.** 랭킹 표가 `min-w-[26rem]`(416px)이므로
            390px 화면에서 이 열이 466px로 벌어져 **문서에 92px짜리 가로 스크롤이 생겼다**
            (010 FR-015 위반, 2026-09-09 확인). 표를 감싼 `overflow-x-auto`는 부모가 좁아질 수
            있어야 제 일을 하므로, 여기서 `auto`를 풀어 주어야 표만 안에서 스크롤된다.

            `lg` 이상에서는 열 정의가 이미 `minmax(0,...)`이라 같은 일을 하고 있었다. 빠져
            있던 것은 한 열로 쌓이는 `lg` 미만이다.
          */}
          <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-10 lg:h-fit lg:self-center">
            {head}
          </div>

          <div className="flex min-w-0 flex-col gap-4">{children}</div>
        </div>
      </div>
    </section>
  );
}

/**
 * 칸의 제목과 설명 한 벌 — 여섯 칸이 같은 급을 쓴다.
 *
 * <p>칸마다 제목 크기가 다르면 어느 칸이 더 중요한지를 사용자가 계산하게 된다. 랜딩의 칸들은
 * 순서만 있고 위계는 없다.
 *
 * <p>⚠️ <b>크기가 `AGENTS.md §2`의 앱 화면 사다리보다 한 단계 위다.</b> 그 사다리(제목
 * `text-2xl`, 본문 `text-sm`)는 정보 밀도가 높은 화면을 위한 것이고, 랜딩은 한 칸에 한 가지만
 * 말하는 화면이라 같은 크기로 두면 뷰포트 안에서 글자가 작아 보인다. 랜딩용 단계는 그 문서에
 * 따로 적어 두었다(010 FR-018).
 *
 * <p>⚠️ <b>밤의 사다리를 쓴다</b>(`night-ink`·`night-ink-dim` · 2026-09-10 오너 요청 ㉑). 이것을
 * 쓰는 세 칸(흐름·판단·랭킹)의 하늘이 검정 100%이고 이 글자는 <b>표면 없이</b> 그 위에
 * 놓인다 — `ink`는 거기서 1.1:1이다. <b>마지막 칸(`EntryScene`)도 요청 ㉓로 같은 밤 사다리를
 * 쓰지만, 이 컴포넌트는 쓰지 않는다</b> — 그 칸은 두 열이 아니라 가운데 한 덩어리라
 * `StickySection`의 좌우 배치가 필요 없다(`EntryScene` 주석). 색은 같고 배치 껍데기만
 * 다르다.
 */
export function SectionHead({
  id,
  title,
  lead,
}: {
  id: string;
  title: string;
  lead: string;
}) {
  return (
    <>
      {/*
        `whitespace-pre-line` — 문구에 `\n`이 있으면 그 자리에서 줄을 바꾼다(처음에는 흐름 칸의
        `lead`뿐이었는데, 2026-09-10에 랭킹 칸의 `title`도 정해진 자리에서 줄을 바꿔야 해서
        제목에도 붙였다). 줄바꿈이 없는 다른 칸에는 아무 영향이 없다.
      */}
      <h2
        id={`${id}-title`}
        className="whitespace-pre-line text-2xl font-bold leading-snug text-night-ink sm:text-3xl"
      >
        {title}
      </h2>
      <p className="whitespace-pre-line text-base leading-relaxed text-night-ink-dim sm:text-lg">
        {lead}
      </p>
    </>
  );
}
