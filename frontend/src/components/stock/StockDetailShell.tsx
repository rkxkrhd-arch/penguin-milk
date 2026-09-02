import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { MobileOrderBar } from "@/features/trade/MobileOrderBar";
import { OrderPanel } from "@/features/trade/OrderPanel";
import { ChartSection } from "./ChartSection";
import { PriceHeader } from "./PriceHeader";
import { Skeleton } from "./Skeleton";

/**
 * S5 종목 상세의 **영역 배치** (T010·T027 · `spec/screens.md S5`·§7 · FR-025·028).
 *
 * 서버 컴포넌트다 — 첫 페인트를 서버에서 내보내고(plan.md 기술 접근 4), **조회하는 영역만**
 * 클라이언트 컴포넌트로 내려간다. 이 파일은 아무것도 조회하지 않으므로 배치가 서버에서 온다.
 *
 * **영역을 먼저 고정하는 이유**: 각 영역이 따로 조회하므로(FR-028) 도착 순서가 매번 다르다.
 * 자리를 미리 잡아두지 않으면 뉴스가 먼저 와서 위로 붙고 차트가 나중에 밀어내며 화면이 튄다.
 *
 * 채워지는 순서:
 * | 영역 | 태스크 | 상태 |
 * | --- | --- | --- |
 * | 헤더(현재가·등락률·52주·기준환율·지연) | T023 `PriceHeader` | ✅ US1 |
 * | 기간 탭 · 가격·거래량 차트 | T024·T025·T026 `ChartSection` | ✅ US1 |
 * | 토픽 핀 · 겹침 캡션 | T034 `TopicPin` · T036 `OverlapCaption` | US2 |
 * | 관련 뉴스 | T035 `RelatedNewsList` | US2 |
 * | 참고 지표 | T054 `MetricStrip` | US4 |
 * | 주문 패널 | 003 T079 `OrderPanel` | ✅ `lg:` 우측 열. 모바일 CTA 바는 003 T081 |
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

      {/* `h1`은 `PriceHeader`가 갖는다 — 여기에도 두면 문서에 `h1`이 둘이 된다 */}

      {/* lg: 이상은 차트 우측에 주문 패널 320px 고정 열 (screens.md S5 · §8) */}
      <div className="mt-4 flex flex-col gap-6 lg:flex-row">
        <div className="min-w-0 grow">
          {/* ── 1급 · 헤더 (T023) ── */}
          <PriceHeader companyId={companyId} />

          {/* ── 1급 · 차트 (T024·T025·T026) · 화면의 40% ── */}
          <ChartSection companyId={companyId} />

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
         * 주문 패널 — 002가 비워 둔 자리에 003이 붙였다(T079, 2026-09-02).
         * 패널이 필요한 값(`market`·`quote`·`fx`·`cashKrw`·`holdingQty`·`maxBuyQty`)은
         * **자기가 `GET /api/companies/{id}/order-panel`로 가져온다** — 002가 넘길 props가 없다.
         * 로그인·장 개폐·수량 상태도 패널이 소유한다(002가 들고 있으면 소유가 뒤섞인다).
         *
         * ⚠️ `aria-hidden`을 걸지 않는다 — 여기 수량 입력과 매수/매도 버튼이 들어 있고,
         * 숨긴 조상 안의 버튼은 **스크린리더에는 안 보이면서 Tab으로는 잡힌다**(WCAG 4.1.2).
         *
         * `lg:` 미만은 이 열을 감추고 하단 고정 CTA 바 → 바텀시트로 간다(T081, 아래).
         */}
        <aside className="hidden lg:block lg:w-[320px] lg:shrink-0" data-company-id={companyId}>
          <OrderPanel companyId={companyId} />
        </aside>
      </div>

      {/* 모바일 주문 진입(T081) — 위 `pb-[72px]`이 비워 둔 자리에 앉는다. `lg:` 이상은 스스로 숨는다. */}
      <MobileOrderBar companyId={companyId} />
    </div>
  );
}
