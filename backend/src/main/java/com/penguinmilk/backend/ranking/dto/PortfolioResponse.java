package com.penguinmilk.backend.ranking.dto;

import com.penguinmilk.backend.order.dto.CompanyRef;
import java.math.BigDecimal;
import java.util.List;

/**
 * openapi {@code Portfolio} — {@code GET /api/users/{userId|me}/portfolio} (FR-014~016·022).
 *
 * <p><b>비노출을 타입에서 끊는다</b>(FR-015, 헌법 VII). 실명·이메일·구글 프로필·주문 시각·
 * 개별 체결 이력·<b>보유 수량</b>에 해당하는 필드가 이 레코드와 {@link Holding} 어디에도 없다.
 * 화면에서 가리는 방식이면 네트워크에는 실려 나간다 — 애초에 담지 않는다.
 * {@code PortfolioPiiTest}가 응답 JSON에서 그 키들의 부재를 단언한다.
 *
 * @param scorecard 본인 열람일 때만. 타인은 {@code null}
 * @param cutIn     본인 열람 시 판정된 조건 1개(③⑤⑥⑦). 없으면 {@code null}
 */
public record PortfolioResponse(
        long userId,
        String nickname,
        int rank,
        long totalAssetKrw,
        BigDecimal returnPct,
        BigDecimal checkRatePct,
        BigDecimal cashRatioPct,
        List<Holding> holdings,
        List<SawTopic> sawTopics,
        boolean isRival,
        boolean isMe,
        Scorecard scorecard,
        CutIn cutIn) {

    /**
     * 주문 전에 연 뉴스 한 줄 (FR-027 · 003 FR-007).
     *
     * <p><b>주문을 달고 있지 않은 것이 이 타입의 요점이다.</b> 체결 시각·종목·수량이 함께 가면
     * 개별 체결 이력이 되어 FR-015와 헌법 VII를 깬다. 주문 하나와 기사를 짝지어 보는 것은
     * 본인 주문 목록({@code MyOrder.sawNewsTopics}, FR-024)에만 있다.
     *
     * @param title 생성 전이면 {@code null} — 화면이 `M/D 토픽`으로 대체한다
     */
    public record SawTopic(long id, String title, java.time.LocalDate date) {
    }

    /**
     * 보유 종목 한 줄 — 비중·수익률·평가액만.
     *
     * <p>{@code qty}·{@code avgPriceLocal}·{@code avgFxRate}·손익 분해가 <b>없는 것이 이 타입의 요점</b>이다.
     * 지갑 화면(S10, 003 {@code WalletCard})은 같은 모양에 수량·평단이 더 있지만, 그건 본인 지갑이다.
     */
    public record Holding(
            CompanyRef company,
            BigDecimal weightPct,
            BigDecimal returnPct,
            long valueKrw) {
    }

    /**
     * 누적 성적표(FR-022) — 본인 포트폴리오 하단.
     *
     * @param mddPct        일별 랭킹 스냅샷 기준 최대 낙폭. 표본이 하루뿐이면 0
     * @param contributions 종목별 기여도(%p). 매매 비용은 현금에서만 빠지므로 합이 총 손익과
     *                      비용만큼 다르다 — 화면이 각주로 밝힌다
     */
    public record Scorecard(
            BigDecimal cumulativeReturnPct,
            BigDecimal checkRatePct,
            BigDecimal mddPct,
            List<Contribution> contributions) {
    }

    /** 종목별 기여도 = (실현 + 미실현) ÷ 시드, %p. */
    public record Contribution(CompanyRef company, BigDecimal pctPoints) {
    }

    /**
     * openapi {@code Portfolio.cutIn} — 003 {@code CutInRule.imageKey()} 중
     * {@code PORTFOLIO_VIEW} 것(③ sold_too_early · ⑤ genius · ⑥ hodl · ⑦ watching).
     * 이미지 파일이 없어도 클라이언트는 조용히 무시한다(003 FR-018).
     */
    public record CutIn(String key) {
    }
}
