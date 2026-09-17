"use client";

import { create } from "zustand";

/**
 * 좌측 레일이 펼쳐져 있나 (`screens.md §3` — 내비 · 폭과 경계).
 *
 * <p><b>세 곳이 같은 값을 읽어야 한다.</b> 레일은 자기 폭을, `ShellFrame`은 콘텐츠가 비울
 * 자리와 배경 지구본 슬롯의 왼쪽 경계를 이 값으로 정한다. 하나라도 어긋나면 콘텐츠가 레일
 * 밑으로 들어가거나 지구본이 화면 중앙에서 밀린다(§3 배경 지구본 — 슬롯과 레일은 같은
 * 상자여야 한다). 그래서 폭을 세 파일에 손으로 적지 않고 아래 {@link RAIL}이 갖는다.
 *
 * <p><b>UI 상태만 담는다</b>(`AGENTS.md §4`). 서버가 아는 값이 아니라 사람이 누른 결과다.
 */
interface SideNavState {
  /** 펼쳐져 있나. 접힌 쪽이 기본이다 — 처음 온 사람에게는 지금까지의 화면과 같아야 한다. */
  open: boolean;
  toggle: () => void;
}

/**
 * 레일이 쓰는 폭과, 그 폭만큼 비워 주는 자리.
 *
 * <p><b>완성된 클래스로 적는다</b>(`AGENTS.md §1`) — `sm:pl-${n}`처럼 조립하면 Tailwind가
 * 빌드 때 그 문자열을 보지 못해 클래스가 만들어지지 않는다. 한 줄에 세 값을 나란히 두는 것이
 * 요점이다: 폭을 바꾸는 사람이 비우는 자리와 지구본 경계를 함께 본다.
 */
export const RAIL = {
  closed: { width: "w-16", pad: "sm:pl-16", inset: "sm:left-16", contentLeft: "sm:left-20" },
  open: { width: "w-56", pad: "sm:pl-56", inset: "sm:left-56", contentLeft: "sm:left-60" },
} as const;

/**
 * 레일 폭이 바뀔 때 함께 움직이는 것들의 **길이와 커브**. 무엇이 움직이는지(`left`·`padding`·
 * `width`)는 각자 적고, 시간은 여기 하나에서 옵니다.
 *
 * <p>같은 값을 써야 하는 이유는 배경 지구본입니다. 슬롯과 레일이 다른 속도로 움직이면 그
 * 200ms 동안 지구본이 레일에서 떨어졌다 붙습니다.
 */
export const RAIL_SHIFT = "duration-200 ease-out motion-reduce:transition-none";

/**
 * 레일 한 줄의 모양 — **접힘과 펼침이 같다.**
 *
 * <p>달라지는 것은 레일의 폭뿐이고 줄은 언제나 그 폭을 채운다. 접힌 상태에만 다른 모양을 주면
 * <b>접는 동안 아이콘이 튄다</b>: 폭은 시간을 두고 줄어드는데 여백과 정렬은 그 자리에서
 * 바뀌므로, 아직 224px인 레일의 한가운데로 아이콘이 먼저 뛴 다음 미끄러져 온다
 * (2026-09-14 오너 보고).
 *
 * <p><b>오른쪽 여백은 여기 없다.</b> 줄에 주면 펼치기 시작하는 순간 안쪽 폭이 아이콘 칸보다
 * 좁아진다. 이름이 자기 여백으로 갖는다(`SideNav`의 `RowLabel`).
 *
 * <p>⚠️ <b>`overflow-hidden`이 가로 스크롤바를 막는다</b>(2026-09-14 오너 보고 ②). 줄의 폭은
 * 부모를 100%로 따라가지만 <b>안에 든 것의 최소 폭은 그보다 클 수 있다</b> — 아이콘 칸 40px +
 * 간격 4px + 이름의 오른쪽 여백 12px = 56px이고, 접힌 레일의 안쪽은 40px이다. 펼치기 시작하는
 * 순간(레일이 아직 64px인데 이름은 이미 흐름 안에 있다) 16px이 넘치고, 항목 목록이
 * `overflow-y-auto`라 <b>다른 축도 `auto`로 계산되어</b>(CSS Overflow §3) 가로 스크롤바가
 * 그 자리에서 나타난다. 줄이 자기 안에서 자르면 넘침이 위로 올라가지 않는다.
 *
 * <p>자르는 것이 이름뿐이라는 점이 중요하다 — 아이콘 칸은 `shrink-0`으로 왼쪽에 붙어 있고,
 * 잘리는 쪽은 어차피 `truncate`로 말줄임하던 오른쪽 끝이다.
 *
 * <h2>2026-09-15 — 줄이 하나의 행으로 읽히게 (오너 요청)</h2>
 * <p>*"아이콘 + 텍스트가 비교적 작고 메뉴가 개별적으로 떠 있는 느낌"*이라는 지적을 받았다.
 * 높이를 40px에서 <b>44px</b>로, 아이콘과 이름 사이를 4px에서 <b>8px</b>로 벌렸다. 44px은 손가락
 * 타깃의 권장 하한이기도 해서 클릭 영역이 함께 넓어진다.
 *
 * <p>⚠️ <b>가로는 건드리지 않았다.</b> 접힌 레일의 안쪽 폭은 40px이고 아이콘 칸이 정확히 40px이라
 * <b>여유가 0</b>이다(`RAIL_METRICS`). 간격을 벌리면 그만큼 더 넘치지만 위의 `overflow-hidden`이
 * 자르므로 가로 스크롤바로 올라오지는 않는다. 아이콘 칸 자체를 키우면 그때는 스크롤바가 선다.
 */
