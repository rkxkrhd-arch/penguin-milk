"use client";

import { useState } from "react";
import { DEFAULT_RANGE, type ChartRange } from "@/api/stocks";
import { useCompanyTopics } from "@/lib/stocks";
import { Surface } from "@/components/ui/Surface";
import { ChartSection } from "./ChartSection";
import { OverlapCaption } from "./OverlapCaption";
import { MetricStrip } from "./MetricStrip";
import { RelatedNewsList } from "./RelatedNewsList";

/**
 * S5 본문 열 — **기간 상태의 소유자** (T037 · 002 FR-015 · `screens.md S5`).
 *
 * ### 왜 이 경계가 생겼나
 *
 * US1에서는 `ChartSection`이 `range`를 들고 있었다. US2가 *"기간 탭 변경 시 차트·핀·뉴스가
 * **함께** 갱신"*(FR-015)을 요구하는데 **관련 뉴스는 차트 섹션 밖(아래 행)에 있다.**
 * 그래서 둘 위에 클라이언트 경계가 하나 필요해졌고, 그게 여기다.
 *
 * `ChartSection`의 US1 시절 주석이 예고한 그대로다 — *"US2에서 이 상태는 위로 올라간다."*
 *
 * ### 왜 Zustand가 아닌가
 *
 * AGENTS.md §0이 클라이언트 전역 상태로 Zustand를 지정하지만 **패키지가 설치돼 있지 않다**
 * (`package.json`에 없다). 화면 하나 안에서만 쓰는 탭 상태 하나 때문에 의존성을 새로 넣는 것은
 * 헌법 V(단순성)에 어긋난다. `useState` 하나로 충분하고, 여러 화면이 공유하게 되면 그때 옮긴다.
 * **AGENTS.md §0 표와 실제가 어긋나 있다는 것은 보고했다**(002 문서).
 *
 * ### 바깥 껍데기는 서버 컴포넌트로 남는다
 *
 * `StockDetailShell`(뒤로가기 링크·현재가 헤더·좌우 배치·003 주문 패널 자리)은 조회를 하지
 * 않으므로 서버에 남겨 뒀다. 여기만 클라이언트다 — 경계를 더 위로 올리면 배치까지 클라이언트
 * 렌더로 내려간다(AGENTS.md §8).
 *
 * ### 헤더는 이 열에 없다 (2026-09-04)
 *
 * `PriceHeader`는 `StockDetailShell`로 올라가 **2열 행 위에서 전체 폭을 쓴다.** 헤더가 이 열의
 * 첫 요소로 남아 있으면 본문 열은 헤더부터 시작하고 우측 주문 패널은 그 헤더 옆에서 시작해서,
 * 패널 상단이 차트 상단보다 헤더 높이만큼 위에 놓인다. 헤더 높이는 조회 상태·미국/국내
 * 종목마다 달라서 여백 상수로는 맞출 수 없다 — 그래서 자리를 옮겼다.
 *
 * 헤더는 기간 탭과 무관하므로(`useCompanyDetail` 하나뿐) 여기 클라이언트 경계 안에 있을
 * 이유가 없었다. 자기가 `"use client"`를 갖고 있어 서버 컴포넌트 아래에서도 그대로 돈다.
 */
export function StockDetailBody({ companyId }: { companyId: number }) {
  const [range, setRange] = useState<ChartRange>(DEFAULT_RANGE);

  /*
   * 캡션은 핀·뉴스와 **같은 쿼리 키**를 쓴다 — 요청은 한 번만 나가고 셋이 같은 집합을 본다.
   * 실패해도 `data`가 `undefined`라 캡션이 안 그려질 뿐이고, 오류 카드는 관련 뉴스 영역이
   * 하나만 띄운다(FR-028). 캡션 자리에까지 오류 카드를 두면 한 번 실패에 카드가 둘 뜬다.
   */
  const { data: topics, isPending: topicsPending } = useCompanyTopics(companyId, range);

  return (
    <>
      {/* ── 1급 · 차트 40% + 토픽 핀 (T024·T025·T026·T034) ── */}
      <ChartSection companyId={companyId} range={range} onRangeChange={setRange} />

      {/* ── 1급 · 겹침 캡션 (T036) — ★ 데모 무기라 차트 바로 아래 accent 한 줄 ── */}
      <OverlapCaption caption={topics?.caption} isPending={topicsPending} />

      {/* ── 관련 뉴스(1급·FILL) + 참고 지표(3급·380 고정)를 같은 행에 ──
          배치 근거는 screens.md S5 '배치 결정(2026-08-27)'. 위계는 크기와 폭으로 만든다. */}
      {/*
       * `xl:items-start` — 지표 컨테이너가 뉴스 높이로 늘어나지 않게 한다.
       *
       * ⚠️ 없으면 flex 기본값 `stretch`가 3급 유리 패널을 **뉴스 높이에 맞춰 늘린다.**
       * 내용은 232px인데 박스가 330px이 되고, 빈 98px이 그대로 3급 면적으로 잡혀
       * **SC-001의 3급 상한 10%를 넘겼다**(T058 실측 2026-09-02, id=5 · 1440×900).
       *
       * 분모는 **실측한 본문 열 1049×1045 = 1,096,205**다(주문 패널 320 제외 — 근거는
       * `tasks.md` T058). 재현되게 숫자를 그대로 적는다:
       *
       * | | 지표 박스 | 면적 ÷ 1,096,205 |
       * | --- | --- | --- |
       * | 전 | 380×330 = 125,400 | **11.4%** ❌ |
       * | 후 | 380×232 = 88,160 | **8.0%** ✅ |
       *
       * `screens.md §8` 와이어프레임 v1도 8%인데 **분모가 다르다**(1020×1117에서 380×240).
       * 두 경로가 같은 8.0%로 만나는 것이지 같은 숫자를 쓴 것이 아니다 — 이 구분을 지우면
       * 다음에 재는 사람이 어느 쪽으로도 재현하지 못한다(코드리뷰 2026-09-02).
       *
       * `xl:`로 한정한 이유: 모바일은 `flex-col`이라 `items-start`가 **폭**을 내용만큼
       * 줄여 버린다(358 → 내용 폭). 열 방향에서는 `stretch`가 맞다.
       */}
      <div className="mt-6 flex flex-col gap-4 xl:flex-row xl:items-start">
        <Surface as="section" aria-label="이 종목 관련 뉴스" pad="md" className="min-w-0 grow">
          <h2 className="text-xs text-ink-faint">이 종목 관련 뉴스</h2>
          <RelatedNewsList companyId={companyId} range={range} />
        </Surface>

        {/* ── 3급 · 참고 지표 (T054·T055) — 단일 컨테이너, 카드형 금지(헌법 II) ── */}
        <MetricStrip companyId={companyId} />
      </div>
    </>
  );
}
