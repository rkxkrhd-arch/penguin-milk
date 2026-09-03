package com.penguinmilk.backend.order.dto;

import com.penguinmilk.backend.wallet.Order;

/**
 * openapi {@code Saw} — 확인 정보 4항목(FR-007, research.md R-12). 판정은 프론트(002 상호작용 신호),
 * 저장은 {@code orders.saw_*} 4컬럼이 전부. 별도 열람 이벤트·파이프라인 없음.
 */
public record Saw(boolean news, boolean chart, boolean volume, boolean fin) {

    public static Saw of(Order o) {
        return new Saw(o.isSawNews(), o.isSawChart(), o.isSawVolume(), o.isSawFin());
    }
}