export const RAIL_ROW =
  "flex h-11 w-full items-center gap-2 overflow-hidden rounded-2xl text-left transition-colors";

/**
 * 아이콘이 서는 칸 — 레일이 접히든 펼쳐지든 **왼쪽에 붙은 40px**이다.
 *
 * <p>레일의 가로 여백 12px과 더해 아이콘 중심이 언제나 왼쪽에서 32px에 온다. 접힌 폭 64px의
 * 가운데와 같은 값이라 접힌 모습은 그대로이고, 폭이 바뀌는 동안에도 움직일 이유가 없다.
 *
 * <p>⚠️ <b>높이가 없다</b> — 이 칸이 사는 곳(`RAIL_ROW`)이 높이를 갖기 때문이다. 하단 칸은
 * 그 줄이 없어서 {@link RAIL_FOOTER_SLOT}을 따로 쓴다. 그 사정은 그쪽에 적어 두었다.
 */
export const RAIL_ICON_SLOT = "flex w-10 shrink-0 items-center justify-center";

/**
 * 위 값들이 px로 얼마인가 — **테스트가 짝을 맞대 보는 자리다** (2026-09-15).
 *
 * <p>클래스 이름만으로는 "안쪽 폭이 아이콘 칸보다 좁아졌다"를 알 수 없다. 접힌 레일 64px에서
 * 가로 여백 24px을 빼면 정확히 40px이라 <b>여유가 0이고</b>, 레일에 1px짜리 테두리를 더하는
 * 것만으로 칸이 넘쳐 항목 목록 상자에 가로 스크롤바가 섰다(오너 보고). 그 상자는
 * `overflow-y-auto`인데, 한 축이 `visible`이 아니면 다른 축도 `auto`로 계산된다(CSS Overflow §3).
 *
 * <p>여기 숫자를 고치는 사람은 `sidenav.test.ts`가 그 관계를 다시 재는 것을 보게 된다.
 */
export const RAIL_METRICS = {
  /** 접힌 레일의 바깥 폭(px) — `RAIL.closed.width`의 `w-16`. */
  closedWidth: 64,
  /** 항목 목록 상자의 좌우 여백 합(px) — 그 상자의 `px-3`. */
  inlinePadding: 24,
  /** 아이콘이 서는 칸의 폭(px) — {@link RAIL_ICON_SLOT}의 `w-10`. */
  iconSlot: 40,
} as const;

/**
 * 레일 <b>하단</b> 한 줄 — 계정과 로그인이 쓴다 (2026-09-15 오너 요청).
 *
 * <p>내비 줄(`RAIL_ROW`, 40px)보다 8px 높다. 오너가 이 자리를 *"navigation과 분리된 footer
 * 영역"*으로 만들어 달라고 했고, 구분선만으로는 두 영역이 같은 리듬으로 읽힌다. 높이가
 * 다르면 눈이 먼저 갈라 본다.
 *
 * <p>간격도 넓다(`gap-2`). 아이콘이 40px로 커지면서 칸을 꽉 채우므로, 내비 줄의 4px로는
 * 동그라미와 글자가 붙어 보인다.
 */
export const RAIL_FOOTER_ROW =
  "flex h-12 w-full items-center gap-2 overflow-hidden rounded-2xl text-left transition-colors";

