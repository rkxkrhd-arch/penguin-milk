"use client";

import type { ReactNode } from "react";
import { useEffect } from "react";
import { CircleAlert } from "lucide-react";
import { RetryCard } from "@/components/shell/RetryCard";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tooltip } from "@/components/ui/Tooltip";
import { Surface } from "@/components/ui/Surface";
import { TOUR_LABEL } from "@/lib/tutorial/steps";
import { useTourStore } from "@/lib/tutorial/store";
import { markAssetReady } from "@/lib/perf";
import { useAuth, useWallet } from "@/lib/session";
import { HoldingsMiniCard } from "./HoldingsMiniCard";
import { NicknamePromptCard } from "./NicknamePromptCard";
import { RankingPreviewCard } from "./RankingPreviewCard";
import { SignInPromptCard } from "./SignInPromptCard";
import { WalletSummaryCard } from "./WalletSummaryCard";

/**
 * 지구본 우측의 개인 정보 열 (001 FR-007·011·029 · US2·US4).
 *
 * <p><b>지갑을 부르는 조건은 `nicknameConfirmed`이지 `authenticated`가 아니다.</b>
 * 구글 인증만 마치고 닉네임이 없는 사람도 `authenticated`는 참인데, 그 사람에게는 지갑이 아직
 * 존재하지 않는다(001 FR-024 — 지갑은 닉네임 확정 순간에 생긴다). 즉 반드시 403
 * `NICKNAME_REQUIRED`가 나는 호출이고, `client.ts`가 그 코드를 보면 닉네임 화면으로 하드
 * 내비게이션한다. 비로그인일 때 부르면 안 되는 이유도 같다 — 401이 `auth:required`를 쏘아
 * <b>아무것도 누르지 않은 사용자에게 로그인 다이얼로그가 뜬다</b>(001 FR-007 위반).
 *
 * <p>이 근거는 원래 `shell/Header.tsx`의 주석에 있었다. 헤더가 사라지면서 지갑을 부르는 유일한
 * 자리가 여기가 되었으므로 함께 옮겼다.
 */

/**
 * 세로 스택 순서 (005 FR-030). 데스크톱에서는 언제나 세 번째 열이다.
 *
 * 로그인 사용자에게는 지구본 바로 다음이 자기 자산이다. **비로그인 안내만 지표 카드 뒤로
 * 보낸다** — 첫 화면 폴드 안에서 로그인을 요구하지 않기 위해서다(001 FR-007 "필요할 때").
 */
const ORDER_AFTER_GLOBE = "order-2 xl:order-3";
const ORDER_LAST = "order-4 xl:order-3";

