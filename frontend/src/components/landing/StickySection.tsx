import type { ReactNode } from "react";
import { LandingSection } from "./LandingSection";

/**
 * 랜딩의 두 열짜리 칸 — **왼쪽은 그 칸이 하려는 말이고 오른쪽은 내용이다** (010 FR-002a·017).
 *
 * <p>칸의 껍데기(세로 한 화면 · 스냅 · 이름 · 프레임 · 지구본 스크림)는 `LandingSection`이
 * 정하고, 여기서 정하는 것은 <b>두 열 배치</b>뿐이다. 절마다 카드 한 장을 화면 가운데 놓으면
 * 스크롤을 내리는 동안 화면의 대부분이 빈 채로 지나간다 — 소개할 것이 여섯 칸인데 여섯 번 빈
 * 화면을 보게 된다.
 *
 * <p><b>왼쪽에 `sticky`를 남겨 둔 것은 스냅이 꺼진 경우를 위해서다.</b> 세로가 699px 이하이거나
 * 640px 미만이면 스냅을 끄는데(`landing.css` ⚠️ — `mandatory`는 칸이 뷰포트보다 길 때 그
 * 아래쪽을 못 보게 가둔다), 그때는 칸이 뷰포트보다 길어져 안에서 스크롤이 생긴다. 그 상황에서
 * 왼쪽이 붙어 있으면 맥락이 화면에 남는다. 스냅이 켜진 폭에서는 칸 안에 스크롤이 없으므로
 * `sticky`가 발동할 일이 없다. `top-10`은 상단 바가 없어진 뒤의 값이다(그전에는 `top-20`).
 *
 * <p><b>스크림을 켠다.</b> 이 세 칸(흐름·판단·랭킹)은 지구본이 무대에 계속 떠 있는 채로 그 위에
 * 맨몸 글자(`night-ink`)를 얹으므로 지구본과 콘텐츠 사이에 한 겹이 있어야 한다(2026-09-10 오너
 * 요청 · `LandingSection`의 스크림 문단).
 *
 * <p>서버 컴포넌트다. `head`와 `children`을 받아 배치만 하므로 부르는 쪽이 클라이언트여도
 * 이 껍데기는 서버에 남는다(`AGENTS.md §8`).
 */
export function StickySection({
  id,
  head,
  children,
}: {
  /** 인디케이터의 링크 목적지. `landingPages.ts`의 값과 같아야 한다. */
  id: string;
  /** 왼쪽에 서는 것 — 제목과 설명, 그리고 그 칸의 요약. */
  head: ReactNode;
  /** 오른쪽에 서는 것. */
  children: ReactNode;
}) {
  return (
    <LandingSection id={id} scrim>
      {/*
        **인디케이터 자리를 비운다**(010 FR-017). 비워야 하는 폭은 160px인데 프레임이 이미
        `sm:px-8`로 32px을 갖고 있으므로 **여기서는 128px만 더 뺀다**(`pr-32`). 그냥 `pr-40`을
        주면 합이 192px이 되어, 1024에서 오른쪽 열이 400px로 줄고 **랭킹 표(416px)의 확인율
        칸이 잘린다.**

        `xl`부터는 프레임이 그 몫을 양쪽에서 빼므로 끈다(`frame.ts`).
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
    </LandingSection>
  );
}
