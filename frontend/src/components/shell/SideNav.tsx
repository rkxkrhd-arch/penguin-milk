"use client";

import Link from "next/link";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useFx } from "@/lib/fx";
import { useLoginHref } from "@/lib/loginHref";
import { markShellReady } from "@/lib/perf";
import { useAuth } from "@/lib/session";
import {
  RAIL,
  RAIL_FOOTER_SLOT,
  RAIL_ICON_SLOT,
  RAIL_ROW,
  RAIL_SHIFT,
  useSideNavStore,
} from "@/lib/sidenav";
import { useTourStore } from "@/lib/tutorial/store";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tooltip } from "@/components/ui/Tooltip";
import { AccountMenu } from "./AccountMenu";
import { LoginIconLink } from "./LoginIconLink";
import {
  LOCKED_HINT,
  NAV_ITEMS,
  RAIL_TOGGLE_LABEL,
  TOUR_ENTRY_ITEM,
  isActive,
} from "./navItems";

/**
 * 좌측 세로 내비 (001 FR-010·012·030~033 · `screens.md §3`).
 *
 * <p><b>셸은 내비 영역과 콘텐츠 영역으로 항상 나뉜다.</b> 이 레일은 라우트와 무관하게 서 있고,
 * `ShellFrame`이 그 폭을 비워 둔다. <b>두 값은 `lib/sidenav`의 {@link RAIL} 하나에서 온다</b> —
 * 폭이 접힘·펼침으로 둘이 된 뒤로는 손으로 맞춰 둘 수 있는 값이 아니다.
 *
 * <p><b>`fixed`이고 스크롤은 문서가 소유한다</b>(001 FR-032). 콘텐츠 영역을 자체 스크롤
 * 컨테이너로 만드는 방식은 택하지 않았다 — Next.js의 스크롤 복원이 어긋나는 데다,
 * `position: fixed` 자식은 그래도 뷰포트를 기준으로 붙어서 얻는 것이 없다.
 *
 * <p>여기서 <b>총 평가자산을 그리지 않는다</b>(001 FR-011). 금액은 뉴스 화면의
 * 지갑 요약 카드에 있다. 그래서 이 컴포넌트는 지갑을 부르지 않고, 주식·랭킹·검색 화면에서
 * `auth/me` → `wallet` 워터폴이 사라진다.
 *
 * <p><b>환율 지연 배지도 그리지 않는다</b>(2026-09-04 오너 결정). 마지막 성공값으로 버티는
 * 중이라는 사실은 <b>그 값을 실제로 쓰는 자리</b>에서 알린다 — 지갑 카드 둘(뉴스·지갑 화면)과
 * 환율 라벨, 거래 확인·결과 다이얼로그. 레일에서는 어느 숫자에 붙는 경고인지 알 수 없는 채
 * 전 화면에 상시로 서 있었다. 001 FR-019의 고지 자체는 남는다.
 *
 * <p>그래도 이 컴포넌트는 <b>여전히 `useFx()`를 부른다</b> — 값을 그려서가 아니라
 * `shell:ready`가 환율 로딩을 기다리기 때문이다(001 SC-009 ①). 안 쓰는 훅으로 보고 지우면
 * 셸 준비 신호가 인증만 보고 일찍 떨어진다.
 *
 * <p><b>레일 자체는 잘라 내지 않는다.</b> 스크롤 상자는 토글과 항목 목록, 그리고 그 아래
 * 바닥에 붙는 화면 안내({@link TourRow})까지다 — 이유는 아래 목록 위 주석에 있다.
 *
 * <h2>접힘과 펼침 (2026-09-14 오너 요청)</h2>
 *
 * <p><b>맨 위 자리가 브랜드 마크에서 토글 버튼으로 바뀌었다.</b> 그전까지 그 자리는 랜딩(`/`)으로
 * 가는 링크였다. 같은 요청에서 <b>로그인한 사람은 랜딩에 머물지 않게 되었으므로</b>
 * ({@link ../landing/SignedInRedirect}) 그 링크가 데려갈 곳이 로그인 사용자에게는 이미 없다.
 * 랜딩으로 돌아가는 길은 로그아웃·탈퇴가 계속 갖는다(`AccountMenu`).
 *
 * <p><b>접힌 모습이 지금까지의 레일이다.</b> 폭 64px에 아이콘만 서고, 이름은 `sr-only`와
 * 툴팁이 나눠 갖는다(`screens.md §3` — *"아이콘만 두고 이름은 보조 기술에 준다"*). 마우스
 * 사용자가 이름을 받을 곳이 툴팁밖에 없다는 것이 그 툴팁이 있는 이유다.
 *
 * <p><b>펼치면 그 이름이 버튼 안으로 들어온다.</b> 그래서 <b>펼친 상태에서는 툴팁을 씌우지
 * 않는다</b>({@link RailTip}) — 같은 말을 눈에 두 번 내놓게 되고, 툴팁 패널은 `aria-hidden`이라
 * 보조 기술에는 아무것도 더해 주지 않는다. 같은 이유로 이름은 `sr-only`와 보이는 글자 중
 * <b>한쪽만</b> 갖는다. 둘 다 두면 접근 가능한 이름이 "뉴스 뉴스"가 된다.
 *
 * <p>⚠️ <b>토글 버튼만 예외다 — 펼쳐도 글자를 내놓지 않는다</b>(2026-09-14 오너 요청 ②).
 * 항목의 이름은 어디로 가는지를 말하지만 `사이드바 접기`는 <b>방금 누른 것을 되풀이하는 말</b>이라
 * 펼친 레일 맨 위에 한 줄을 차지할 값이 없다. 이름이 눈에 보이지 않으므로 이 버튼은
 * <b>접혔든 펼쳤든 툴팁을 갖는다</b> — 아이콘만 있는 것에서 툴팁을 걷으면 마우스 사용자가
 * 이름을 받을 곳이 사라진다(`AGENTS.md §6`).
 *
 * <h3>⚠️ 아이콘은 접고 펴는 내내 제자리에 있어야 한다</h3>
 *
 * <p>처음에는 <b>접힌 레일에만 가로 여백이 없고</b> 항목이 `justify-center`로 가운데 섰다.
 * 끝 상태의 좌표는 양쪽 다 맞았지만 <b>접는 동안 아이콘이 튀었다</b>(2026-09-14 오너 보고) —
 * 폭만 시간을 두고 줄어들고 여백과 정렬은 그 자리에서 바뀌므로, 아직 224px인 레일의 한가운데
 * (112px)로 아이콘이 먼저 뛴 다음 32px까지 미끄러져 온다.
 *
 * <p>그래서 <b>기하를 두 모습에서 같게 만들었다.</b> 가로 여백(`px-3`)은 항상 있고, 줄은 언제나
 * 폭을 채우며(`w-full`), 아이콘은 왼쪽에 붙은 40px 칸({@link IconSlot}) 안에 선다. 아이콘 중심은
 * <b>레일 폭과 무관하게</b> 왼쪽에서 12 + 20 = 32px이다 — 접힌 폭 64px의 가운데와 같은 값이라
 * 접힌 모습은 그대로이고, 애니메이션 중에 움직일 이유도 없다.
 *
 * <p><b>오른쪽 여백은 줄이 아니라 이름이 갖는다</b>({@link RowLabel}). 줄에 `pr-3`을 주면 펼치기
 * 시작하는 순간 안쪽 폭이 40px 칸보다 좁아지고, 항목 목록이 `overflow-y-auto`라 <b>가로
 * 스크롤바가 한 번 깜빡인다</b>(한 축이 `visible`이 아니면 다른 축도 `auto`다 — 아래 상자 주석).
 *
 * <p>툴팁은 `#tooltip-root`로 포털한다 — 아래 목록이 `overflow-y-auto`라 안에서 그리면
 * 레일 폭에서 가로로 잘리고, 레일의 `glass`(`backdrop-filter`) 때문에 `position: fixed`로도
 * 빠져나오지 못한다(`screens.md §3` ⚠️ — 계정 메뉴가 그 경계에서 사라졌던 그 문제다).
 *
 * <p>640px 미만에서는 {@link MobileTabBar}가 대신한다. 둘 다 `aria-label="전역"`이지만
 * 감춰진 쪽은 `display:none`이라 접근성 트리에서 빠지므로 한 번에 하나만 노출된다.
 * <b>탭 바에는 토글이 없다</b> — 가로 바라 접고 펼 폭이 없고, 이름은 이미 아이콘 아래에 있다.
 */
