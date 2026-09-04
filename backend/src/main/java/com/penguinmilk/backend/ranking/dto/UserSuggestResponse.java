package com.penguinmilk.backend.ranking.dto;

import com.penguinmilk.backend.auth.UserRef;
import java.util.List;

/**
 * openapi {@code UserSuggest} — {@code GET /api/ranking/suggest} (FR-010·011).
 *
 * <p><b>순위도 자산도 없다.</b> 그것이 이 응답의 요점이다 — 입력 중에 나가는 요청이라
 * 계산을 붙이지 않는다. 사용자가 하나를 고르면 그때 {@link UserSearchResponse}가
 * 순위표와 같은 행을 준다.
 *
 * <p>행 타입이 {@code UserRef}(001 소유)인 이유: 화면이 쓰는 사용자 표식은 id와 닉네임뿐이고
 * (헌법 VII) 여기서 새 표식을 만들면 같은 사람을 가리키는 모양이 두 개가 된다.
 *
 * @param q     서버가 다듬은 검색어. 화면은 응답이 <b>지금 친 글자에 대한 답인지</b>를 이 값으로 본다
 * @param items 닉네임 오름차순, 최대 5명. 없으면 빈 배열이고 화면은 목록을 열지 않는다
 */
public record UserSuggestResponse(String q, List<UserRef> items) {
}