/**
 * 레일 <b>하단</b>의 아이콘 칸 — 접힌 레일에서 계정·로그인이 서는 자리다.
 *
 * <p>⚠️ <b>높이가 {@link RAIL_FOOTER_ROW}와 같아야 한다</b>(2026-09-17 오너 보고 — *"토글할 때
 * 푸터에서 사용자 이름이 들어오며 푸터 높이가 달라지며 레이아웃이 깨진다"*).
 *
 * <p>그전에는 이 자리가 {@link RAIL_ICON_SLOT}이라 <b>높이를 안에 든 것이 정했다.</b> 접히면
 * 40px 동그라미 하나라 40px이고, 펼치면 그 동그라미가 `h-12` 줄 안으로 들어가 48px이 된다.
 * 레일은 세로 flex라 하단 칸이 8px 자라면 <b>구분선과 그 위의 모든 것이 그만큼 밀린다.</b>
 * 게다가 폭은 200ms에 걸쳐 움직이는데 높이는 그 자리에서 바뀌므로, 미끄러지는 레일 위에서
 * 한 칸만 툭 뛴다.
 *
 * <p>그래서 <b>칸이 높이를 갖고 안에 든 것은 그 안에서 가운데에 선다.</b> 조회 중 스켈레톤도
 * 같은 칸을 쓰므로 인증 응답이 도착하는 순간에도 높이가 움직이지 않는다.
 *
 * <p>가로는 {@link RAIL_ICON_SLOT}과 같은 40px이다 — 동그라미의 중심이 접힘·펼침 모두
 * 왼쪽에서 32px에 서야 한다.
 */
export const RAIL_FOOTER_SLOT = "flex h-12 w-10 shrink-0 items-center justify-center";

/*
 * ⚠️ **레일 폭을 손으로 적은 자리가 셸 밖에도 있었다**(2026-09-14 오너 보고 ③).
 *
 * 뉴스 화면의 국가 목록(`sm:left-20`)·지구본 조작 판(`sm:left-16`)·거래 컷인(`sm:left-16`)
 * 셋이 `fixed`로 서면서 64px을 직접 적고 있었다. 레일이 224px로 펼쳐지자 **국가 목록이 레일
 * 밑으로 들어가 보이지 않았다.** `RAIL`을 만들어 두고도 셸 세 곳만 고친 것이 이유다.
 *
 * **뷰포트에 `fixed`로 서면서 레일을 비켜서야 하는 것은 전부 여기서 값을 가져온다.** 새로
 * 만들 때도 `left-16`을 적지 않는다 — 그 숫자는 이제 두 개다.
 */

/** 브라우저에 남기는 자리. `lib/auth`의 `penguin:session-changed`와 같은 접두사다. */
const STORAGE_KEY = "penguin:sidenav-open";

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    // 저장이 막힌 브라우저(사파리 사생활 보호 모드가 던진다) — 접힌 채로 시작하는 것이
    // 유일한 손해다. `lib/tutorial/store.ts`가 같은 쪽을 골랐다.
    return false;
  }
}

function persist(open: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, open ? "1" : "0");
  } catch {
    // 위와 같다. 이 탭에서는 그대로 동작하고 다음 방문에만 기억이 없다.
  }
}

export const useSideNavStore = create<SideNavState>((set) => ({
  /*
   * **접힌 값으로 만든다.** zustand는 `getInitialState()`를 `useSyncExternalStore`의 서버
   * 스냅숏으로 넘기므로(zustand 5 `react.mjs`) 이 값이 곧 서버 렌더와 하이드레이션이 보는
   * 값이다. 여기서 `localStorage`를 읽으면 서버에 없는 값이 들어와 두 트리가 갈린다.
   */
  open: false,
  toggle: () =>
    set((s) => {
      const open = !s.open;
      persist(open);
      return { open };
    }),
}));

/*
 * 기억해 둔 값은 **하이드레이션이 끝난 뒤에** 반영된다. 모듈이 클라이언트에서 처음 평가될 때
 * 한 번 넣으므로 effect도, 그 effect가 일으키는 렌더 한 번도 없다(`AGENTS.md §8` — effect
 * 안에서 `setState`로 때우지 않는다). React는 서버 스냅숏으로 하이드레이트한 뒤 구독을 걸면서
 * 바뀐 값을 알아차리고 한 번 더 그린다.
 */
if (typeof window !== "undefined" && readStored()) {
  useSideNavStore.setState({ open: true });
}
