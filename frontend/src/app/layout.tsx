import type { Metadata } from "next";
import { Suspense } from "react";
// 자체 호스팅 + dynamic subset — 필요한 unicode-range 청크만 내려받는다.
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import { Analytics } from "@/components/shell/Analytics";
import { ConsentBanner } from "@/components/shell/ConsentBanner";
import { LoginDialog } from "@/components/shell/LoginDialog";
import { ShellFrame } from "@/components/shell/ShellFrame";
import { TutorialOverlay } from "@/components/shell/TutorialOverlay";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "펭귄밀크 · 뉴스로 배우는 모의투자",
  description: "뉴스가 어느 업종·종목으로 이어지는지 모의 투자로 확인합니다.",
};

/**
 * 전역 셸 (001 FR-030·031·032 · `screens.md §3`).
 *
 * **셸의 골격은 `ShellFrame`이 갖는다.** 배경 슬롯·내비·콘텐츠 영역이 그 안에 있고, 이 파일에
 * 남은 것은 문서 골격과 포털 뿌리, 그리고 전역에 하나뿐인 구독자다. 그렇게 나눈 이유는 하나다 —
 * **랜딩(S12)이 전역 내비를 그리지 않는다**(010 FR-016 · 001 FR-030 정정). 그 판단은
 * `usePathname`을 요구하므로 클라이언트에서만 할 수 있는데, 이 파일을 클라이언트로 내리면
 * 문서 골격까지 함께 내려간다. `children`은 `ShellFrame`을 서버 렌더된 그대로 통과한다.
 *
 * **스크롤은 문서가 소유한다.** 콘텐츠 영역을 `overflow-y-auto` 컨테이너로 만드는 방식은
 * 택하지 않았다 — Next.js의 스크롤 복원이 문서 스크롤을 전제로 동작해 화면을 옮길 때 위치가
 * 어긋나고, `position: fixed` 자식은 자체 스크롤로 바꾸어도 여전히 뷰포트를 기준으로 붙어서
 * 얻는 것이 없다. **랜딩의 sticky 열이 이 결정에 기대고 있다** — 스크롤 컨테이너가 문서여야
 * `position: sticky`가 뷰포트를 기준으로 붙는다.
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
          <ShellFrame>{children}</ShellFrame>

          {/*
            화면 안내 포털 — `TutorialOverlay`가 여기로 포털한다. z는 40이다(§3).

            **이 층에서 가장 먼저 그린다.** 같은 층에서는 나중에 그려지는 쪽이 위이므로
            다이얼로그와 툴팁이 화면 안내 위에 선다. **사용자가 열어서 나온 것이 안내보다 위다** —
            4단계가 "ⓘ를 누르면 읽을 수 있어요"라고 해 놓고 그 툴팁을 자기 딤 아래에 묻으면
            화면이 시킨 것을 화면이 가린다.

            포인터는 가로채지 않는다 — 덮는 상자가 `pointer-events-none`이고 말풍선만
            되살린다(§3 "z가 높다고 클릭까지 가져가면 안 된다").
          */}
          <div id="tour-root" className="pointer-events-none relative z-40" />
          {/*
            ⚠️ **경계가 필요한 이유.** 안내 4·5단계는 종목 상세에 사는데, 목록과 상세가 한
            주소로 합쳐지면서 그 판정이 `?company=`를 읽는 일이 됐다(`TOUR_AREA.stock`).
            전역 셸에서 경계 없이 `useSearchParams`를 쓰면 **정적으로 미리 그려지던 화면이
            전부 클라이언트 렌더로 내려간다**(`AGENTS.md §8`). 경계를 이 하나에 두면 나머지는
            그대로 서버에서 나간다.

            `fallback`이 `null`인 것은 맞다 — 오버레이는 포털로 나가고 처음에는 아무것도
            그리지 않는다.
          */}
          <Suspense fallback={null}>
            <TutorialOverlay />
          </Suspense>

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

        {/*
          방문 기록 수집 — 묻는 쪽(`ConsentBanner`)과 실제로 붙는 태그(`Analytics`)가 나뉘어
          있고, 둘이 `lib/analytics`의 같은 값을 본다. **동의하기 전에는 태그가 문서에 없다.**

          `Providers` 밖이다: 쿼리 캐시도 세션도 보지 않으므로 계측이 앱 트리에 얹혀 갈
          이유가 없다. 배너는 `#dialog-root`(z-40)로 포털하므로 여기 순서와 무관하다.
        */}
        <ConsentBanner />
        <Analytics />
      </body>
    </html>
  );
}