export function SideNav() {
  const pathname = usePathname() ?? "/";
  const { authenticated, nicknameConfirmed, user, isLoading: authLoading } = useAuth();
  // `stale`을 꺼내지 않는다 — 레일은 환율을 그리지 않는다(위 문서 주석). 남은 것은
  // `shell:ready`가 기다릴 로딩 신호뿐이라 `useFx()` 호출 자체는 그대로 있어야 한다.
  const { isLoading: fxLoading } = useFx();
  const loginHref = useLoginHref();
  const open = useSideNavStore((s) => s.open);
  const toggle = useSideNavStore((s) => s.toggle);
  const toggleLabel = open ? RAIL_TOGGLE_LABEL.open : RAIL_TOGGLE_LABEL.closed;

  /*
   * `shell:ready`가 기다리는 것은 **인증과 환율뿐**이다(001 SC-009 ①). 지갑은 이제 이 셸이
   * 부르지 않으므로 여기서 기다릴 대상이 아니다. 001 SC-009의 1초 예산은 지갑 요약 카드의
   * `asset:ready`가 이어받는다.
   */
  const settled = !authLoading && !fxLoading;
  useEffect(() => {
    if (settled) markShellReady();
  }, [settled]);

  return (
    <nav
      aria-label="전역"
      /*
        ⚠️ **가로 여백은 레일이 아니라 안쪽 두 상자가 갖는다**(항목 목록과 하단 칸). 레일에 걸면
        활성 항목의 강조 막대가 갈 자리가 없다 — 막대는 레일의 왼쪽 **모서리**에 붙어야 하는데,
        목록 상자가 `overflow-y-auto`라 그 상자 밖(음수 x)으로 나간 것은 잘려서 보이지 않는다.
        여백을 상자 안으로 내리면 막대의 자리(`-left-3`)가 상자의 왼쪽 끝 0px이 된다.

        폭 전환에 시간을 주는 이유는 배경 지구본이다. 엔진이 매 프레임 슬롯의 `clientWidth`를
        읽으므로(`lib/globe/engine.ts`) 슬롯이 애니메이션되면 지구본도 따라 움직인다 —
        폭을 즉시 바꾸면 지구본이 한 프레임에 툭 밀린다. `motion-reduce`에서는 끈다(§3 접근성).
      */
      /*
        바탕은 `glass`가 아니라 `rail`이다(2026-09-15 오너 요청). 레일은 늘 같은 구조물이므로
        자기 색을 갖는다 — 페이지 바탕보다 한 단 밝고 카드보다 한 단 어둡다(`globals.css`의
        표면 사다리). `glass`를 그대로 쓰지 않는 이유가 그 한 단이다.

        ⚠️ **색은 자기 것이되 반투명하다**(2026-09-17 오너 요청 — *"외곽선은 같은데 반투명하지
        않아"*). 그래서 `backdrop-blur`가 함께 있어야 한다. 2026-09-15에 `glass`를 걷어낸 이유가
        *"레일 뒤로 지구본이 지나가면 밝기가 그때그때 달라진다"*였는데, 뒤를 흐리면 그것이
        움직이는 그림이 아니라 느린 번짐이 된다. **blur만 빼면 그 지적이 그대로 돌아온다.**
        값은 `glass`와 같게 맞춘다 — 레일과 카드가 다른 세기로 흐리면 경계에서 어긋나 보인다.

        ⚠️ **오른쪽 경계선은 `border`가 아니라 `box-shadow`다**(2026-09-15). `border-r`을 주면
        `box-sizing: border-box` 때문에 <b>안쪽 폭이 1px 줄어든다.</b> 접힌 레일은 64px이고
        가로 여백 24px을 빼면 정확히 아이콘 칸 40px이라, 그 1px에 칸이 넘쳐 아래 `overflow-y-auto`
        상자가 **가로 스크롤바를 띄웠다** — 레일 하단에 흰 막대가 가로질러 섰다(오너 보고).
        그림자는 자리를 차지하지 않으므로 같은 선을 그리면서 안쪽 폭을 건드리지 않는다.

        ⚠️ **윗변의 빛은 `sheen` 유틸이 아니라 이 안에 적는다**(2026-09-17). 그 유틸도
        `box-shadow`라 함께 주면 뒤에 오는 쪽이 오른쪽 경계선을 덮는다. 레일은 선이 두 개
        필요한 유일한 표면이라 여기서 한 줄에 적는다 — 값은 같은 토큰을 쓰므로 카드와 같은
        빛을 받는다.
      */
      className={
        "fixed inset-y-0 left-0 z-30 hidden flex-col bg-rail py-4 transition-[width] sm:flex " +
        "backdrop-blur-[22px] backdrop-saturate-[120%] " +
        "shadow-[inset_0_1px_0_var(--color-glass-sheen),1px_0_0_0_var(--color-glass-border)] " +
        RAIL_SHIFT +
        " " +
        (open ? RAIL.open.width : RAIL.closed.width)
      }
    >
      {/*
        ⚠️ **`overflow-y-auto`는 레일이 아니라 이 상자에 건다.** 레일 전체에 걸면 세로만 자르는
        것이 아니다 — 한 축이 `visible`이 아니면 다른 축의 `visible`도 `auto`로 계산되므로
        (CSS Overflow §3) 가로도 함께 잘리고, 레일 폭 밖으로 펼쳐지는 계정 메뉴(`w-40`)가
        레일 경계에서 잘려 보이지 않았다.

        스크롤을 없애는 방식은 택하지 않았다 — 세로가 짧은 화면에서 항목이 넘치면 아래쪽
        항목과 계정 칸에 닿을 방법이 사라진다. 잘려도 되는 것(항목 목록)만 상자에 넣고,
        밖으로 펼쳐져야 하는 것(계정 메뉴)은 상자 밖에 둔다.

        포털로 빼지 않은 이유: 메뉴는 z-30 내비 층에 속한다(`screens.md §3`).
        `#dialog-root`(z-40)로 보내면 다이얼로그 층에 드롭다운이 섞인다.
      */}
      <div className="flex w-full min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3">
        {/*
          **이름은 항상 `sr-only`다** — 펼쳐도 글자를 내놓지 않는다(위 문서 주석).

          ⚠️ **툴팁을 씌우지 않는다**(2026-09-15 오너 요청). 그전에는 `tip`을 고정으로 켜 두어
          커서를 올릴 때마다 *"사이드바 접기"*가 옆에 떴는데, 아이콘이 이미 방향을 말하고 있어
          (`PanelLeftClose`·`PanelLeftOpen`) 그 말이 군더더기였다. 항목의 툴팁과 달리 이 버튼은
          <b>이름을 모를 수 없는</b> 자리다.

          `sr-only`는 남긴다 — 그것이 이 버튼의 접근 가능한 이름이고, 지우면 아이콘만 남아
          보조 기술이 읽을 것이 없어진다(`AGENTS.md §6`).

          ★ **줄 전체를 차지한다**(2026-09-15 오너 요청 — *"로그인처럼 버튼의 폭 크기를 키워
          달라"*). 그전에는 40px 정사각이라 레일 맨 위에 <b>작은 조각 하나</b>가 떠 있었고,
          아래 메뉴 넷과 계정 칸은 모두 줄이라 이 버튼만 다른 종류로 보였다. 이제 셋이 같은
          기하를 쓴다: 줄은 `RAIL_ROW`, 아이콘은 왼쪽에 붙은 `RAIL_ICON_SLOT`이다.

          <b>아이콘 자리가 메뉴와 정확히 겹친다.</b> 같은 칸을 쓰므로 접든 펴든 아이콘 중심이
          왼쪽에서 32px에 선다 — 메뉴 아이콘과 세로로 한 줄이 된다.
        */}
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          /*
            가리켰을 때 도는 색은 레일 전체가 같다(2026-09-15 오너 요청 — *"hover는 active보다
            약한 navy/cyan tint"*). 활성이 시안 채움이고 호버가 회색 채움이면, 같은 줄에서
            두 반응이 서로 다른 말을 한다.
          */
          className={
            RAIL_ROW + " shrink-0 text-ink-dim hover:bg-neon-blue/10 hover:text-neon-blue"
          }
        >
          <span className={RAIL_ICON_SLOT}>
            {open ? (
              <PanelLeftClose aria-hidden className="size-[18px]" />
            ) : (
              <PanelLeftOpen aria-hidden className="size-[18px]" />
            )}
          </span>
          <span className="sr-only">{toggleLabel}</span>
        </button>

        {/*
          접기 컨트롤과 내비를 가르는 선 (2026-09-15 오너 요청). 그전에는 여백 8px만 있어서
          접기 버튼이 <b>첫 번째 메뉴</b>처럼 읽혔다 — 아이콘 네 개가 같은 간격으로 늘어선
          줄에서 맨 위 하나만 성격이 다르다는 것은 보이지 않는다.

          `aria-hidden`이다. 보조 기술에는 이 선이 아니라 `<ul>`이 묶음을 알린다.
        */}
        <div aria-hidden className="my-2 h-px w-full shrink-0 bg-glass-border" />

        {/*
          줄 사이가 6px이다(2026-09-15 오너 요청 — *"메뉴 간 vertical gap은 너무 빽빽하지 않게"*).
          4px에서는 44px짜리 줄 넷이 한 덩어리로 붙어 보이고, 8px이면 세로가 짧은 화면에서
          계정 칸이 먼저 밀린다.
        */}
        <ul className="flex w-full flex-col gap-1.5">
          {NAV_ITEMS.map((item) => (
            <li key={item.href} className="relative flex w-full">
              <NavLink
                item={item}
                active={isActive(pathname, item.href)}
                open={open}
                // 구글 인증만 마치고 닉네임이 없는 사용자에게는 확정을 요구하는 항목을 잠근다(001 FR-003).
                // 비로그인은 잠그지 않는다 — 랭킹은 그 사람에게도 열려 있고(004 FR-005 개정),
                // 보호 화면은 `RequireAuth`가 로그인 다이얼로그를 띄우는 것이 맞다(001 FR-007).
                disabled={item.requiresNickname === true && authenticated && !nicknameConfirmed}
              />
            </li>
          ))}
        </ul>

        {/*
          화면 안내 (2026-09-17 오너 요청 — *"화면 안내 버튼을 사이드바의 바디에 아래쪽 배치,
          푸터 바로 위"*). 그전까지 입구는 뉴스 우측 열의 작은 동그라미와 계정 메뉴 항목
          둘이었는데, 앞엣것은 **뉴스 화면에만** 있었고 뒤엣것은 드롭다운을 열어야 보였다.
          레일은 라우트와 무관하게 서 있으므로 여기가 어느 화면에서나 같은 자리다.

          <b>목록의 마지막 항목이 아니라 바닥에 붙는다</b>(`mt-auto`). 갈 곳이 있는 항목 넷과
          같은 리듬으로 이어 붙이면 다섯 번째 메뉴로 읽힌다 — 이것은 **가는 것이 아니라 여는
          것**이라 계정 칸과 같은 쪽에 서야 한다. 구분선을 하나 더 두지는 않았다: 푸터를 가르는
          선이 바로 아래에 이미 있어서, 하나를 더 넣으면 이 줄만 자기 칸에 갇힌다.

          ⚠️ <b>여백은 이 껍데기가 갖는다.</b> 접힌 레일에서는 아래 `RailTip`이 버튼을 자기
          상자로 한 겹 감싸므로, `mt-auto`를 버튼에 걸면 **감싼 상자가 아니라 그 안쪽이** 내려가
          줄이 바닥에 붙지 않는다(항목이 `<li>`를 쓰는 것과 같은 이유다).
        */}
        <div className="mt-auto flex w-full shrink-0 pt-2">
          <TourRow open={open} />
        </div>
      </div>

      {/*
        위 상자가 `flex-1`로 남은 자리를 먹으므로 이 칸은 `mt-auto` 없이도 바닥에 선다.

        ⚠️ **가운데로 정렬하지 않는다**(2026-09-14 오너 보고 ②). `items-center`는 <b>지금 이
        상자의 폭</b>을 기준으로 가운데를 잡는데, 접는 동안 그 폭이 224에서 64로 줄어드는
        중이라 동그라미가 레일 한가운데(112px)에서 32px까지 미끄러져 온다 — 항목이 겪었던 것과
        같은 문제다. 대신 아래 {@link FooterSlot}이 **왼쪽에 붙은 40px 칸**으로 자리를 잡는다.

        ⚠️ **그 칸이 높이도 갖는다**(2026-09-17 오너 보고). 높이를 안에 든 것에 맡기면 접힘
        40px · 펼침 48px이 되어, 토글할 때마다 이 상자가 8px 자라며 구분선과 그 위가 밀린다.
      */}
      {/*
        내비와 계정 칸을 가르는 선 (2026-09-15 오너 요청 — *"navigation ── divider ── login"*).
        레일 폭 전체를 가로지른다 — 안쪽 여백만큼 물리면 선이 짧아 "구분"이 아니라 장식으로 보인다.
      */}
      <div aria-hidden className="mt-2 h-px w-full shrink-0 bg-glass-border" />

      <div className="flex shrink-0 flex-col gap-2 px-3 pt-3">
        {authLoading ? (
          /*
           * 로그인 버튼을 먼저 그리지 않는다 — 로그인 사용자에게 깜빡임이 보인다(AGENTS.md §3).
           *
           * 동그라미가 40px인 것은 아래 두 갈래와 같은 값이기 때문이다. 36px로 두었더니 인증
           * 응답이 도착하는 순간 한 단 커졌다.
           */
          <FooterSlot>
            <Skeleton radius="full" className="size-10" />
          </FooterSlot>
        ) : authenticated ? (
          /*
           * 프로필 자리. **구글 프로필 이미지가 아니다** — 헌법 VII과 001 FR-005가 표시를
           * 금지하고, 계약의 `UserRef`에도 이미지가 없다. 닉네임에서 만든 아바타가 채운다.
           *
           * 툴팁을 `AccountMenu` 안이 아니라 **여기서** 씌운다. 그 컴포넌트는 레일과 탭 바
           * 양쪽에 붙는데(001 FR-012) 툴팁이 뜨는 방향은 자리마다 다르다 — 어느 쪽인지 아는
           * 것은 배치하는 이쪽이다. 안에 넣으면 방향을 prop으로 받아야 하고, 그건 컴포넌트가
           * 자기가 어디 있는지 알아야 한다는 뜻이다.
           */
          <FooterControl open={open} tip="계정 메뉴">
            <AccountMenu nickname={user?.nickname} expanded={open} />
          </FooterControl>
        ) : (
          <FooterControl open={open} tip="로그인">
            <LoginIconLink href={loginHref} expanded={open} />
          </FooterControl>
        )}
      </div>
    </nav>
  );
}

