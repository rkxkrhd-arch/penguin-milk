package com.penguinmilk.backend.order.dto;

import java.time.OffsetDateTime;

/**
 * openapi {@code OrderPanel.market} — 개폐 판정(research.md R-06, FR-003·004).
 *
 * @param open       현재 열려 있는지 (서버 시각 기준)
 * @param nextOpenAt 닫혀 있을 때 다음 거래일 개장(한국시간). 열려 있으면 {@code null}
 * @param closesAt   열려 있을 때 마감 시각. 닫혀 있으면 {@code null}
 */
public record MarketState(boolean open, OffsetDateTime nextOpenAt, OffsetDateTime closesAt) {
}
