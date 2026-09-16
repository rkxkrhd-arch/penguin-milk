"use client";

import type { CountryCode } from "@/api/news";
import { AreaState } from "@/components/shell/AreaState";
import { useEffect } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { countryFlag } from "@/lib/country";
import { industryLabel } from "@/lib/industry";
import { industryFillClass, industryTextClass } from "@/lib/industryColor";
import { Meter } from "@/components/ui/Meter";
import { useCountryTopics } from "@/lib/news";
import { markPanelReady } from "@/lib/perf";
import { NOT_PREPARED_MESSAGE } from "./DayNotReadyNotice";
import { TopicCard } from "./TopicCard";

/**
 * 브리핑 패널 (T045·T048 · FR-008·009·010 · `screens.md §5 S2`).
 *
 * 붙는 자리가 둘이다. 모바일은 하단 시트, `sm`(640) 이상은 <b>우측에 덮는 패널</b>이다.
 * 구조가 바뀌는 게 아니라 자리만 달라서 한 컴포넌트에 분기로 둔다 — 두 벌을 만들면 문구가 갈린다.
 *
 * <p><b>2026-09-15에 흐름 안의 열이었다가 되돌아왔다.</b> `xl`에서 우측 열로 세워 봤더니
 * 좌측 지표 열과 나란히 서면서 <b>둘의 자리가 뒤바뀌었고</b>(패널이 왼쪽, 지표가 오른쪽),
 * 지구본이 비워 둔 자리와 패널이 실제로 선 자리가 어긋났다. 오너가 요청한 모습은 <b>지구본이
 * 왼쪽, 오른쪽 40%가 그 나라의 오늘</b>이다 — 덮는 패널과 `panelInset`이 이미 그 장치다.
 *
 * <p><b>업종 분포가 카드 목록 앞에 온다.</b> 뉴스를 읽기 전에 오늘 어느 산업이 큰지 먼저
 * 보여 준다(오너 요청). 원형 차트가 아니라 가로 막대인 것은 값이 다섯 안팎이고 서로 견주는
 * 것이 목적이어서다 — 길이는 눈이 바로 견주지만 각도는 그렇지 않다.
 *
 * **패널 안에서 스크롤한다.** 카드가 6장이면 모바일에서 화면을 넘으므로 패널이 자기 안에서
 * 스크롤해야 지구본이 밀려 올라가지 않는다.
 */
/**
 * 오늘의 산업 분포 — 카드 목록 앞에 서는 가로 막대.
 *
 * <p><b>세는 대상은 화면에 그려진 카드다.</b> 따로 조회하지 않는다 — 같은 응답을 두 번 읽으면
 * 머리의 숫자와 아래 목록이 어긋날 수 있고, 그 어긋남은 사용자가 셀 수 있는 자리에서 드러난다.
 *
 * <p>막대 길이는 <b>최다 업종 대비 비율</b>이다(`IndustryStatCard`와 같은 규칙). 전체 대비로
 * 하면 업종이 고르게 하나씩일 때 모든 막대가 짧아져 아무것도 견줄 수 없다.
 *
 * <p><b>색도 그 카드와 같은 규칙이다</b>(2026-09-16 · `AGENTS.md §1 ③`) — 라벨과 막대가 업종
 * 포인트 컬러를 쓴다. 이 행만 무채색 글자 + `neon-blue` 막대로 남으면 <b>같은 '반도체'가
 * 지구본 뒤 카드에서는 초록, 그 위에 열린 패널에서는 회색</b>이 된다 — `lib/industryColor.ts`가
 * 존재하는 이유로 든 바로 그 어긋남이다. 파란 막대는 활성·강조의 의미색이기도 하다.
 */
function IndustrySpread({ items }: { items: { industry: string }[] }) {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.industry, (counts.get(item.industry) ?? 0) + 1);
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const max = rows[0]?.[1] ?? 1;

  return (
    <section className="shrink-0 border-b border-glass-border px-5 py-3">
      <h3 className="mb-2 text-xs font-bold text-ink-dim">오늘의 산업 분포</h3>
      <ul className="flex flex-col gap-1.5">
        {rows.map(([industry, count]) => (
          <li key={industry} className="flex items-center gap-2">
            <span className={`w-14 shrink-0 truncate text-xs ${industryTextClass(industry)}`}>
              {industryLabel(industry)}
            </span>
            <Meter
              percent={(count / max) * 100}
              fillClass={industryFillClass(industry)}
              className="flex-1"
            />
            <span className="num w-4 shrink-0 text-right text-xs text-ink">{count}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BriefingPanel({
  country,
  date = null,
  onClose,
}: {
  country: { code: CountryCode; name: string } | null;
  /** 보는 날짜(009 FR-011). `null`이 오늘이다 — 지구본과 같은 값을 받아야 둘이 같은 날을 말한다. */
  date?: string | null;
  onClose: () => void;
}) {
  const topics = useCountryTopics(country?.code ?? null, date);
  const drawn = country !== null && !topics.isPending;

  // 카드를 실제로 그린 순간에 잰다 — 패널이 열린 순간이 아니다(스켈레톤은 아직 답이 아니다).
  useEffect(() => {
    if (drawn) markPanelReady();
  }, [drawn, country?.code]);

  if (!country) return null;

  const items = topics.data?.items ?? [];
  /*
   * 미생성 날짜(009 FR-013). 카드 목록은 직전에 보던 날짜 것이 그대로 남고(`useCountryTopics`가 든다)
   * 그 위에 안내가 선다. **빈 상태 문구는 이때 띄우지 않는다**(SC-005) — "이 국가·업종에는 확인된
   * 뉴스가 없습니다"는 그 날이 준비됐을 때만 참이다.
   */
  const notPrepared = topics.dayStatus?.prepared === false;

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
        "glass animate-slide-in pointer-events-auto fixed inset-x-0 bottom-14 z-30 flex max-h-[70vh] flex-col rounded-t-3xl sm:bottom-0 " +
        // 폭은 화면의 40%다(2026-09-15 오너 요청). 하한·상한의 근거는 `engine.ts`의 `panelWidth`.
        "sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-[clamp(460px,40vw,720px)] sm:rounded-3xl sm:rounded-r-none"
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

      {notPrepared && (
        <p role="status" className="shrink-0 border-b border-glass-border px-5 py-3 text-sm text-ink-dim">
          {NOT_PREPARED_MESSAGE}
        </p>
      )}

      {items.length > 0 && <IndustrySpread items={items} />}

      {/*
        패널 안에서 스크롤한다 — 밖으로 넘기면 지구본이 밀려 올라간다.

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
            when: !notPrepared && items.length === 0,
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