/**
 * 이름이 눈에 보이면 툴팁은 같은 말을 두 번 하는 것이다 — **접혔을 때만** 씌운다.
 *
 * <p>패널은 `aria-hidden`이라(`ui/Tooltip`) 보조 기술에 더해 주는 것이 없고, 펼친 레일에서는
 * 글자가 이미 버튼 안에 있다. 씌운 채로 두면 커서를 올릴 때마다 옆에 같은 말이 한 번 더 뜬다.
 *
 * <p>조건부로 `<Tooltip>`을 쓰는 대신 이 껍데기를 두는 이유는 호출부다 — 세 자리가 모두
 * 삼항 두 겹이 되고, 그중 하나만 조건을 빠뜨려도 화면은 멀쩡해 보인다.
 */
function RailTip({
  tip,
  content,
  stretch = false,
  children,
}: {
  tip: boolean;
  content: string;
  /**
   * 감싼 상자가 줄의 폭을 먹지 않게 한다 — **줄에 씌울 때는 켠다.**
   *
   * <p>`ui/Tooltip`은 트리거를 `inline-flex shrink-0` 상자로 감싸므로, flex 부모가 보는 자식이
   * 줄에서 그 상자로 바뀐다. 상자의 폭은 내용이 정하고(아이콘 칸 40px), 줄의 `w-full`은 이제
   * <b>자기를 감싼 상자</b>를 가리킨다. 그래서 툴팁이 붙는 순간 줄이 40px로 주저앉는다 —
   * 접기 시작하면 활성 항목의 파란 알약이 레일보다 먼저 접혀 한 번 툭 끊긴다.
   *
   * <p>`ui/Tooltip`이 `anchorStyle`을 두고 있는 이유가 이것이고(자산 구성 막대가 같은 자리에서
   * 조각을 잃었다), 여기서도 같은 것을 쓴다. **고정 스타일을 인라인으로 주는 예외다** —
   * 이 상자에는 클래스를 줄 길이 없다(`AGENTS.md §0`).
   */
  stretch?: boolean;
  children: ReactNode;
}) {
  if (!tip) return <>{children}</>;
  return (
    <Tooltip
      content={content}
      placement="right"
      anchorStyle={stretch ? { width: "100%" } : undefined}
    >
      {children}
    </Tooltip>
  );
}

