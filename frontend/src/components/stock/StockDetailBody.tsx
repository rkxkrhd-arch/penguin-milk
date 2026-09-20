"use client";

import { useState } from "react";
import Link from "next/link";
import { DEFAULT_RANGE, type ChartRange } from "@/api/stocks";
import { useCompanyDetail, useCompanyTopics } from "@/lib/stocks";
import { Surface } from "@/components/ui/Surface";
import { industryLabel } from "@/lib/industry";
import { industryNewsHref } from "@/lib/routes";
import { ChartSection } from "./ChartSection";
import { PriceHeader } from "./PriceHeader";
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
 * `StockDetailShell`(뒤로가기 링크·좌우 배치·003 주문 패널 자리)은 조회를 하지 않으므로
 * 서버에 남겨 뒀다. 여기만 클라이언트다 — 경계를 더 위로 올리면 배치까지 클라이언트 렌더로
 * 내려간다(AGENTS.md §8).
 *
 * ### 헤더가 이 열로 돌아왔다 (2026-09-16)
 *
 * 2026-09-04에 `PriceHeader`를 `StockDetailShell`의 **2열 행 위**로 올렸었다. 근거는 주문
 * 패널의 상단을 차트 박스 상단과 맞추는 것이었고, 헤더가 본문 열의 첫 요소로 남아 있으면
 * 패널이 헤더 높이만큼 위에서 시작하는데 그 높이가 상태마다 달라 여백 상수로는 못 맞췄다.
 *
 * **차트 카드 안으로 들여오면서 그 문제가 사라졌다.** 이제 카드가 본문 열의 첫 요소이므로
 * 패널 상단과 카드 상단이 같은 y이고, 헤더 높이가 달라져도 어긋날 것이 없다.
 *
 * 헤더는 기간 탭과 무관하지만(`useCompanyDetail` 하나뿐) 자기가 `"use client"`라 이 경계
 * 안에 있어도 더 내려가는 것이 없다.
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
      {/*
        ── 1급 · 종목 정보 + 차트 + 토픽 핀 (T023·T024·T025·T026·T034) ──

        **한 카드다** (2026-09-16 요청). 예전에는 현재가 헤더가 2열 행 위의 배경에 맨몸으로
        놓이고 차트만 `glass` 카드였다. 같은 종목을 말하는 두 덩어리가 서로 다른 층에 있어
        **없어도 될 경계가 하나 더 보였다** — 헤더를 카드 안으로 들여 그 경계를 지운다.

        ⚠️ **표면은 여기 하나뿐이다.** `ChartSection`은 자기 `Surface`를 벗었고 `PriceHeader`는
        원래 없었다. 안에 카드를 또 두면 유리가 겹쳐 그림자가 두 겹이 된다(§2-8).

        ### 주문 패널 정렬이 이걸로 오히려 단순해졌다
        헤더를 2열 행 **밖**에 두었던 이유는 *"패널 상단이 차트 박스 상단과 같은 y에 있어야
        하는데 헤더 높이가 상태마다 달라 여백 상수로는 못 맞춘다"*였다(2026-09-04).
        이제 카드가 본문 열의 첫 요소이므로 **패널 상단과 카드 상단이 같은 y다** — 맞출 것이
        없어졌다. 헤더 높이가 달라져도 어긋나지 않는다.
      */}
      <Surface radius="lg" pad="lg">
        <PriceHeader companyId={companyId} />
        {/* 헤더와 기간 탭 사이 — 카드 안의 두 덩어리를 가르는 간격이다 */}
        <div className="mt-5">
          <ChartSection companyId={companyId} range={range} onRangeChange={setRange} />
        </div>
      </Surface>

      {/* ── 1급 · 겹침 캡션 (T036) — ★ 데모 무기라 차트 바로 아래 accent 한 줄 ── */}
      <OverlapCaption caption={topics?.caption} isPending={topicsPending} />

      {/* ── 관련 뉴스(1급·FILL) + 참고 지표(3급·380 고정)를 같은 행에 ──
          배치 근거는 screens.md S5 '배치 결정(2026-08-27)'. 위계는 크기와 폭으로 만든다. */}
      {/*
       * `items-start` — 지표 컨테이너가 뉴스 높이로 늘어나지 않게 한다.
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
       * 폭 한정이 붙는 이유: 세로로 쌓인 동안은 `items-start`가 **폭**을 내용만큼 줄여 버린다
       * (358 → 내용 폭). 열 방향에서는 `stretch`가 맞다.
       *
       * ### 뷰포트가 아니라 **이 열의 폭**으로 가른다 (2026-09-16)
       *
       * `xl:`(뷰포트 1280)이었다. 종목 레일이 생기면서 같은 1440 뷰포트에서 본문 열이
       * 681px인 경우가 생겼고, 그 폭에서 3급 지표(380 고정)가 1급 뉴스(285) 옆에 서서
       * **지표가 뉴스보다 넓어졌다** — FR-015가 *"관련 뉴스가 남는 폭을 전부 차지한다.
       * 1급이므로 지표보다 넓다"*로 못 박은 것이 뒤집힌다. 뷰포트는 그 둘을 구분하지 못한다.
       *
       * **세로로 쌓는 것으로 풀지 않았다.** 681px 열에서 쌓아 봤더니 지표가 1440×900 화면의
       * 접힌 자리 아래(상단 1026px)로 내려가 아예 안 보였다 — 지표를 더 잘 보이게 하려던
       * 변경이 정반대로 간다. 그래서 **나란히 두되 지표 폭을 열에 맞춰 줄인다**(`MetricStrip`).
       *
       * 그래서 가르는 단계가 `@2xl`(컨테이너 672px)이다. 열 폭별로:
       *
       * | 열 폭 | 어디서 | 배치 | 뉴스 : 지표 |
       * | --- | --- | --- | --- |
       * | 584 | 뷰포트 1024 | 세로 | 열 폭 전부 |
       * | 681 | 뷰포트 1440 + 레일 | 나란히 | 385 : 280 |
       * | 784 | 뷰포트 1280 | 나란히 | 388 : 380 |
       * | 1020 | 뷰포트 1920 + 레일 | 나란히 | 624 : 380 |
       *
       * 어느 줄에서도 **뉴스가 지표보다 넓다**(FR-015). 컨테이너는 `StockDetailShell`의 본문
       * 열이 연다.
       */}
      <div className="mt-6 flex flex-col gap-4 @2xl:flex-row @2xl:items-start">
        {/*
          확인 표시(`data-saw="news"`)는 이 카드가 아니라 **목록 자체**가 갖는다
          (`RelatedNewsList`). 스펙의 기준이 "관련 뉴스 항목"이므로 제목 줄과 `더 보기`까지
          포함하는 카드에 붙이면 목록을 보지 않고 헤더만 스친 것도 확인으로 센다.
        */}
        <Surface as="section" aria-label="이 종목 관련 뉴스" pad="md" className="min-w-0 grow">
          {/*
            제목과 `더 보기`가 한 줄이다 — 목록은 앞 다섯 건만 그리므로(`RELATED_NEWS_SHOWN`)
            나머지로 가는 길이 카드 안에 있어야 한다.
          */}
          <header className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xs text-ink-faint">이 종목 관련 뉴스</h2>
            <IndustryNewsLink companyId={companyId} />
          </header>
          <RelatedNewsList companyId={companyId} range={range} />
        </Surface>

        {/* ── 3급 · 참고 지표 (T054·T055) — 단일 컨테이너, 카드형 금지(헌법 II) ── */}
        <MetricStrip companyId={companyId} />
      </div>
    </>
  );
}