export function PersonalColumn() {
  const { authenticated, nicknameConfirmed, isLoading: authLoading } = useAuth();
  const { wallet, error, isLoading: walletLoading, refresh } = useWallet(nicknameConfirmed);

  // 금액을 실제로 그린 순간을 잰다(001 SC-009 ②). 001 SC-009의 1초 예산이 여기로 왔다.
  const drawn = wallet !== undefined;
  useEffect(() => {
    if (drawn) markAssetReady();
  }, [drawn]);

  /*
   * 인증 상태를 아직 모르는 동안 **모바일에서는 아무것도 그리지 않는다.**
   *
   * 안내 카드를 먼저 그리면 로그인 사용자에게 깜빡임이 보이고(AGENTS.md §3), 스켈레톤을
   * 그리면 비로그인 사용자에게는 그 상자가 2번 자리에서 4번 자리로 옮겨 가며 지구본이
   * 위아래로 덜컹인다. 이 화면은 같은 이유로 지표 카드에도 스켈레톤을 두지 않기로 했다
   * (`app/page.tsx`의 결정). 데스크톱은 열 위치가 고정이라 덜컹임이 없으므로 스켈레톤을 둔다.
   */
  if (authLoading) {
    return (
      <Column order={ORDER_AFTER_GLOBE} className="hidden xl:flex">
        <CardSkeleton />
      </Column>
    );
  }

  if (!authenticated) {
    /*
     * ★ **랭킹을 부른다** (2026-09-15 오너 요청 — *"우측 탭은 실시간 인기 투자자 정보를"*).
     *
     * <p>이 자리는 한동안 오늘의 글로벌 집계였는데, 오너가 그 숫자가 <b>두 곳과 겹친다</b>고
     * 지적했다: 국가별 토픽은 지구본 아래 국가 칩이, 주요 업종은 좌측 `관심도 높은 업종`
     * 카드가 이미 같은 값을 말한다. 한 화면이 같은 것을 세 번 세는 셈이었다.
     *
     * <p>⚠️ <b>이 조회는 2026-09-15 아침까지 401을 냈다.</b> 그때 같은 자리에 랭킹을 붙였다가
     * 되돌렸는데(로그인 다이얼로그가 저절로 떠서 001 FR-007을 어겼다), 그 뒤 순위표가
     * 비로그인에게 열렸다(004 FR-005 개정 · AU-06). 실제로 호출해 확인했다 — 200이 오고
     * `me`만 `null`이다. <b>다시 닫히면 그 다이얼로그가 돌아오므로</b>, 계약이 바뀔 때
     * 이 자리를 함께 봐야 한다.
     *
     * <p>로그인 안내는 그 아래 <b>마지막</b>이다. 아무것도 누르지 않은 방문자에게 첫 화면에서
     * 로그인부터 요구하지 않는다(001 FR-007).
     */
    return (
      <Column order={ORDER_LAST}>
        <RankingPreviewCard enabled />
        <SignInPromptCard />
      </Column>
    );
  }

  if (!nicknameConfirmed) {
    return (
      <Column order={ORDER_AFTER_GLOBE}>
        <NicknamePromptCard />
      </Column>
    );
  }

  /*
   * 실패는 이 카드 자리에서만 알린다. 지구본도 좌측 카드도 그대로 산다(001 FR-029).
   *
   * **값이 이미 있으면 재시도 카드로 바꾸지 않는다.** 브리핑 패널을 여닫으면 이 컴포넌트가
   * 마운트를 다시 하고 그때 지갑을 다시 읽는데(005 FR-031이 자리까지 비우므로), 그 재조회가 한 번
   * 실패했다고 화면에 있던 총 평가자산을 지우면 사용자에게는 **자기 돈이 사라진 것**으로
   * 보인다. 서버에서 온 값이 조금 낡는 편이 낫다.
   */
  if (error && !wallet) {
    return (
      <Column order={ORDER_AFTER_GLOBE}>
        <RetryCard onRetry={() => void refresh()} />
      </Column>
    );
  }

  if (walletLoading || !wallet) {
    return (
      <Column order={ORDER_AFTER_GLOBE}>
        <CardSkeleton />
      </Column>
    );
  }

  return (
    <Column order={ORDER_AFTER_GLOBE}>
      <WalletSummaryCard wallet={wallet} />
      {/* 보유가 없으면 카드째 숨긴다(001 FR-011) — `0종목` 카드는 고장처럼 보인다. */}
      {wallet.positions.length > 0 && <HoldingsMiniCard positions={wallet.positions} />}
      {/*
        순위는 자산 다음이다 — "내 돈이 얼마인가" 다음에 오는 질문이 "그래서 몇 번째인가"다.
        `nicknameConfirmed`를 그대로 넘긴다: 이 가지에서는 이미 참이지만, 조회를 켜는 근거가
        호출부의 위치가 아니라 **인자**여야 카드를 다른 자리로 옮겨도 가드가 따라간다.
      */}
      <RankingPreviewCard enabled={nicknameConfirmed} />
    </Column>
  );
}

/**
 * 열 껍데기.
 *
 * 브리핑 패널이 열리면 이 컴포넌트 자체가 그려지지 않는다(005 FR-031) — 흐리게 하는 것이
 * 아니라 자리까지 비우는 것이 결정이라, 여기서 불투명도나 층을 다룰 일이 없다. 판단은
 * `app/page.tsx`가 한다.
 */