/** 줄 안의 아이콘 칸 — 기하는 `lib/sidenav`가 갖는다. 높이는 줄(`RAIL_ROW`)이 준다. */
function IconSlot({ children }: { children: ReactNode }) {
  return <span className={RAIL_ICON_SLOT}>{children}</span>;
}

/**
 * 레일 하단의 칸 — **높이를 안에 든 것이 아니라 이 칸이 갖는다**(2026-09-17 오너 보고).
 *
 * <p>하단에는 감싸는 줄이 없어서, 위 {@link IconSlot}을 쓰면 높이가 내용에 따라 달라진다.
 * 접히면 동그라미 하나라 40px이고 펼치면 컨트롤이 `h-12` 줄을 갖고 오므로 48px이다. 레일은
 * 세로 flex라 그 8px에 <b>구분선과 그 위의 모든 것이 밀리고</b>, 폭은 시간을 두고 움직이는데
 * 높이는 그 자리에서 바뀌므로 토글할 때마다 한 칸이 툭 뛰었다.
 *
 * <p>값은 `lib/sidenav`의 {@link RAIL_FOOTER_SLOT}이 갖는다 — 펼친 줄의 높이와 짝이라
 * 한쪽만 고치면 같은 문제가 돌아온다. `sidenav.test`가 그 짝을 맞대 본다.
 */
