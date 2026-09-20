# Specification Quality Checklist: 실시간 시세 전파와 자산 푸시

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-09-15
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs) — **문서화된 예외**
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders
- [x] All mandatory sections completed

> **예외 근거**: 이 스펙은 전송 방식 이름(WebSocket·SSE)을 본문에 쓴다. 전송 선택 자체가
> 요구사항이기 때문이며, `008-platform`이 같은 이유로 같은 예외를 먼저 썼다(`008` 머리말 —
> "이 스펙에서는 기술 선택 자체가 요구사항이다"). 그 선례를 따르고 스펙 §"구성요소 이름을 그대로
> 쓰는 이유"에 근거를 남겼다.
>
> 그 예외 밖에서는 구현 이름을 쓰지 않았다. FR 본문은 Kafka·Redis·Spring·Zustand를 부르지 않고
> "수집 채널"·"현재가 조회 경로"·"5초 마이크로배치"처럼 역할로 적었다.

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain — **0개 (Q1·Q2·Q3 확정, 2026-09-15)**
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
- [x] No implementation details leak into specification (위 예외 범위 내)

## Notes

**확정된 질문 3개** (2026-09-15, 스펙 Clarifications에 기록)

| | 질문 | 답 | 스펙 반영 |
| --- | --- | --- | --- |
| Q1 | 원천 수집기를 011에 포함하나 | **포함한다** — 원천부터 화면까지 한 줄 | FR-001~004 유지. 백필 무충돌 근거를 Clarifications에 기록 |
| Q2 | 미국도 실시간으로 전환하나 | **전송만 전환, 값의 지연은 원천 그대로** | FR-001 재작성 · FR-001a 신설 · Out of Scope 2항목 추가 · 정정 대상에서 002·003 제외 |
| Q3 | 연결 상태를 인스턴스 간 공유하나 | **공유하지 않는다** (단일 활성 인스턴스) | FR-032·FR-033 신설 |

**Q2가 이 스펙에서 가장 큰 결정이었다.** "전송 방식"과 "값의 지연"을 가른 덕에 정정 대상이 일곱
곳에서 **007·008 두 곳**으로 줄었고, `002`의 `15분 지연` 배지와 `003`의 매매 규칙을 건드리지 않게
되었다. 지연 해제는 별도 결정으로 Out of Scope에 남았다.

**측정으로 확정할 값** (plan 단계)

- FR-006·FR-021의 "일정 간격"과 SC-003의 "초당 상한" — 화면이 그릴 수 있는 속도와 체감 사이에서
  정한다. 지금 숫자를 박으면 근거 없는 상수가 된다.
- FR-029의 연결 수 상한 — SC-009의 측정 결과에서 나온다.

**plan 단계 0순위 확인 사항**

- 원천의 실시간 채널 제공 여부와 **시장별 차이** — 지연시세를 스트림으로 주는 채널이 있는가
- 동시 구독 종목 상한 — 현재 종목 수보다 작으면 `FR-004`의 분기가 실제로 동작해야 한다
- 실시간 채널이 주기 조회와 **별개 한도**인가 — `009 US1` 과거 시세 백필과 겹치는 지점

**측정으로 확정할 값** (plan 단계)

- FR-006·FR-021의 "일정 간격"과 SC-003의 "초당 상한" — 화면이 그릴 수 있는 속도와 체감 사이에서
  정한다. 지금 숫자를 박으면 근거 없는 상수가 된다.
- FR-029의 연결 수 상한 — SC-009의 측정 결과에서 나온다.
