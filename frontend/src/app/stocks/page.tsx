"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { FxCard } from "@/components/stock/FxCard";
import { ScreenerRail } from "@/components/stock/ScreenerRail";
import { StockDetailShell } from "@/components/stock/StockDetailShell";
import { Skeleton } from "@/components/ui/Skeleton";
import { useIsWide } from "@/lib/breakpoint";
import { selectedCompanyId } from "@/lib/routes";

/**
 * 주식 화면 — **목록과 상세가 한 주소에 있다** (2026-09-16 · 002 FR-001~007 · S5·S6).
 *
 * ```
 * wide(1440~)                              wide 미만
 * ┌───────┬──────────────────┬──────┐      /stocks              /stocks?company=42
 * │ 목록  │ 헤더·차트·뉴스    │ 주문 │      ┌──────────────┐     ┌──────────────┐
 * │ 280   │                  │ 320  │      │ 목록(전체 폭) │     │ ← 목록으로    │
 * └───────┴──────────────────┴──────┘      │              │     │ 헤더·차트·뉴스 │
 *   ↑ 종목을 안 골랐으면 첫 종목을 연다      └──────────────┘     └──────────────┘
 * ```
 *
 * ### 화면이 하나다
 *
 * 예전에는 `/stocks`(카드 그리드)와 `/stocks/{id}`(상세)로 갈려 있었고, 종목을 갈아타려면
 * **화면을 두 번 넘겨야** 했다. HTS가 종목 목록을 옆에 세워 두고 거기서 바로 갈아타는
 * 구조라 그것을 가져왔다. `/stocks/{id}` 라우트는 **없앴다** — 카드 그리드와 `CompanyCard`도
 * 함께 걷었다(목록 표현이 둘이면 같은 종목이 폭에 따라 다른 모양으로 보인다).
 *
 * **종목을 고르는 것은 화면을 옮기는 일이 아니라 이 화면의 조건 하나를 바꾸는 일이다.**
 * 그래서 업종·정렬과 같은 자리(주소)에 산다(`AGENTS.md §8`). 그 결과 종목 전환에
 * **문서 재로드도 RSC 왕복도 없다.**
 *
 * ### 무엇을 마운트할지가 폭으로 갈린다
 *
 * | | `wide` 미만 | `wide`(1440~) |
 * | --- | --- | --- |
 * | 종목 없음 | 목록이 전체 폭 | 목록(280) + **첫 종목을 자동으로 연다** |
 * | 종목 있음 | 상세만 (`목록으로`로 나간다) | 목록(280) + 상세 + 주문(320) |
 *
 * `wide` 미만에서 3열을 세우지 않는 것은 자리가 없어서다 — 콘텐츠 폭이 1024/1200이라
 * 목록 280과 주문 320을 빼면 본문이 **280·456**만 남는다. 456px에 가격 차트와 거래량 차트,
 * 그리고 격자 줄마다 값을 적는 축(FR-029)이 들어가지 않는다.
 *
 * **감추지 않고 마운트하지 않는다.** `hidden wide:block`으로 감추기만 하면 좁은 화면에서도
 * 목록이 서서 조회를 하고, 화면에 닿지도 않는 응답을 모바일이 받아 간다.
 *
 * ### 자동 선택은 넓은 화면에서만 (FR-007)
 *
 * 그 폭에는 상세가 설 자리가 늘 있으므로 빈 칸을 보여 줄 이유가 없다. 좁은 화면에서 켜면
 * **목록을 열자마자 상세로 끌려가 목록에 머물 수가 없다.**
 *
 * ⚠️ 그래서 `/stocks` 링크를 공유하면 받는 사람은 **그때의 첫 종목**을 본다(기본 정렬이
 * `많이 오른 순`이라 매일 바뀐다). 특정 종목을 가리키려면 `?company=`가 실린 주소를 쓴다 —
 * 화면 안의 모든 링크가 그것을 만든다(`lib/routes`의 `companyHref`).
 */
export default function StocksPage() {
  return (
    <Suspense fallback={<EntrySkeleton />}>
      <StocksScreen />
    </Suspense>
  );
}

