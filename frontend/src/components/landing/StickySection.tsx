import type { ReactNode } from "react";

/**
 * 랜딩의 한 칸 — **스냅 한 칸이 한 화면이다** (010 FR-002a·017).
 *
 * <p>세로는 `100svh`이고 `snap-start`로 스냅 지점이 된다. 그래서 스크롤을 내리면
 * <b>칸이 한 번에 하나씩</b> 넘어간다. 2026-09-08까지는 상단 바(3.5rem)를 뺀 값이었는데
 * 그 바를 걷어냈다(010 FR-016).
 *
 * <p><b>왼쪽은 그 칸이 하려는 말이고 오른쪽은 내용이다.</b> 절마다 카드 한 장을 화면 가운데
 * 놓으면 스크롤을 내리는 동안 화면의 대부분이 빈 채로 지나간다 — 소개할 것이 아홉 칸인데
 * 아홉 번 빈 화면을 보게 된다.
 *
 * <p><b>왼쪽에 `sticky`를 남겨 둔 것은 스냅이 꺼진 경우를 위해서다.</b> 세로가 699px 이하이거나
 * 640px 미만이면 스냅을 끄는데(`globals.css` ⚠️ — `mandatory`는 칸이 뷰포트보다 길 때 그
 * 아래쪽을 못 보게 가둔다), 그때는 칸이 뷰포트보다 길어져 안에서 스크롤이 생긴다. 그 상황에서
 * 왼쪽이 붙어 있으면 맥락이 화면에 남는다. 스냅이 켜진 폭에서는 칸 안에 스크롤이 없으므로
 * `sticky`가 발동할 일이 없다. `top-10`은 상단 바가 없어진 뒤의 값이다(그전에는 `top-20`).
 *
 * <p>서버 컴포넌트다. `head`와 `children`을 받아 배치만 하므로 부르는 쪽이 클라이언트여도
 * 이 껍데기는 서버에 남는다(`AGENTS.md §8`).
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
      className={`flex min-h-svh snap-start flex-col justify-center ${className}`}
    >
      {/*
        오른쪽에 **인디케이터 자리를 비운다**(010 FR-017). 인디케이터는 뷰포트 오른쪽에 고정된
        층이라 칸의 내용이 그 아래로 흘러 들어가면 글자가 가려진다 — 이름표가 오른쪽에서
        왼쪽으로 뻗으므로 점 하나 폭으로는 부족하다. 비우는 폭은 `landingPages.ts`의 가장 긴
        라벨이 정한다. 인디케이터가 없는 폭(640px 미만)에서는 비우지 않는다.
      */}
      <div className="mx-auto w-full max-w-[1440px] px-4 sm:pl-8 sm:pr-8 lg:pr-40">
        <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-center">
          <div className="flex flex-col gap-4 lg:sticky lg:top-10 lg:h-fit lg:self-center">
            {head}
          </div>

          <div className="flex flex-col gap-4">{children}</div>
        </div>
      </div>
    </section>
  );
}

/**
 * 칸의 제목과 설명 한 벌 — 아홉 칸이 같은 급을 쓴다.
 *
 * <p>칸마다 제목 크기가 다르면 어느 칸이 더 중요한지를 사용자가 계산하게 된다. 랜딩의 칸들은
 * 순서만 있고 위계는 없다.
 *
 * <p>⚠️ <b>크기가 `AGENTS.md §2`의 앱 화면 사다리보다 한 단계 위다.</b> 그 사다리(제목
 * `text-2xl`, 본문 `text-sm`)는 정보 밀도가 높은 화면을 위한 것이고, 랜딩은 한 칸에 한 가지만
 * 말하는 화면이라 같은 크기로 두면 뷰포트 안에서 글자가 작아 보인다. 랜딩용 단계는 그 문서에
 * 따로 적어 두었다(010 FR-018).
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
      <h2 id={`${id}-title`} className="text-2xl font-bold leading-snug text-ink sm:text-3xl">
        {title}
      </h2>
      <p className="text-base leading-relaxed text-ink-dim sm:text-lg">{lead}</p>
    </>
  );
}
