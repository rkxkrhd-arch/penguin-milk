"use client";

import type { ReactNode } from "react";
import { useEffect } from "react";
import { RetryCard } from "@/components/shell/RetryCard";
import { Skeleton } from "@/components/ui/Skeleton";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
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
    return (
      <Column order={ORDER_LAST}>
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
    <div className={`pointer-events-auto flex w-full flex-col gap-4 xl:w-auto xl:max-w-[300px] xl:flex-1 ${order} ${className}`}>
      <TourButton />
      {children}
    </div>
  );
}

/**
 * 둘러보기 입구 (S15P21E103-168).
 *
 * <p><b>카드 안이 아니라 카드 위에 둔다.</b> 아래 카드는 로그인 여부에 따라 갈리는데
 * (안내 · 닉네임 · 지갑 · 재시도) 그중 하나에 넣으면 나머지 상태에서 입구가 사라진다.
 * 열 껍데기가 그 넷을 모두 감싸므로 여기가 유일하게 항상 서는 자리다.
 *
 * <p>`outline`인 것은 위계다 — 이 열의 1급 행동은 로그인이거나 내 지갑이고, 둘러보기는
 * 그 옆의 선택지다. 채운 버튼이 둘이면 어느 쪽이 본론인지 사라진다.
 */
function TourButton() {
  const start = useTourStore((t) => t.start);
  return (
    <Button variant="outline" size="sm" shape="pill" fullWidth onClick={start}>
      둘러보기
    </Button>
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