function Column({
  order,
  className = "",
  children,
}: {
  order: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    /*
     * 폭이 좌측 지표 열(300)보다 넓다(2026-09-15). 이 열은 금액·순위·종목이 줄 단위로 서는
     * 대시보드 컬럼이라 300에서는 숫자와 이름이 한 줄에 들어가지 못하고 접혔다.
     */
    // 간격은 좌측 지표 열과 같은 8px이다 — 두 열이 다른 리듬으로 쌓이면 가운데가 기운다.
    <div className={`pointer-events-auto flex w-full flex-col gap-2 xl:w-auto xl:max-w-[380px] xl:flex-1 ${order} ${className}`}>
      <TourButton />
      {children}
    </div>
  );
}

/**
 * 화면 안내 입구 (S15P21E103-168).
 *
 * <p><b>카드 안이 아니라 카드 위에 둔다.</b> 아래 카드는 로그인 여부에 따라 갈리는데
 * (안내 · 닉네임 · 지갑 · 재시도) 그중 하나에 넣으면 나머지 상태에서 입구가 사라진다.
 * 열 껍데기가 그 넷을 모두 감싸므로 여기가 유일하게 항상 서는 자리다.
 *
 * <p><b>아이콘 하나다 — 열 폭을 쓰는 알약이 아니다.</b> 이 안내는 처음 온 사람이 한 번 열고,
 * 두 번째부터는 찾을 사람만 찾는다. 그런데 알약은 <b>열 전체 폭을 상시로</b> 물고 있었고,
 * 이 열의 1급 행동(로그인·내 지갑) 위에 같은 크기로 앉아 어느 쪽이 본론인지 흐렸다.
 * 자리를 줄이면서도 있던 곳에 그대로 두어, 찾는 사람은 같은 자리에서 찾는다.
 *
 * <p><b>이름은 `sr-only`와 툴팁이 함께 준다</b>(`AGENTS.md §6` · `SideNav`와 같은 배선).
 * 아이콘만 두면 보조 기술은 `sr-only`로 이름을 받지만 <b>마우스 사용자는 받을 곳이 없다.</b>
 * {@link Tooltip}이 호버와 <b>포커스</b> 둘 다에 열리므로 키보드도 같은 것을 읽는다 —
 * 호버만으로 만들면 그 두 부류가 무엇인지 모르는 동그라미를 보게 된다.
 *
 * <p>누르면 바로 열리므로 터치에서는 툴팁을 거치지 않는다. 툴팁은 <b>이름을 눈에 보이게</b>
 * 하는 장치이고 여는 조작은 버튼이 갖는다.
 */
function TourButton() {
  const start = useTourStore((t) => t.start);
  return (
    // 오른쪽 끝에 붙인다 — 아래 카드들의 오른쪽 선과 맞아야 떠 있는 것으로 보이지 않는다.
    <div className="flex justify-end">
      <Tooltip content={TOUR_LABEL.entry}>
        <button
          type="button"
          onClick={start}
          /*
            화면 안내가 스스로를 가리키는 자리다(FR-043a · `steps.ts`의 `gate`).
            **감싸는 열이 아니라 이 버튼에 붙인다** — 열은 폭을 다 쓰므로 스포트라이트가
            아이콘이 아니라 열 전체를 뚫어 무엇을 보라는 것인지 사라진다.
          */
          data-tour="tour-entry"
          className="flex size-7 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-void-2 hover:text-ink"
        >
          {/* 아이콘이 이미 동그라미다 — 테두리를 더하면 원이 둘이 된다. */}
          <CircleAlert aria-hidden className="size-[18px]" />
          {/* 아이콘만 있는 버튼의 이름 — `aria-label`로 덮지 않고 내용으로 준다. */}
          <span className="sr-only">{TOUR_LABEL.entry}</span>
        </button>
      </Tooltip>
    </div>
  );
}

/** 그럴듯한 값을 먼저 그리지 않는다 — 도착 전 가짜 금액은 소리 없이 갈아끼워진다(AGENTS.md §3). */
function CardSkeleton() {
  return (
    <Surface aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">지갑을 불러오는 중</span>
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-8 w-36" />
      <Skeleton className="h-12" />
    </Surface>
  );
}