function FooterSlot({ children }: { children: ReactNode }) {
  return <span className={RAIL_FOOTER_SLOT}>{children}</span>;
}

/**
 * 레일 하단의 컨트롤 한 칸 — 계정 메뉴와 로그인이 같은 것을 쓴다.
 *
 * <p><b>펼쳤을 때는 컨트롤이 스스로 줄을 갖는다</b>(`AccountMenu`·`LoginIconLink`의 `expanded`) —
 * 동그라미와 이름이 한 버튼 안에 있어야 이름을 눌러도 눌린다. 접히면 그 둘은 동그라미 하나로
 * 돌아가고, 자리를 잡는 일은 여기 {@link IconSlot}이 맡는다.
 *
 * <p><b>두 모습 모두 동그라미가 왼쪽에서 32px에 선다.</b> 접혔을 때만 가운데 정렬로 세우면
 * 접는 동안 그 가운데가 224 → 64로 움직이는 값이라 동그라미가 미끄러진다(위 하단 칸 주석).
 *
 * <p><b>높이도 두 모습이 같다</b>({@link FooterSlot}) — 접힌 쪽이 48px 칸 안에 동그라미를
 * 세운다. 이것이 없으면 토글할 때마다 하단 칸이 8px 자라며 레일 전체가 밀린다.
 *
 * <p>툴팁은 접혔을 때만 씌운다 — 펼치면 이름이 이미 버튼 안에 있다({@link RailTip}).
 */
