package com.penguinmilk.backend.ranking.dto;

import java.util.List;

/**
 * openapi {@code UserSearch} — {@code GET /api/ranking/search} (FR-010·011).
 *
 * <p>행 타입이 {@link RankingResponse.Row}인 것이 요점이다. 검색 결과는 랭킹 표의 한 줄과
 * <b>같은 것</b>이고, 그래서 화면도 같은 컴포넌트로 그리고 {@code + 라이벌} 버튼도 그대로 붙는다.
 * 검색 전용 행 타입을 만들면 필드가 하나 어긋나는 순간 두 화면이 다른 값을 보여 준다.
 *
 * @param q     서버가 다듬은 검색어. 화면의 {@code "펭귄" 3명} 문구가 이 값을 쓴다 —
 *              사용자가 친 원본을 화면이 따로 들고 있으면 앞뒤 공백이 그대로 인용문에 실린다
 * @param total 일치한 전체 인원. {@code items.size()}보다 클 수 있다(상위 {@code LIMIT}명만 준다)
 * @param items 순위 오름차순. 0건이어도 오류가 아니라 빈 배열이다
 */
public record UserSearchResponse(String q, int total, List<RankingResponse.Row> items) {
}
