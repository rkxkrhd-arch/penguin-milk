"use client";

import type { CountryCode } from "@/api/news";
import { AreaState } from "@/components/shell/AreaState";
import { useEffect } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { countryFlag } from "@/lib/country";
import { useCountryTopics } from "@/lib/news";
import { markPanelReady } from "@/lib/perf";
import { TopicCard } from "./TopicCard";

/**
 * 브리핑 패널 (T045·T048 · FR-008·009·010 · `screens.md §5 S2`).
 *
 * 데스크톱은 우측 460px 패널, 모바일은 하단 시트(`screens.md §8`). 구조가 바뀌는 게 아니라
 * 붙는 자리만 달라서 한 컴포넌트에 `sm:` 분기로 둔다 — 두 벌을 만들면 문구가 갈린다.
 *
 * **패널 안에서 스크롤한다.** 카드가 6장이면 모바일에서 화면을 넘으므로 패널이 자기 안에서
 * 스크롤해야 지구본이 밀려 올라가지 않는다.
 */
export function BriefingPanel({
  country,
  onClose,
}: {
  country: { code: CountryCode; name: string } | null;
  onClose: () => void;
}) {
  const topics = useCountryTopics(country?.code ?? null);
  const drawn = country !== null && !topics.isPending;

  // 카드를 실제로 그린 순간에 잰다 — 패널이 열린 순간이 아니다(스켈레톤은 아직 답이 아니다).
  useEffect(() => {
    if (drawn) markPanelReady();
  }, [drawn, country?.code]);

  if (!country) return null;

  const items = topics.data?.items ?? [];

  return (
    <aside
      data-tour="briefing"
      aria-label={`${country.name} 오늘의 토픽`}
      className={
        // 모바일: 하단 시트. 데스크톱(sm:): 우측 패널.
        //
        // `bottom-14`는 하단 탭 바(56px) 위에 선다는 뜻이다(001 FR-033). 둘 다 z-30이고
        // 탭 바가 `layout.tsx`에서 나중에 렌더되므로, 0으로 두면 탭 바가 시트 위에 그려진다.
        // sm: 이상에서는 탭 바가 없고 이 패널도 우측으로 가므로 원래 값으로 돌린다.
        "glass animate-slide-in fixed inset-x-0 bottom-14 z-30 flex max-h-[70vh] flex-col rounded-t-3xl sm:bottom-0 " +
        "sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-[min(460px,calc(100vw-2rem))] sm:rounded-3xl sm:rounded-r-none"
      }
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-glass-border px-5 py-4">
        <span aria-hidden>{countryFlag(country.code)}</span>
        <h2 className="font-display text-lg font-bold text-ink">{country.name}</h2>
        <span className="num ml-auto text-xs text-ink-faint">
          {/* 건수는 실제로 그려지는 카드 수다 — 지구본 툴팁과 같아야 한다(SC-007). */}
          토픽 {items.length}건 · {topics.data?.date ?? "—"}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="ml-2 rounded-full px-2 py-1 text-ink-faint transition-colors hover:bg-void-2 hover:text-ink"
        >
          ✕
        </button>
      </header>

      {/*
        패널 안에서 스크롤한다 — 밖으로 넘기면 지구본이 밀려 올라간다.

        **막대는 그리지 않는다**(2026-09-14 오너 요청 · `screens.md §9`). 토픽이 많은 나라에서
        막대가 서면 유리 표면 위에 세로줄 하나가 얹혀 패널의 둥근 모서리를 가른다. 스크롤은
        그대로 되고 자리만 사라진다 — 랜딩의 문서 스크롤이 같은 것을 쓴다.
      */}
      <div className="scrollbar-hidden flex-1 overflow-y-auto px-5 py-4">
        <AreaState
          isPending={topics.isPending}
          error={topics.error}
          hasData={topics.data !== undefined}
          onRetry={() => void topics.refetch()}
          // 문구는 `screens.md §7`이 정한 것을 그대로 쓴다 — 화면이 다시 쓰지 않는다.
          empty={{
            when: items.length === 0,
            message: "이 국가·업종에는 오늘 확인된 뉴스가 없습니다",
          }}
          skeleton={
            <div className="flex flex-col gap-3">
              {[0, 1, 2].map((i) => (
                // 농도는 `line-faint` 30% 하나다 — 여기만 20%라 같은 화면에서 더 옅었다.
                <Skeleton key={i} radius="lg" className="h-28" />
              ))}
            </div>
          }
        >
          <div className="flex flex-col gap-3">
            {items.map((card) => (
              <TopicCard key={card.id} card={card} />
            ))}
          </div>
        </AreaState>
      </div>
    </aside>
  );
}
