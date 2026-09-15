# Specification Quality Checklist: 2차 MVP — 과거 뉴스 열람과 과거 모의투자

**Purpose**: 계획 단계로 넘어가기 전에 스펙의 완성도와 품질을 검증합니다
**Created**: 2026-09-14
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

**1차 검증에서 걸린 것과 고친 내용**

| # | 항목 | 무엇이 문제였나 | 어떻게 고쳤나 |
| --- | --- | --- | --- |
| 1 | 구현 세부 노출 | 원본 기획서가 클래스 이름(`NewsDateResolver`·`AssetValuationService`·`QuoteService`)과 저장소 이름(Redis)을 그대로 적고 있어서, 그대로 옮기면 스펙이 설계를 지정하게 됩니다 | 클래스 이름을 전부 걷어내고 **역할로 바꿔 적었습니다**: "뉴스 날짜 단일 원천", "총 평가자산 계산", "실시간 현재가"입니다. 어떤 클래스로 만들지는 `/speckit-plan`이 정합니다 |
| 2 | 검증 불가능한 요구 | 초안의 "look-ahead를 막는다"는 참·거짓을 판정할 수 없습니다 | **FR-035에 데이터 종류별 조건 표**를 넣고 **SC-001을 "커서 이후 날짜 레코드 0건"**으로 셀 수 있게 바꿨습니다 |
| 3 | 미결정 항목이 FR을 막고 있었음 | 백필 구간 길이가 정해지지 않아 여러 FR이 값을 적을 수 없었습니다 | FR이 길이를 값으로 박지 않고 **"확정 구간"을 읽도록** 썼습니다. 결정이 나도 FR을 고칠 필요가 없고 FR-008이 기록하는 값만 달라집니다 |
| 4 | `[NEEDS CLARIFICATION]` 세 건 | 초안에 백필 구간·미생성 구간 UI·동시 세션 수 세 건을 남겼습니다 | 셋 다 **Assumptions의 명시적 가정으로 옮겼습니다.** 앞의 둘은 원본 `§12 남은 결정`이 이미 추적하고 있어 스펙이 다시 물을 자리가 아니고, 셋째는 기본값을 정하고 **오너 확인 필요**라고 적었습니다 |
| 5 | 빠진 요구 하나 | `SC-012`가 *"주차를 되돌리는 경로가 화면·주소·API를 통틀어 0개"*라고 재는데, **화면의 `이전 주` 버튼을 없앤다는 요구(FR-029)밖에 없었습니다.** 주소를 고치거나 요청을 직접 보내는 경로를 막는 요구가 없어서 `SC-012`의 절반을 잴 근거가 없었습니다 | **FR-042를 새로 넣었습니다**: 커서를 서버가 소유하고 뒤로 가는 요청과 건너뛰는 요청을 거부합니다 |
| 6 | 문체가 이웃 스펙과 어긋남 | 초안을 합쇼체로 썼는데 `001`~`010` 스펙은 전부 한다체입니다 | **본문 전체를 한다체로 맞췄습니다.** 다만 **화면에 그대로 나가는 문구와 면책 인용은 원문 그대로 두었습니다**: `이 시기는 아직 준비되지 않았습니다`·`품질이 낮을 수 있습니다`와 `§13` 면책 문구입니다. 인용에는 문체 지침을 적용하지 않습니다 |
| 7 | FR 번호가 문서 순서와 어긋남 | 체결 다이얼로그 조항이 `FR-033` 바로 뒤에 있으면서 번호는 `FR-042`였고, `FR-041` 자리가 비어 있었습니다 | 그 조항을 `FR-034`로 내리고 as-of 블록을 한 칸씩 올려 **`FR-001`부터 `FR-050`까지 문서 순서대로** 맞췄습니다. 참조도 함께 옮겼습니다 |

**남겨 둔 판단 두 가지**

1. **데이터·파이프라인 요구에는 저장 구조를 일부 남겼습니다.** FR-001·FR-004·FR-038이 "과거
   방향이 없다", "변수 제약에 지수를 넣을 자리가 없다", "스냅샷이 종목당 한 행이다"라고 적고
   있습니다. 이것을 빼면 **왜 신규 작업인지가 사라져서 FR이 판정 불가능해집니다.** 헌법 I이
   `FR`을 예/아니오로 판정하라고 요구하므로 이쪽을 택했습니다. 001~010 스펙도 같은 밀도입니다.

2. **SC-011은 "빌드가 막는다"를 포함합니다.** 기술 중립 기준으로는 걸리지만, 원본 `§4-2`가
   *"화면마다 필터를 거는 방식은 반드시 한 곳을 빠뜨린다"*라고 판단한 근거가 **자동 차단**이고,
   005 `SC-005`(언어 모델 호출 0건)가 같은 형태로 이미 있습니다. 이 저장소의 관례로 봅니다.

**계획 단계로 넘어가기 전에 확인할 것**

- ~~**FR-027(진행 중 세션은 사용자당 하나)은 기획서에 없는 값입니다.** 오너 확인이 필요합니다.~~
  → 2026-09-15 오너 확인으로 확정했습니다(Clarifications).
- **FR-041은 008 T031이 닫혀야 실효를 갖습니다.** 지금은 빨간 파이프라인이 머지를 막지 못합니다.
- **FR-035의 재무 조건은 007 T081이 닫혀야 걸 대상이 생깁니다.** 공시 팩트가 아직 채워지지 않습니다.
- **FR-021의 창 길이는 토픽당 실사용 크레딧 측정 뒤에 확정합니다.** 13주 × 창 셋은 저추정(토픽당
  1크레딧)에서만 예산 6만 안에 들어오고, 고추정(3.9)에서는 2.7배 초과입니다(FR-006).

**2026-09-15 범위 변경으로 다시 본 것**

백필을 연속 구간 하나에서 **사건 창 셋**으로 바꾸고, 뉴스 원천의 하한(2019년 10월)과 본문
부재를 FR-009-A로 명시하고, 문제집 해설(FR-049-A)을 더했습니다. 열여섯 항목을 다시 확인했고
상태가 바뀐 항목은 없습니다. 특히 **"Scope is clearly bounded"는 오히려 좋아졌습니다** — 이전
판은 "확정 구간"이 정해지기를 기다리고 있었는데, 지금은 창 셋이 이름과 함께 박혀 있습니다.
