package com.penguinmilk.backend.ranking.dto;

import com.penguinmilk.backend.fx.FxQuote;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * openapi {@code Ranking} — {@code GET /api/ranking} (FR-001~004·012).
 *
 * <p>필드 이름이 계약과 1:1이어야 한다 — {@code RankingContractTest}가 200 응답의 최상위 속성
 * 이름 집합을 계약과 대조한다.
 *
 * @param updatedAt 마지막 ZSET 갱신 시각(`ranking:updated_at`). 스트림이 멈추면 그 시각이 그대로
 *                  드러나는 것이 의도다 — 응답 시각을 넣으면 지연이 숨겨진다(spec Edge Cases).
 * @param fx        조회 시점 환율 게이트 값. 성공값이 한 번도 없으면 {@code null} —
 *                  국내 종목만 보유한 사용자의 순위까지 503으로 막지 않는다(001 FR-019).
 *                  <b>점수를 만든 환율이라는 보장은 아니다</b>: 점수는 ZSET에 이미 들어 있고
 *                  007 스트림이 다른 시점 값으로 썼을 수 있다.
 * @param me        내 행. 신규 가입자도 포함된다(가입 커밋 후 등재 + 조회 시 자가 복구).
 *                  {@code null}은 현재가·환율을 못 읽어 자가 복구까지 실패한 때뿐이고,
 *                  그때도 {@code top}·{@code around}는 정상이다.
 * @param around    내 순위 ±3. 내가 {@code top} 안이거나 사용자 수가 N 미만이면 빈 배열.
 */
public record RankingResponse(
        String tab,
        OffsetDateTime updatedAt,
        FxQuote fx,
        int total,
        int rivalCount,
        Row me,
        List<Row> top,
        List<Row> around) {

    /**
     * openapi {@code RankingRow}.
     *
     * @param totalAssetKrw 원화만. 달러 병기는 랭킹에 없다(FR-003)
     * @param checkRatePct  주문 0건이면 {@code null} → 화면 `—`. 30 미만은 화면이 흐리게 그린다.
     *                      <b>정렬에는 동점일 때만 관여한다</b>(FR-001·003)
     * @param isRival       viewer 기준. 내 행은 {@code false}이고 화면에 버튼도 없다
     */
    public record Row(
            int rank,
            long userId,
            String nickname,
            long totalAssetKrw,
            BigDecimal returnPct,
            BigDecimal checkRatePct,
            boolean isRival,
            boolean isMe) {
    }
}