function StocksScreen() {
  const params = useSearchParams();
  const companyId = selectedCompanyId(params);
  const wide = useIsWide();

  // 좁은 화면에서는 둘 중 하나만 선다 — 넓은 화면에서는 목록이 늘 남는다.
  const showRail = wide || companyId === null;
  const showDetail = companyId !== null;

  return (
    /*
      `min-w-0`이 없으면 차트 SVG의 최소 폭이 flex 아이템을 부풀려 가로 스크롤이 생긴다
      (001 SC-010 — 여섯 폭 전부 가로 스크롤 0).
    */
    <div className={wide ? "flex gap-6" : ""}>
      {showRail && (
        /*
          넓은 화면에서는 이 열이 스크롤을 따라온다. 예전에는 목록이 자기 폭과 `sticky`를
          직접 갖고 이 자리는 `contents`였는데, 환율 카드가 같은 열에 서면서 둘이 각자
          flex 열이 되어 버린다. 그래서 열을 여기서 만든다.

          ⚠️ **`self-start`가 없으면 `sticky`가 아무 일도 하지 않는다.** flex 행의 기본
          `align-items: stretch`가 이 열을 본문 높이만큼 늘려 버리고, 자기 컨테이너와
          높이가 같은 요소는 움직일 여지가 없다 — 주문 패널이 겪은 것과 같다.

          ⚠️ **`overflow`를 걸지 않는다.** `overflow`가 `visible`이 아닌 조상은 backdrop root가
          되고, 그 안의 `backdrop-filter`(`glass`)가 조상의 **각진 사각형**을 둥근 표면 뒤에
          그린다(2026-09-04 사용자 보고). 넘치면 문서가 스크롤하게 둔다.

          `top-6`은 `ShellFrame`의 `py-6`과 같은 값이라 붙기 전후의 상단 여백이 같다.
        */
        <div className={wide ? "sticky top-6 w-[280px] shrink-0 self-start" : ""}>
          {/*
            **제목의 주인은 지금 본문인 쪽이다.** 좁은 화면에서 목록만 서 있으면 이 화면의
            제목은 `주식 거래소`이고, 상세가 서 있으면 `PriceHeader`의 `h1`(종목명)이다.
            둘 다 두면 문서에 `h1`이 둘이 되고, 둘 다 없으면 화면에 제목이 없다 —
            카드 그리드를 걷으면서 실제로 잠깐 그렇게 됐다.
          */}
          {!wide && <h1 className="mb-4 font-display text-2xl font-bold">주식 거래소</h1>}
          {/* 환율은 종목마다 달라지는 값이 아니라 **목록 위**에 서다(2026-09-16 요청) */}
          <FxCard />

          <div className="mt-3">
            <ScreenerRail companyId={companyId} autoSelectFirst={wide} />
          </div>
        </div>
      )}

      {showDetail && (
        <div className="min-w-0 grow">
          {/*
            목록이 없는 좁은 화면 상세 — 환율 카드가 갈 자리가 여기뿐이다. 목록 쪽에만 두면
            **모바일에서 미국 종목을 볼 때 원화 환산에 쓴 환율을 볼 길이 사라진다**(SC-007).
            화면에 하나만 선다 — 이 조건과 위 열은 동시에 참이 될 수 없다.
          */}
          {!showRail && (
            <div className="mb-4">
              <FxCard />
            </div>
          )}
          {/*
            `key`가 종목을 갈아탈 때 상세 트리를 새로 세운다.

            **없으면 앞 종목의 클라이언트 상태가 그대로 남는다.** React가 보기에 같은 위치의
            같은 컴포넌트라 `OrderPanel`의 수량·매수/매도, `StockDetailBody`의 기간 탭,
            `MetricStrip`의 접힘이 전부 재사용된다. 그중 **직전 종목의 수량이 남은 채 매수
            버튼이 서 있는 것**이 제일 위험하다.

            시세·상세 쿼리는 키가 종목별이라 캐시에 남으므로 다시 세워도 요청이 늘지 않는다.
          */}
          <StockDetailShell key={companyId} companyId={companyId} />
        </div>
      )}

      {/*
        넓은 화면에서 첫 종목이 정해지기 전의 자리. 목록은 이미 왼쪽에 서 있고 여기만 비어
        있으므로, 채워질 높이를 미리 잡아 두어 **도착하는 순간 옆 열이 밀리지 않게** 한다.
      */}
      {wide && !showDetail && <DetailPlaceholder />}
    </div>
  );
}

/**
 * 주소를 읽기 전 — **어느 모드인지 모르는 동안**의 자리.
 *
 * `?company=`를 읽어야 목록인지 상세인지 정해지므로 여기서는 둘 중 어느 쪽도 흉내 낼 수 없다.
 * 제목 한 줄과 컨트롤 줄만큼의 높이를 잡아 둔다.
 *
 * `role="status"`에 `sr-only` 텍스트가 있어야 실제로 읽힌다 — 라이브 리전은 **바뀐 노드의
 * 내용**을 읽고, 자식이 전부 `aria-hidden`이면 읽을 텍스트가 없다(AGENTS.md §6).
 */
function EntrySkeleton() {
  return (
    <div role="status">
      <span className="sr-only">불러오는 중</span>
      <Skeleton className="h-8 w-40" />
      <div className="mt-4 h-8" />
    </div>
  );
}

/** 첫 종목이 정해지기 전의 본문 열 — 헤더·차트 자리를 대강 잡아 둔다. */
function DetailPlaceholder() {
  return (
    <div className="min-w-0 grow" role="status">
      {/*
        첫 종목이 정해지기 전의 **잠깐** 동안만 이 화면의 제목이다. 도착하면 `PriceHeader`의
        `h1`(종목명)이 대신하므로 둘이 겹치지 않는다. 눈에 보이게 두면 종목명이 그 자리에
        들어설 때 제목이 두 번 바뀌는 것처럼 보인다.
      */}
      <h1 className="sr-only">주식 거래소</h1>
      <span className="sr-only">종목을 여는 중</span>
      <Skeleton className="h-6 w-48" />
      <Skeleton className="mt-3 h-10 w-64" />
      <Skeleton className="mt-6 h-[420px] w-full" radius="lg" />
    </div>
  );
}