function FooterControl({
  open,
  tip,
  children,
}: {
  open: boolean;
  tip: string;
  children: ReactNode;
}) {
  if (open) return <>{children}</>;
  return (
    <FooterSlot>
      <RailTip tip content={tip}>
        {children}
      </RailTip>
    </FooterSlot>
  );
}

/**
 * 줄의 이름 — 펼치면 보이는 글자, 접히면 `sr-only`.
 *
 * <p><b>둘 다 두지 않는다.</b> 접근 가능한 이름은 내용에서 만들어지므로 보이는 글자 옆에
 * `sr-only`를 남기면 "뉴스 뉴스"로 읽힌다(`AGENTS.md §6`).
 */
function RowLabel({ open, children }: { open: boolean; children: ReactNode }) {
  /*
    `truncate`가 `overflow: hidden`을 걸어 이 글자는 flex 안에서 0까지 줄어든다. 그래서 레일이
    좁아지는 동안 넘치지 않고, **오른쪽 여백(`pr-3`)을 줄이 아니라 여기서 주는 이유**도 그것이다 —
    줄에 주면 펼치기 시작하는 순간 안쪽 폭이 아이콘 칸보다 좁아져 가로 스크롤바가 깜빡인다
    (`SideNav` 문서 주석).
  */
  return <span className={open ? "truncate pr-3 text-sm" : "sr-only"}>{children}</span>;
}

