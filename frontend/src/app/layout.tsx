import type { Metadata } from "next";
// 자체 호스팅 + dynamic subset — 필요한 unicode-range 청크만 내려받는다.
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import { LoginDialog } from "@/components/shell/LoginDialog";
import { MobileTabBar } from "@/components/shell/MobileTabBar";
import { SideNav } from "@/components/shell/SideNav";
import { TutorialOverlay } from "@/components/shell/TutorialOverlay";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "펭귄밀크",
  description: "뉴스가 어느 업종·종목으로 이어지는지 모의 투자로 확인합니다.",
};

/**
 * 전역 셸 (001 FR-030·031·032 · `screens.md §3`).
 *
 * **셸은 내비 영역과 콘텐츠 영역 둘로 항상 나뉜다.** 라우트에 따라 켜고 끄지 않는다 —
 * 화면마다 달라지는 것은 콘텐츠 영역 안쪽뿐이다. 그래서 화면 컴포넌트는 셸을 손대지 않는다.
 *
 * 예전에는 상단에 sticky 헤더 알약이 있었다(001 T062). 그 알약이 상단 여백까지 합쳐 약 76px을
 * 쓰는데 모든 화면에서 반복적으로 소모되었으므로, 좌측 레일로 옮겨 세로를 콘텐츠에 넘겼다.
 *
 * **스크롤은 문서가 소유한다.** 콘텐츠 영역을 `overflow-y-auto` 컨테이너로 만드는 방식은
 * 택하지 않았다 — Next.js의 스크롤 복원이 문서 스크롤을 전제로 동작해 화면을 옮길 때 위치가
 * 어긋나고, `position: fixed` 자식은 자체 스크롤로 바꾸어도 여전히 뷰포트를 기준으로 붙어서
 * 얻는 것이 없다.
 *
 * z-index는 `screens.md §3` 표가 진실이다 — 배경 0 · 콘텐츠 20 · 내비/푸터 30 ·
 * 다이얼로그 40 · 컷인 45 · 전체화면 50. **z-30 층에 내비·탭 바·브리핑 시트·주문 바·푸터가
 * 함께 있으므로 서로 겹치지 않게 배치한다** — 층 안에서 임의 z 값으로 순서를 만들지 않는다.
 */
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body className="bg-void text-ink">
        <Providers>
          {/*
            배경 지구본 슬롯 (005 FR-028). 클릭 대상이 아니다(§3).

            **`padding`이 아니라 박스 자체를 옮긴다.** 엔진의 `resizeToHost()`가
            `parent.clientWidth`를 읽는데 `clientWidth`에는 padding이 포함되므로 `sm:pl-16`으로는
            폭이 줄지 않는다. 그러면 투영 중심은 뷰포트 중앙인데 캔버스는 레일을 뺀 폭으로
            오른쪽에 붙어, 그려진 지구본이 반대 방향으로 어긋난다.
          */}
          <div
            id="globe-backdrop"
            aria-hidden
            className="pointer-events-none fixed inset-y-0 left-0 right-0 z-0 sm:left-16"
          />

          {/* 640px 이상 좌측 레일. 미만에서는 아래 MobileTabBar가 대신한다. */}
          <SideNav />

          {/* 콘텐츠 영역. `sm:pl-16`은 SideNav의 `w-16`과 같은 값이어야 한다. */}
          <div className="flex min-h-screen flex-col sm:pl-16">
            {/*
              콘텐츠 최대 폭은 화면 단계마다 다르다(001 FR-034). 한 값으로 두면 좁은 데스크톱에서는
              넘치고 넓은 화면에서는 늘어진다.

              1024 미만 · 세로 스택 → 1024로 묶는다(읽기 폭)
              xl(1280~1439) · 3열이 겨우 들어가는 폭 → 1200
              wide(1440~) · 설계 프레임 → 1440

              `wide`는 `globals.css`의 `--breakpoint-wide`가 만든다.
            */}
            {/*
              하단 면책 문구를 두지 않는다(001 FR-013 · 2026-09-03 오너 결정).
              001 FR-013(GL-04)이 요구하던 문구이고 `FooterSlot`이 브리핑 패널과 겹치지 않게
              비켜서던 장치였는데, 문구 자체가 없어지면서 둘 다 필요가 없어졌다.
              랭킹 화면의 `RankingDisclaimer`(001 FR-014)는 그대로 남는다.
            */}
            <main className="relative z-20 mx-auto w-full max-w-[1024px] grow px-4 py-6 xl:max-w-[1200px] wide:max-w-[1440px]">
              {children}
            </main>
          </div>

          {/* 640px 미만 하단 탭 바. 자기 높이만큼의 여백도 자기가 만든다. */}
          <MobileTabBar />

          {/*
            둘러보기 포털 — `TutorialOverlay`가 여기로 포털한다. z는 40이다(§3).

            **이 층에서 가장 먼저 그린다.** 같은 층에서는 나중에 그려지는 쪽이 위이므로
            다이얼로그와 툴팁이 둘러보기 위에 선다. **사용자가 열어서 나온 것이 안내보다 위다** —
            4단계가 "ⓘ를 누르면 읽을 수 있어요"라고 해 놓고 그 툴팁을 자기 딤 아래에 묻으면
            화면이 시킨 것을 화면이 가린다.

            포인터는 가로채지 않는다 — 덮는 상자가 `pointer-events-none`이고 말풍선만
            되살린다(§3 "z가 높다고 클릭까지 가져가면 안 된다").
          */}
          <div id="tour-root" className="pointer-events-none relative z-40" />
          <TutorialOverlay />

          {/* 다이얼로그 포털 — LoginDialog·거래 다이얼로그가 여기로 포털한다. */}
          <div id="dialog-root" className="relative z-40" />

          {/*
            툴팁 포털 — `ui/Tooltip`이 여기로 포털한다. z는 다이얼로그와 같은 40이다(§3).

            **`#dialog-root` 뒤에 있어야 한다.** 같은 층에서는 나중에 그려지는 쪽이 위이고,
            다이얼로그 안의 트리거에도 툴팁이 붙는다. 앞에 두면 그 툴팁이 시트 밑으로 들어간다.

            **잘리는 상자 밖이라는 것이 이 자리의 전부다.** 좌측 레일의 항목 목록은
            `overflow-y-auto`라 안에서 그린 툴팁을 가로로 잘라 내고, 레일의 `glass`가 쓰는
            `backdrop-filter`가 fixed 자손의 컨테이닝 블록을 만들어 `position: fixed`로도
            빠져나오지 못한다(§3 ⚠️).

            포인터를 가로채지 않는다 — 툴팁이 그 아래 트리거의 호버를 끊으면 깜빡인다(§3).
          */}
          <div id="tooltip-root" className="pointer-events-none relative z-40" />

          {/* 전역에 하나. `auth:required`를 듣는 유일한 구독자다(FR-007) —
              003 주문 패널·004 랭킹·포트폴리오가 쏘는 이벤트가 여기로 모인다. */}
          <LoginDialog />
        </Providers>
      </body>
    </html>
  );
}
