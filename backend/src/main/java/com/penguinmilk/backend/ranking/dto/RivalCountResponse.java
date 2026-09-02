package com.penguinmilk.backend.ranking.dto;

/**
 * {@code POST /api/rivals} 201 응답 (FR-010·011).
 *
 * <p>등록 후 내 라이벌 수. <b>이미 등록된 상대여도 같은 응답</b>을 준다 — 상태를 바꾸지 않고
 * 현재 수를 그대로 돌려준다(멱등, research R-07). 계약의 {@code Error.code}에 "이미 등록됨"에
 * 해당하는 값이 없기도 하고, `✓ 라이벌`을 두 번 눌러도 같은 화면이 되는 쪽이 단순하다.
 */
public record RivalCountResponse(int rivalCount) {
}