/**
 * 화면 안내를 여는 줄 — 레일 바디의 맨 아래, 푸터 바로 위다 (001 FR-043).
 *
 * <p><b>항목 넷과 같은 기하를 쓴다</b>({@link RAIL_ROW}·{@link IconSlot}·{@link RowLabel}).
 * 레일 안에서 혼자 다른 모양을 가지면 접고 펴는 동안 이 줄만 다르게 움직인다 — 토글 버튼이
 * 40px 정사각이었다가 줄로 바뀐 것이 같은 이유다(위 상자 주석).
 *
 * <p><b>링크가 아니라 버튼이다.</b> 가는 곳이 없고 지금 화면 위에 안내를 연다. 그래서
 * `aria-current`도 활성 막대도 없다 — 이 줄은 "어디에 있는가"를 말하지 않는다.
 *
 * <p>툴팁은 접혔을 때만 씌운다({@link RailTip}) — 펼치면 이름이 이미 줄 안에 있다.
 *
 * <p><b>`data-tour`가 여기 붙는다.</b> 저절로 열린 안내의 묻는 자리가 이 줄을 가리켜
 * *"그만두더라도 이 자리에서 다시 열 수 있어요"*를 말한다(FR-043a). 값은
 * `TOUR_ENTRY_ITEM.tour` 하나에서 오고, 그 상수를 지우면 단계 정의가 먼저 깨진다.
 */
