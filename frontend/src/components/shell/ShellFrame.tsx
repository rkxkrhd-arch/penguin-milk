"use client";

import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { LandingLoader } from "@/components/landing/LandingLoader";
import { RAIL, RAIL_SHIFT, useSideNavStore } from "@/lib/sidenav";
import { AppBackground } from "./AppBackground";
import { MobileTabBar } from "./MobileTabBar";
import { SideNav } from "./SideNav";
import { hidesGlobalNav } from "./navItems";

/**
 * 셸의 골격 — 배경 슬롯 · 내비 · 콘텐츠 영역 (001 FR-030~034 · `screens.md §3`).
 *
 * <p><b>거의 모든 라우트에서 이 컴포넌트는 아무 판단도 하지 않는다.</b> 내비 영역과 콘텐츠
 * 영역으로 나뉜다는 사실은 셸의 구조이고 화면이 그것을 손대지 않는다(001 FR-030).
 *
 * <p>⚠️ <b>예외는 랜딩(S12) 하나다</b>(010 FR-016 · 001 FR-030 정정). 랜딩은 앱 화면이 아니라
 * <b>앱으로 들어가는 문</b>이라 전역 내비를 그리지 않는다. 근거는 둘이다.
 *
 * <ol>
 *   <li>아직 아무것도 고르지 않은 사람에게 주식·랭킹·검색 항목은 갈 곳이 아니다. 랜딩은
 *       자기 상단 바로 들어가는 길을 갖는다.</li>
 *   <li><b>64px 레일이 지구본을 화면 중앙에서 32px 밀어낸다.</b> 배경 슬롯이 레일을 비켜서
 *       있어야 좌표가 맞으므로(`sm:left-16`), 레일이 있는 채로는 지구본이 소개 화면의 가운데에
 *       서지 못한다.</li>
 * </ol>
 *
 * <p><b>내비를 조건부로 <i>그리지 않는다</i>. 아예 렌더하지 않는다.</b> 레일 안에서 이른
 * 반환을 하면 훅은 그대로 돌아 랜딩에서 환율 조회(`useFx`)가 나간다 — 랜딩이 쓰지 않는 값이다.
 *
 * <p><b>클라이언트 경계는 이 껍데기까지다.</b> `children`은 서버에서 렌더된 그대로 통과하므로
 * 화면들은 서버 컴포넌트로 남는다(`AGENTS.md §8`). 내비 둘은 이미 `usePathname`을 쓰는
 * 클라이언트 컴포넌트여서 새로 내려간 것도 없다.
 */
