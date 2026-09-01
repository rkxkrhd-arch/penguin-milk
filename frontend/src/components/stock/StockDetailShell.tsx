import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Skeleton } from "./Skeleton";

/**
 * S5 종목 상세의 **영역 배치와 로딩 스켈레톤** (T010 · `spec/screens.md S5`·§7 · FR-025·028).
 *
 * 서버 컴포넌트다 — 첫 페인트를 서버에서 내보내고(plan.md 기술 접근 4), 데이터가 붙는
 * 영역만 US1~US4가 클라이언트 컴포넌트로 교체한다. 지금은 어떤 조회도 하지 않는다.
 * 그래서 `Skeleton`을 `./Skeleton`(클라이언트 지시자 없는 모듈)에서 가져온다.
 *
 * **영역을 먼저 고정하는 이유**: 각 영역이 따로 조회하므로(FR-028) 도착 순서가 매번 다르다.
 * 자리를 미리 잡아두지 않으면 뉴스가 먼저 와서 위로 붙고 차트가 나중에 밀어내며 화면이 튄다.
 *
 * 채워지는 순서:
 * | 영역 | 태스크 |
 * | --- | --- |
 * | 헤더(현재가·등락률·52주·기준환율·지연) | T023 `PriceHeader` — **`h1`을 종목명으로 교체한다** |
 * | 기간 탭 | T024 `RangeTabs` |
 * | 가격·거래량 차트 | T025 `PriceChart` · T026 `VolumeChart` |
 * | 토픽 핀 · 겹침 캡션 | T034 `TopicPin` · T036 `OverlapCaption` |
 * | 관련 뉴스 | T035 `RelatedNewsList` |
 * | 참고 지표 | T054 `MetricStrip` |
 * | 주문 패널 | **003** — 002는 자리만 비워 둔다(FR-025) |
 */
export function StockDetailShell({ companyId }: { companyId: number }) {
  return (
    // 좁은 화면 하단은 003의 고정 CTA 바(72px) 자리다 — 패딩으로 미리 비워 둔다.
    // 바 자체는 003이 붙인다. 여기서 빈 바를 그리면 아무 동작 없는 띠가 보인다.
    <div className="pb-[72px] lg:pb-0">
      <Link
        href="/stocks"
        className="inline-flex items-center gap-1.5 text-sm text-ink-dim transition-colors hover:text-ink"
      >
        <ArrowLeft aria-hidden className="size-4" />
        목록으로
      </Link>

      {/*
       * 문서에 제목이 하나는 있어야 한다 — 스켈레톤은 전부 `aria-hidden`이라 이게 없으면
       * 스크린리더에서 이 페이지는 제목 없는 영역 묶음이 된다.
       * screens.md S5의 제목은 **종목명**이고 아직 조회 전이므로 sr-only로 둔다.
       * T023이 `PriceHeader`를 넣을 때 보이는 종목명 `h1`으로 교체한다.
       */}
      <h1 className="sr-only">종목 상세</h1>

      {/* lg: 이상은 차트 우측에 주문 패널 320px 고정 열 (screens.md S5 · §8) */}
      <div className="mt-4 flex flex-col gap-6 lg:flex-row">
        <div className="min-w-0 grow">
          {/* ── 1급 · 헤더 (T023) ── */}
          <section aria-label="현재가">
            <span className="sr-only">불러오는 중</span>
            <Skeleton className="h-6 w-48" />
            <Skeleton className="mt-3 h-7 w-32" />
            <Skeleton className="mt-2 h-12 w-64" />
            <Skeleton className="mt-3 h-4 w-56" />
          </section>

          {/* ── 1급 · 차트 (T025·T026) · 화면의 40% ── */}
          <section aria-label="차트" className="glass mt-6 rounded-3xl p-6">
            {/* 격자를 **먼저** 그린다 — `screens.md §7`이 *"차트는 그리드라인 먼저,
                라인은 페이드인"*으로 정해 놨다(FR-028). 데이터 없이도 축이 서 있으면
                화면이 비어 보이지 않고, 선이 도착할 때 높이가 변하지 않는다. */}
            <ChartGrid className="h-64" lines={5} />
            <Skeleton className="mt-4 h-4 w-40" />
            <ChartGrid className="mt-2 h-24" lines={3} />
          </section>

          {/* ── 1급 · 겹침 캡션 (T036) — ★ 데모 무기라 차트 바로 아래 accent 한 줄 ── */}
          <div className="mt-3">
            <Skeleton className="h-5 w-80" />
          </div>

          {/* ── 관련 뉴스(1급·FILL) + 참고 지표(3급·380 고정)를 같은 행에 ──
              배치 근거는 screens.md S5 '배치 결정(2026-08-27)'. 위계는 크기와 폭으로 만든다. */}
          <div className="mt-6 flex flex-col gap-4 xl:flex-row">
            <section aria-label="이 종목 관련 뉴스" className="glass min-w-0 grow rounded-2xl p-5">
              <Skeleton className="h-4 w-32" />
              <div className="mt-4 space-y-3">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-11/12" />
                <Skeleton className="h-5 w-10/12" />
              </div>
            </section>

            {/* 3급 — 단일 컨테이너다. 지표 사이에 테두리·개별 배경을 두지 않는다(헌법 II) */}
            <section
              aria-label="참고 지표"
              className="rounded-xl bg-void-2 px-4 py-3 xl:w-[380px] xl:shrink-0"
            >
              <Skeleton className="h-3 w-16" />
              <div className="mt-3 grid grid-cols-3 gap-3">
                {Array.from({ length: 7 }, (_, i) => (
                  <div key={i}>
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="mt-1.5 h-3 w-3/4" />
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        {/*
         * 주문 패널 자리 — **002는 영역만 확보하고 비워 둔다**(FR-025).
         * 003이 이 자리에 `features/trade/OrderPanel`을 붙인다. 002가 미리 붙이면
         * 로그인·장 개폐·수량 상태를 002가 들고 있게 되고, 소유가 뒤섞인다.
         *
         * ⚠️ `aria-hidden`을 걸지 않는다 — 003이 여기에 수량 입력과 매수/매도 버튼을
         * 넣는데, 숨긴 조상 안의 버튼은 **스크린리더에는 안 보이면서 Tab으로는 잡힌다**
         * (WCAG 4.1.2). 비어 있는 `<aside>`는 숨길 필요가 없다.
         */}
        <aside className="hidden lg:block lg:w-[320px] lg:shrink-0" data-company-id={companyId} />
      </div>
    </div>
  );
}

/**
 * 차트 격자 — 스켈레톤이 아니라 **실제로 계속 남는 축**이다(`screens.md §7`).
 * 그래서 `animate-pulse`를 걸지 않는다. 깜빡이면 로딩이 끝나도 끝난 것처럼 보이지 않는다.
 *
 * `justify-between`으로 놓는다 — 절대 위치 + 인라인 `style`로 `top: (i/rows)*100%`를
 * 계산하면 마지막 선이 `top: 100%`에 앉아 상자 **밖으로** 1px 삐져나가고,
 * 인라인 style은 AGENTS.md §0이 금지한다.
 */
function ChartGrid({ className = "", lines }: { className?: string; lines: number }) {
  return (
    <div aria-hidden className={`flex w-full flex-col justify-between ${className}`}>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="h-px w-full bg-line-faint/30" />
      ))}
    </div>
  );
}
