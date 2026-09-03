import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { MobileOrderBar } from "@/features/trade/MobileOrderBar";
import { OrderPanel } from "@/features/trade/OrderPanel";
import { StockDetailBody } from "./StockDetailBody";

/**
 * S5 종목 상세의 **바깥 배치** (T010·T027·T037 · `spec/screens.md S5`·§7 · FR-025·028).
 *
 * 서버 컴포넌트다 — 첫 페인트를 서버에서 내보내고(plan.md 기술 접근 4), **조회하는 영역만**
 * 클라이언트로 내려간다. 이 파일이 갖는 것은 뒤로가기 링크·좌우 2열·003 주문 패널 자리뿐이고
 * 조회를 하지 않으므로 서버에 남는다.
 *
 * > **머지 기록 (2026-09-02)** — 002 US2와 003 `-29`가 이 파일을 같은 날 고쳐 import 블록에서
 * > 충돌했다. 002는 본문 열을 `StockDetailBody`로 위임하고, 003은 `<aside>`에 `OrderPanel`과
 * > 하단 `MobileOrderBar`를 붙였다. **둘은 다른 자리라 내용 충돌이 아니었다** — `ChartSection`·
 * > `PriceHeader`·`Skeleton` import가 `StockDetailBody`로 옮겨간 것만 정리하면 됐다.
 *
 * 본문(헤더·차트·핀·캡션·뉴스·지표)은 `StockDetailBody`가 갖는다 — 기간 탭 하나가 그 셋을
 * 함께 갱신해야 해서(FR-015) 클라이언트 경계가 거기 있다.
 *
 * 채워지는 순서:
 * | 영역 | 태스크 | 상태 |
 * | --- | --- | --- |
 * | 헤더(현재가·등락률·52주·기준환율·지연) | T023 `PriceHeader` | ✅ US1 |
 * | 기간 탭 · 가격·거래량 차트 | T024·T025·T026 `ChartSection` | ✅ US1 |
 * | 토픽 핀 · 겹침 캡션 | T034 `TopicPin` · T036 `OverlapCaption` | ✅ US2 |
 * | 관련 뉴스 | T035 `RelatedNewsList` | ✅ US2 |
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
        {/*
         * 본문 열은 통째로 `StockDetailBody`가 갖는다(T037). 기간 탭 하나가 차트·핀·뉴스를
         * 함께 갱신해야 해서(FR-015) 그 셋 위에 클라이언트 경계가 필요했다.
         * 이 파일은 배치만 하고 조회하지 않으므로 **서버 컴포넌트로 남는다**.
         */}
        <div className="min-w-0 grow">
          <StockDetailBody companyId={companyId} />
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
