package com.penguinmilk.backend.scoring.dto;

import java.util.List;

/**
 * {@code GET /api/users/me/orders} 200 (FR-019·020).
 *
 * <p>{@code hasMore}는 전체 건수가 아니다 — 화면이 필요한 것은 "더 보기 버튼을 그릴까"뿐이고,
 * 총 개수를 내리면 그것을 세는 질의가 하나 더 붙는다.
 *
 * @param page 요청한 페이지를 되돌려준다. 화면이 다음 페이지를 만들 때 쓴다
 */
public record MyOrdersResponse(List<MyOrder> items, int page, boolean hasMore) {
}