export function ShellFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const bare = hidesGlobalNav(pathname);

  /*
   * 레일이 펼쳐졌나 (2026-09-14 오너 요청 · `lib/sidenav`).
   *
   * **비우는 자리와 지구본 슬롯의 경계가 레일 폭을 따라간다.** 세 값이 한 곳에서 오는 것이
   * 요점이다 — 폭이 하나였을 때는 주석으로 *"두 값이 같아야 한다"*고 적어 두었는데, 접힘·펼침
   * 둘이 되면서 손으로 맞출 수 있는 수를 넘었다.
   *
   * **랜딩에서는 읽어도 쓰지 않는다.** 그 화면에는 레일이 없으므로 비켜설 대상도 없다.
   */
  const railOpen = useSideNavStore((s) => s.open);
  const rail = railOpen ? RAIL.open : RAIL.closed;

  return (
    /*
      **`relative`는 배경 층을 위한 것이다**(2026-09-10). `AppBackground`가 `absolute inset-0`으로
      이 상자를 덮어 **문서 전체 높이**를 얻는다 — 흐름 안에 있는 자식이 콘텐츠 영역 하나라
      이 상자의 높이가 곧 문서의 높이다. 그전에는 하늘이 `칸 수 × 100svh`를 스스로 적었는데,
      칸이 뷰포트보다 길어지는 화면에서 문서가 그보다 길어져 맨 아래 칸의 하늘이 사라졌다.

      z-index가 없으므로 쌓임 문맥을 만들지 않는다 — 안의 `z-0`·`z-20`·`z-30`·`z-50`은 여전히
      문서 루트의 층 표(`screens.md §3`)에 그대로 놓인다. `fixed`인 것들(지구본 슬롯·레일·탭 바·
      가림막)도 이 상자에 매이지 않는다(transform·filter가 없다).
    */
    <div className="relative">
      {/*
        배경 지구본 슬롯 (005 FR-028). 클릭 대상이 아니다(`screens.md §3`).

        **`padding`이 아니라 박스 자체를 옮긴다.** 엔진의 `resizeToHost()`가
        `parent.clientWidth`를 읽는데 `clientWidth`에는 padding이 포함되므로 `sm:pl-16`으로는
        폭이 줄지 않는다. 그러면 투영 중심은 뷰포트 중앙인데 캔버스는 레일을 뺀 폭으로
        오른쪽에 붙어, 그려진 지구본이 반대 방향으로 어긋난다.

        **랜딩에서는 비켜서지 않는다** — 레일이 없으므로 비켜설 대상도 없다.
      */}
      {/*
        랜딩의 하늘 — 마지막 칸 앞까지 우주, 마지막 칸은 대낮 (2026-09-09 오너 요청 ⑭ ·
        2026-09-10 요청 ㉑).

        ⚠️ **여기 있는 이유는 하나다 — 지구본이 이 위에 와야 한다.** 처음에는 히어로 안에
        두었는데, `main`이 `z-20`이라 그 안의 무엇이든 `z-0`인 배경 슬롯보다 **위**에 그려진다.
        그래서 잠긴 지구본이 검정에 덮여 뒤에 있는 것처럼 보였다(오너: *"지구본이 배경보다 뒤에
        있어서 별로야"*). 두 슬롯을 **형제로 두고 순서로 가른다** — 하늘이 먼저, 지구본이
        다음이다. z를 새로 만들지 않는 것이 요점이다(`screens.md §3`의 표에 배경은 0 하나뿐이다).

        **그린 것은 `AppBackground`가 갖는다.** 셸이 아는 것은 "그 층이 지구본보다 먼저 오고,
        문서 전체를 덮는다"와 **어느 변종인가** 둘이다. 문서 전체를 덮게 하는 것이 바깥 상자의
        `relative`다(위 주석).

        **모든 화면이 같은 바닥을 쓴다**(2026-09-14). 2026-09-11에 바닥이 전부 밤이 되었으므로
        랜딩만 하늘을 까는 구분이 사라졌다. 랜딩에만 남는 것은 노을빛 구름 한 겹이고, 그것은
        경로가 아니라 **변종**이 정한다 — 셸이 이미 `bare`로 랜딩을 알고 있다.
      */}
      <AppBackground variant={bare ? "landing" : "app"} />

      {/*
        랜딩의 가림막 — 지구본이 그려질 준비를 마칠 때까지 (010 FR-020 · `LandingLoader`).

        ⚠️ **여기 있는 이유는 `AppBackground`와 정반대다.** 하늘은 지구본 **뒤로** 가야 해서
        배경 슬롯 앞에 놓였고, 가림막은 **모든 것 위로** 가야 한다(전체화면 z-50 ·
        `screens.md §3`). 그런데 랜딩 트리 안에 두면 `main`이 `z-20`으로 쌓임 문맥을 만들어
        **그 안의 `z-50`이 밖으로 나오지 못한다** — 다이얼로그(40)와 툴팁(40) 아래로 들어간다.
        층을 실제로 갖는 자리는 `main`의 형제뿐이므로 셸이 놓는다.

        **그린 것은 랜딩이 갖는다.** 셸이 아는 것은 "랜딩이고, 이 층이 맨 위다"뿐이다 —
        무엇을 기다리는지도 어떻게 걷히는지도 그 컴포넌트의 사정이다.

        **랜딩 밖에서는 렌더하지 않는다.** 다른 22개 화면은 지구본이 흐린 배경이라
        (005 FR-028) 지형이 늦게 와도 화면이 완성되지 않은 것으로 보이지 않는다.
      */}
      {bare && <LandingLoader />}

      <div
        id="globe-backdrop"
        aria-hidden
        /*
          레일이 접히고 펼쳐지는 동안 경계도 함께 움직인다. 엔진이 매 프레임 이 상자의
          `clientWidth`를 읽으므로(`lib/globe/engine.ts`) 전환에 시간을 주면 지구본이 따라
          미끄러지고, 즉시 바꾸면 한 프레임에 툭 밀린다. 레일의 `transition-[width]`와 같은
          길이·커브여야 둘이 어긋나 보이지 않는다.
        */
        className={
          "pointer-events-none fixed inset-y-0 left-0 right-0 z-0 transition-[left] " +
          RAIL_SHIFT +
          " " +
          (bare ? "" : rail.inset)
        }
      />

      {/* 640px 이상 좌측 레일. 미만에서는 아래 MobileTabBar가 대신한다. */}
      {!bare && <SideNav />}

      {/* 콘텐츠 영역. 비우는 자리와 레일 폭은 `RAIL`의 같은 줄에서 온다. */}
      <div
        className={
          "flex min-h-screen flex-col transition-[padding] " +
          RAIL_SHIFT +
          " " +
          (bare ? "" : rail.pad)
        }
      >
        {bare ? (
          /*
            랜딩은 폭과 여백을 자기가 정한다 — 절마다 sticky 두 열의 폭이 다르고, 히어로는
            뷰포트를 가득 쓴다. 셸이 최대 폭과 여백을 걸면 그 안에서 다시 음수 여백으로
            되돌리게 되고, 되돌리는 값이 셸의 값과 어긋나는 순간 가로 스크롤이 생긴다.
          */
          <main className="relative z-20 w-full grow">{children}</main>
        ) : (
          /*
            콘텐츠 최대 폭은 화면 단계마다 다르다(001 FR-034). 한 값으로 두면 좁은 데스크톱에서는
            넘치고 넓은 화면에서는 늘어진다.

            1024 미만 · 세로 스택 → 1024로 묶는다(읽기 폭)
            xl(1280~1439) · 3열이 겨우 들어가는 폭 → 1200
            wide(1440~) · 설계 프레임 → 1440

            `wide`는 `globals.css`의 `--breakpoint-wide`가 만든다.
          */
          <main className="relative z-20 mx-auto w-full max-w-[1024px] grow px-4 py-6 xl:max-wide:max-w-[1200px] wide:max-w-[1700px]">
            {children}
          </main>
        )}
      </div>

      {/*
        640px 미만 하단 탭 바. 자기 높이만큼의 여백도 자기가 만든다.

        ⚠️ **경계가 여기 있는 이유.** 탭 바는 종목 상세에서 주문 바에 자리를 넘기는데
        (001 FR-033), 그 판정이 `?company=`를 읽는 일이 되면서 `useSearchParams`를 쓰게 됐다
        (`navItems.hidesTabBar`). 전역 셸에서 경계 없이 그것을 쓰면 **정적으로 미리 그려지던
        화면이 전부 클라이언트 렌더로 내려간다**(`AGENTS.md §8`). 경계를 탭 바 하나에 두면
        나머지는 그대로 서버에서 나간다.

        `fallback`이 `null`인 것은 맞다 — 탭 바는 640px 미만에서만 보이는 고정 요소라
        한 프레임 늦게 서도 그 위 콘텐츠가 밀리지 않는다.
      */}
      <Suspense fallback={null}>
        <MobileTabBar />
      </Suspense>
    </div>
  );
}
