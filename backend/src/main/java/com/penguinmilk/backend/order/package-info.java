/**
 * 003-trading — 주문 쓰기 경로. 확인 다이얼로그 → 즉시 전량 체결 → 결과.
 *
 * <p>001 모듈러 모놀리스 안의 도메인 패키지 하나(새 배포 단위 없음 — 헌법 V).
 * 조회·환율·손익 분해의 단일 통과 지점({@code backend.fx.FxGate},
 * {@code backend.quote.QuoteService}, {@code backend.wallet.AssetValuationService})은 재사용만 한다(헌법 III·VI).
 * {@code fx_rate} 테이블·Redis 저수준 접근을 이 패키지에 두지 않는다({@code ConstitutionArchTest}).
 *
 * <p>스펙: {@code specs/003-trading/}. 요율·세율 단일 출처는
 * {@code backend.common.config.TradingCostRates} → {@code spec/plan.md §14}(FR-027).
 */
package com.penguinmilk.backend.order;
