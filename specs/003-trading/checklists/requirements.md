# Specification Quality Checklist: 펭귄밀크 실시간 모의투자 (003-trading)

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-08-26
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs)
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous
- [x] Success criteria are measurable
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified
- [x] Scope is clearly bounded
- [x] Dependencies and assumptions identified

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification

## Notes

- Validation 1회차(2026-08-26) 전 항목 통과. 2회차(2026-08-27, `/speckit-clarify` 반영 후) 재검증 — 16/16 유지, 상태 변경 0건.
- clarify 세션(2026-08-27)에서 오너가 확정한 것: **매매 비용을 실제 차감**(매수·매도 위탁수수료, 국내 증권거래세, 미국 SEC 수수료) · **체결 전 확인 다이얼로그** 신설 · 해외주식 양도소득세는 **표시 전용** · 수수료율·세율은 `spec/plan.md §14` 단일 출처 · 랭킹 총 평가자산 정의 무변경(FR-028).
- **Cushion 반영 완료(2026-08-27)** — `FR-027`의 단일 출처가 실제로 존재한다. `spec/plan.md §14`에 매매 비용·양도소득세 상수 + `경고 3`(2026-08 기준 근사치, 3주차 확정), `spec/plan.md §7-1`에 확인 다이얼로그 목업(기존 7-1 체결 결과 → **7-2**, 컷인 → **7-3**으로 이동), `spec/features.md §6`에 `OR-13`·`OR-14`, `spec/screens.md §6`에 `TradeConfirmDialog`.
- ⚠️ **미확정** — `§14 경고 3`의 요율 5개는 2026-08 기준 근사치다. **3주차에 팀이 실제 값을 확정**해야 한다. 특히 미국 SEC 수수료율은 매년, 미국 위탁수수료는 증권사·우대 여부에 따라 크게 바뀐다.
- clarify에서 발견·수정한 기존 오류: `US2` 시나리오 1·Independent Test의 체결금액이 `₩1,608,000`이었으나 실제는 `₩1,608,588`(412.30 × 3 × 1,300.5). Cushion `plan.md §7-2` 목업도 함께 정정했다.
- 돈 경로 스펙이다 — 헌법 IX(테스트 선행·MR에 테스트 포함)와 워크플로(리뷰어 2명)가 적용된다. C안 채택으로 정산식이 바뀌었으므로 plan 단계에서 **FR-001(MAX)·FR-005·FR-006·FR-025·FR-026·FR-028**을 테스트 먼저 쓴다. 특히 `MAX` 수량은 수수료를 포함해야 매수 후 현금이 음수가 되지 않는다(`SC-007`).
- Items marked incomplete require spec updates before `/speckit-clarify` or `/speckit-plan`
