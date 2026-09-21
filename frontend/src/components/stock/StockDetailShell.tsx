import { BackLink } from "@/components/ui/BackLink";
import { MobileOrderBar } from "@/features/trade/MobileOrderBar";
import { OrderPanel } from "@/features/trade/OrderPanel";
import { SawScope } from "@/features/trade/SawScope";
import { StockDetailBody } from "./StockDetailBody";

/**
 * S5 종목 상세의 **바깥 배치** (T010·T027·T037 · `spec/screens.md S5`·§7 · FR-025·028).
 *
 * 조회하지 않고 배치만 한다 — 이 파일이 갖는 것은 뒤로가기 링크·좌우 2열·003 주문 패널
 * 자리뿐이다.
 *
 * > **머지 기록 (2026-09-02)** — 002 US2와 003 `-29`가 이 파일을 같은 날 고쳐 import 블록에서
 * > 충돌했다. 002는 본문 열을 `StockDetailBody`로 위임하고, 003은 `<aside>`에 `OrderPanel`과
 * > 하단 `MobileOrderBar`를 붙였다. **둘은 다른 자리라 내용 충돌이 아니었다** — `ChartSection`·
 * > `PriceHeader`·`Skeleton` import가 `StockDetailBody`로 옮겨간 것만 정리하면 됐다.
 *
 * 본문(헤더·차트·캡션·뉴스·지표)은 `StockDetailBody`가 갖는다 — 기간 탭 하나가 차트·캡션·
 * 뉴스를 함께 갱신해야 해서(FR-015) 클라이언트 경계가 거기 있다.
 *
 * > **배치 변경 (2026-09-04)** — 주문 패널이 `sticky`가 됐다: *"스크롤에 따라 사라지지 않고,
 * > 기본 위치는 옆 차트 박스 상단과 맞는다."* 같은 요구로 현재가 헤더를 2열 행 위로 올렸었는데,
 * > **2026-09-16에 그 헤더는 차트와 한 카드가 되어 본문 열로 돌아갔다**(`StockDetailBody`).
 * > 카드가 열의 첫 요소라 패널 상단과 자연히 같은 y가 되었고, 맞출 것이 없어졌다.
 *
 * 채워지는 순서:
 * | 영역 | 태스크 | 상태 |
 * | --- | --- | --- |
 * | 헤더(현재가·등락률·52주·기준환율·지연) | T023 `PriceHeader` | ✅ US1 · 차트와 한 카드(2026-09-16) |
 * | 기간 탭 · 가격·거래량 차트 | T024·T025·T026 `ChartSection` | ✅ US1 |
 * | 겹침 캡션 | T036 `OverlapCaption` | ✅ US2 · 같은 줄에 있던 토픽 핀(T034)은 2026-09-21에 걷혔다 |
 * | 관련 뉴스 | T035 `RelatedNewsList` | ✅ US2 |
 * | 참고 지표 | T054 `MetricStrip` | US4 |
 * | 주문 패널 | 003 T079 `OrderPanel` | ✅ `lg:` 우측 sticky 열. 모바일 CTA 바는 003 T081 |
 */