/**
 * 헤더 우측 `더 보기` — 그 업종의 뉴스 목록(S4)으로 나간다.
 *
 * ### 기간·조회 상태와 무관하게 있다
 *
 * 목적지는 **업종 전체**이고 이 카드는 고른 기간의 직접 ∪ 업종이다(FR-017). 그래서 다섯 건이
 * 안 될 때도, 심지어 이 기간에 0건일 때도 갈 곳이 있다 — *"이 기간에는 없다"*를 읽은 사용자가
 * 다음에 하려는 일이 바로 이것이다. 건수로 링크를 켜고 끄면 기간 탭을 누를 때마다 헤더에서
 * 버튼이 나타났다 사라지고, 그 움직임은 옆의 `h2`까지 흔든다.
 *
 * ### 업종은 상세 조회에서 온다
 *
 * `useCompanyDetail`을 부르지만 **요청이 더 나가지는 않는다** — `PriceHeader`가 같은 키
 * (`qk.companyDetail`)를 쓰므로 TanStack Query가 하나로 합친다(AGENTS.md §4).
 *
 * 토픽 응답의 `items[].industry`를 쓰지 않는 이유: 그 목록에는 **다른 업종의 직접 영향
 * 토픽**도 섞여 있다(FR-017). 첫 행의 업종을 집으면 `엔비디아`에서 `금융` 뉴스 목록으로
 * 가는 링크가 만들어진다.
 *
 * <b>실패·조회 중에는 아무것도 그리지 않는다.</b> 여기에 오류 카드를 두면 상세 조회 하나가
 * 죽을 때 화면에 오류가 둘 뜬다 — 그 자리는 `PriceHeader`가 이미 갖고 있다(FR-028).
 */
function IndustryNewsLink({ companyId }: { companyId: number }) {
  const { data } = useCompanyDetail(companyId);
  if (!data) return null;

  const industry = data.company.industry;
  return (
    <Link
      href={industryNewsHref(industry)}
      className="px-1 text-xs text-ink-dim underline underline-offset-2 transition-colors hover:text-ink"
    >
      {/*
        **읽히는 이름은 업종을 갖고, 보이는 말은 `더 보기`뿐이다**(2026-09-07 오너 요청).

        `더 보기` 하나만 읽히면 스크린리더의 링크 목록에서 어디로 가는지 알 수 없다.
        `aria-label`로 이름만 늘리는 것은 §6이 막는 형태이므로(보이는 말과 읽히는 말이 갈린다)
        전체 문장을 `sr-only`로 두고 눈에 보이는 쪽을 `aria-hidden`으로 눌러 이름에서 뺀다 —
        §6이 툴팁에서 *"이으면 랭킹 랭킹으로 두 번 읽힌다"*고 적어 둔 것과 같은 대응이다.
        보이는 말이 이름에 그대로 들어 있으므로 Label in Name(2.5.3)도 성립한다.

        문장을 **한 조각으로** 넘긴다 — 조각이 둘이면 접근 가능한 이름을 만들 때 사이의 공백이
        사라져 `반도체뉴스 더 보기`가 읽힐 수 있다.
      */}
      <span className="sr-only">{`${industryLabel(industry)} 뉴스 더 보기`}</span>
      <span aria-hidden>더 보기</span>
    </Link>
  );
}
