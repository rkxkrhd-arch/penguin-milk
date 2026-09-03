package com.penguinmilk.backend.wallet;

/**
 * 확인율 집계 한 줄 — {@code orders.saw_*} 4컬럼의 SQL 집계 결과(004 FR-021).
 *
 * <p>파생 값을 저장하지 않으므로(헌법 V) 확인율은 매번 이 집계에서 나온다. 산식은
 * {@code backend.scoring.CheckRate}가 갖고, 여기는 그 입력만 나른다.
 *
 * @param userId     사용자
 * @param orderCount 그 사용자 주문 수. 0이면 이 행 자체가 없다(GROUP BY 결과라)
 * @param sawSum     {@code saw_news}+{@code saw_chart}+{@code saw_volume}+{@code saw_fin} 참 개수 합
 */
public record SawAggregate(Long userId, Long orderCount, Long sawSum) {
}