export function StockDetailShell({ companyId }: { companyId: number }) {
  return (
    /*
      확인 4항목의 클라이언트 경계. **이 껍데기는 서버 컴포넌트로 남긴다**(`AGENTS.md §8`) —
      배치만 하는 자리를 클라이언트로 내리면 그 아래 트리가 통째로 따라 내려간다. 그래서 값을
      여기서 만들지 않고 `SawScope`가 만들어 컨텍스트로 내려보낸다.
    */
    <SawScope companyId={companyId}>
      {/*
        좁은 화면 하단은 003의 고정 CTA 바(72px) 자리다 — 패딩으로 미리 비워 둔다.
        바 자체는 003이 붙인다. 여기서 빈 바를 그리면 아무 동작 없는 띠가 보인다.
      */}
      <div className="pb-[72px] lg:pb-0">
        {/*
          나가는 길은 화면마다 같은 모양이다 — S9 포트폴리오·S10 지갑과 같은 컴포넌트다.

          **`wide`(1440~)에서는 감춘다** (2026-09-16). 그 폭에는 왼쪽에 종목 레일이 서 있어
          목록이 이미 화면 안에 있고, 그러면 이 링크는 지금 보이는 것을 다시 열자고 말하는
          셈이 된다.

          **지우지는 않는다.** 001 FR-033이 *"하단에 자기 고정 요소를 세우는 화면에는
          되돌아가는 링크가 있어야 한다"*고 요구하는데, 그 화면(좁은 폭 · 하단 주문 바)이
          바로 레일이 없는 구간이다. `hidden`이 아니라 `wide:hidden`인 이유가 그것이다.
        */}
        <div className="wide:hidden">
          <BackLink href="/stocks">목록으로</BackLink>
        </div>

      {/* lg: 이상은 차트 우측에 주문 패널 320px 고정 열 (screens.md S5 · §8) */}
      {/* `mt-4`는 위 `목록으로`와의 간격이다. `wide`에서는 그 링크가 없어 카드가 맨 위에 선다 */}
      <div className="mt-4 flex flex-col gap-6 lg:flex-row">
        {/*
         * 본문 열은 통째로 `StockDetailBody`가 갖는다(T037). 기간 탭 하나가 차트·캡션·뉴스를
         * 함께 갱신해야 해서(FR-015) 그 셋 위에 클라이언트 경계가 필요했다.
         * 이 파일은 배치만 하고 조회하지 않으므로 **서버 컴포넌트로 남는다**.
         */}
        {/*
          `@container` — **뉴스·지표 행이 뷰포트가 아니라 이 열의 폭을 보게 한다**(2026-09-16).

          종목 레일이 생기면서 같은 1440 뷰포트에서도 이 열이 1049px일 때와 681px일 때가
          생겼다. 뷰포트 기준 `xl:`로는 그 둘을 가를 수 없어서, 681px에서도 3급 지표(380 고정)가
          1급 뉴스(285) 옆에 서고 **지표가 뉴스보다 넓어졌다** — 위계가 뒤집혔다(FR-015).

          ⚠️ `container-type: inline-size`는 **크기·레이아웃 억제**를 켠다. 여기 `overflow`를
          거는 것과 달리 `paint` 억제가 아니라서 backdrop root가 생기지 않는다 — 안쪽 `glass`
          뒤에 각진 상자가 비치는 그 사고(2026-09-04)와는 다른 속성이다. 그래도 같은 계열이라
          1440·1920 두 폭에서 유리 표면을 눈으로 확인했다.
        */}
        <div className="@container min-w-0 grow">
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
         *
         * ### 스크롤을 따라온다 (2026-09-04)
         *
         * 차트·뉴스·지표를 읽으려 내려가면 패널이 화면 위로 빠져나가고, 주문을 하려면 다시
         * 맨 위로 올라와야 했다. `lg:sticky lg:top-6`으로 뷰포트 상단 24px에 붙는다 —
         * 24px은 `layout.tsx` 콘텐츠 영역의 `py-6`과 같은 값이라 처음 위치와 붙은 위치의
         * 상단 여백이 같다. 스크롤은 문서가 소유하므로(`layout.tsx`) 별도 컨테이너가 없다.
         *
         * ⚠️ **`lg:self-start`가 없으면 `sticky`가 아무 일도 하지 않는다.** flex 행의 기본
         * `align-items: stretch`가 이 열을 본문 열 높이(차트+뉴스+지표)만큼 늘려 버리고,
         * 자기 컨테이너와 높이가 같은 요소는 움직일 여지가 없다.
         *
         * ⚠️ **이 열에 `overflow`를 걸지 않는다.** 짧은 창에서 패널이 넘칠 때를 대비해
         * `lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto`를 붙였다가 되돌렸다 —
         * `overflow`가 `visible`이 아닌 조상은 **backdrop root**가 되고, 그 안의
         * `backdrop-filter`(`glass`)가 조상의 **모서리가 각진 사각형**을 패널 뒤에 그린다.
         * 둥근 패널 뒤로 각진 상자가 비쳐 보인다(2026-09-04 사용자 보고).
         *
         * 그래서 넘침은 막지 않는다. 패널은 400px 남짓이라 `lg:`(1024) 화면에서 뷰포트를
         * 넘는 경우가 사실상 없다. 넘치는 상황이 생기면 `overflow`가 아니라 **패널 내용을
         * 줄이는 쪽**으로 푼다 — 유리 표면 위에서 스크롤 컨테이너를 만들 수 없다.
         */}
        <aside
          data-tour="order"
          className="hidden lg:sticky lg:top-6 lg:block lg:w-[320px] lg:shrink-0 lg:self-start"
          data-company-id={companyId}
        >
          <OrderPanel companyId={companyId} />
        </aside>
      </div>

      {/* 모바일 주문 진입(T081) — 위 `pb-[72px]`이 비워 둔 자리에 앉는다. `lg:` 이상은 스스로 숨는다. */}
          <MobileOrderBar companyId={companyId} />
      </div>
    </SawScope>
  );
}
