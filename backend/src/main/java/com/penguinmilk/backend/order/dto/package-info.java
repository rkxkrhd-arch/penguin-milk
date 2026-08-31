/**
 * 003 주문 API 응답 DTO — {@code specs/001-foundation/contracts/openapi.yaml}의
 * {@code OrderPanel}·{@code OrderPreview}(allOf {@code Costs})·{@code OrderResult}·{@code MyOrder}와 1:1.
 *
 * <p><b>PROVISIONAL</b>: 필드·타입은 openapi 스키마를 옮긴 것이나, {@code OpenApiDiffTest}
 * ({@code /v3/api-docs} ↔ openapi.yaml)로 검증하지 못했다(이 세션 셸 비활성). 컨트롤러 배선(T029)
 * 시 springdoc 애노테이션과 함께 최종 대조하고 T070에서 diff 0을 확인한다(analyze F2).
 * 필요 시 openapi {@code 422}→{@code 409} 정합(T074)도 이때 반영한다(research.md R-17).
 */
package com.penguinmilk.backend.order.dto;