function TourRow({ open }: { open: boolean }) {
  const start = useTourStore((t) => t.start);
  const Icon = TOUR_ENTRY_ITEM.icon;

  return (
    <RailTip tip={!open} content={TOUR_ENTRY_ITEM.label} stretch>
      <button
        type="button"
        onClick={start}
        data-tour={TOUR_ENTRY_ITEM.tour}
        // 가리켰을 때 도는 색은 레일 전체가 같다 — 항목과 토글이 쓰는 것과 같은 옅은 시안이다.
        className={RAIL_ROW + " text-ink-dim hover:bg-neon-blue/10 hover:text-neon-blue"}
      >
        <IconSlot>
          <Icon aria-hidden className="size-[18px]" />
        </IconSlot>
        {/* 아이콘만 있는 버튼의 이름 — `aria-label`로 덮지 않고 내용으로 준다(AGENTS.md §6). */}
        <RowLabel open={open}>{TOUR_ENTRY_ITEM.label}</RowLabel>
      </button>
    </RailTip>
  );
}

/**
 * 활성 표시는 **배경색과 형태 둘 다**로 한다(001 FR-010 · `AGENTS.md §6`).
 * 좌측 강조 막대가 없으면 색만으로 의미를 전달하게 된다.
 *
 * 활성 배경 `neon-blue` 위 글자는 `text-on-accent`다 — 다크의 `neon-blue`(#38bdf8)는 밝아
 * 흰 글자가 2.14:1이다(`globals.css` §2-2 · `AGENTS.md §11`). `text-white`로 되돌리면 미달한다.
 */
function NavLink({
  item,
  active,
  open,
  disabled,
}: {
  item: (typeof NAV_ITEMS)[number];
  active: boolean;
  open: boolean;
  disabled: boolean;
}) {
  const Icon = item.icon;
  // 잠긴 이유는 이름에 붙어 다닌다 — 아래 두 갈래가 같은 문자열을 써야 한다.
  const lockedName = `${item.label} · ${LOCKED_HINT}`;

  if (disabled) {
    /*
     * 잠긴 이유는 **이름에 항상 있다.** 예전에는 네이티브 `title` 속성이 들고 있었는데
     * 그러면 마우스 사용자에게만 보인다 — 이 `<span>`은 포커스를 받지 못하므로 키보드로는
     * 닿을 방법이 아예 없었고, 스크린리더의 `title` 처리도 제각각이다.
     *
     * 그래서 이름 옆에 이유를 붙여 두고, 툴팁은 그 말을 **눈에 보이게** 하는 역할만 한다
     * (`children`이 노드라 패널은 `aria-hidden`이다 — 이으면 같은 말이 두 번 읽힌다).
     * 펼친 레일에서는 그 말이 이미 줄 안에 있으므로 툴팁을 씌우지 않는다.
     */
    return (
      <RailTip tip={!open} content={lockedName} stretch>
        <span
          aria-disabled="true"
          className={RAIL_ROW + " cursor-not-allowed text-ink-faint opacity-50"}
        >
          <IconSlot>
            <Icon aria-hidden className="size-[18px]" />
          </IconSlot>
          <RowLabel open={open}>{lockedName}</RowLabel>
        </span>
      </RailTip>
    );
  }

  return (
    <>
      {active && (
        <span
          aria-hidden
          /*
            레일의 왼쪽 모서리에 붙어야 한다. 레일이 `px-3`을 갖고 이 막대는 그 안쪽 상자를
            기준으로 놓이므로 12px을 되돌린다 — `left-0`으로 두면 막대가 레일 안쪽에 떠서
            강조가 아니라 선 하나로 보인다.
          */
          className="absolute -left-3 top-1/2 h-6 w-0.5 -translate-y-1/2 rounded-r-full bg-neon-blue"
        />
      )}
      <RailTip tip={!open} content={item.label} stretch>
        <Link
          href={item.href}
          aria-current={active ? "page" : undefined}
          className={
            RAIL_ROW +
            (active
              ? " bg-neon-blue text-on-accent"
              : " text-ink-dim hover:bg-neon-blue/10 hover:text-neon-blue")
          }
        >
          <IconSlot>
            <Icon aria-hidden className="size-[18px]" />
          </IconSlot>
          {/* 아이콘만 있는 링크의 이름 — `aria-label`로 덮지 않고 내용으로 준다(AGENTS.md §6). */}
          <RowLabel open={open}>{item.label}</RowLabel>
        </Link>
      </RailTip>
    </>
  );
}
