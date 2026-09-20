# Specification Quality Checklist: 펭귄밀크 주식 페이지 (002-stock-page)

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

- Validation 1회차(2026-08-26) 전 항목 통과. [NEEDS CLARIFICATION] 0건 — 미정 사항은 `spec/plan.md §6·§14`·`spec/screens.md S5·S6`·헌법 II 근거로 기본값을 정해 Assumptions에 기록했다.
- ~~오너가 `/speckit-clarify`에서 뒤집을 만한 기본값 5개~~ → **2026-08-31 오너가 6개 전부 확정.** 시장 탭 기본 `국내` · 차트 기간 기본 `3M` · 카드 뉴스 건수 창 30일 · 겹침 캡션 1건 규칙 · 영업현금흐름 업종 평균 대체 · FR-005 뱃지 업종 평균 병기. **`/speckit-clarify`는 돌리지 않는다** — 채울 빈칸이 없고 기본값이 확정됐다.
- ~~부록 B 002 프롬프트의 "정렬 뱃지는 그 값 하나만"과 다르니 오너 확인~~ → **확정.** 헌법 II(절대값 단독 표시 금지)가 우선하므로 뱃지에도 업종 평균을 병기한다(FR-005).

### Validation 2회차 — 2026-08-31 `spec/screens.md` 동기화

스펙 작성(8/26) 이후 `screens.md` S5가 **8/27 배치 결정**·**8/28 라이트 테마 전환과 와이어프레임 v1 실측**으로 바뀌어, 파생 문서인 이 spec.md가 원본과 어긋나 있었다. 정정 8건:

| # | 어긋난 곳 | 8/26 spec | 현행 screens.md |
| --- | --- | --- | --- |
| 1 | FR-018 · US4 | 하단에 **한 줄 가로 나열** | 관련 뉴스 **우측 380px 고정, 3열 줄바꿈** |
| 2 | FR-018 · US4 | 기본 **펼침** | **데스크톱 펼침 · 모바일 접힘** |
| 3 | FR-015 | 뉴스 영역 세로 **30%** | 지표와 **같은 행**, 폭 FILL |
| 4 | SC-001 | **세로 비중** 70% / 10% | **면적 기준** 1급 85% · 3급 8% |
| 5 | FR-020 · Edge | `업종 N% 양수` | `업종 4/5 +` |
| 6 | FR-022·023 · Edge | 업종 평균 없으면 **판단 불가로 표시** | 업종 평균 없으면 **그 지표를 표시하지 않음**(헌법 II) → FR-023a 신설 |
| 7 | FR-025 | 위치 미지정 | 차트 **우측 320px** / 좁은 화면 **하단 CTA 바 → 바텀시트** |
| 8 | FR-008 | 등락률 형식 미지정 | **`%`만** — 절대 등락액 금지 |

FR 번호·스토리 구성·Key Entities·Out of Scope는 바뀌지 않았다. **#6이 유일한 동작 변경**(표시 개수가 달라진다) — 나머지는 배치·표기.

### 오너 확정 — 3급 툴팁 7개 (2026-08-31)

`spec/screens.md §10`의 대기 항목 *"3급 툴팁 5개 문구 검수 (S5) — 002 오너 승인 후 `metric_help` 시드로"*를 **확정 처리**한다.

**`spec/screens.md §5`의 7개 문구를 그대로 쓴다.** 초안이던 5개(PBR · 매출 YoY · 영업이익 YoY · 영업이익률 · 영업현금흐름)를 수정 없이 승인했다. 기존 확정 2개(PER · 부채비율)는 불변. 7개 전부 `이게 뭔가 / 뭘 보면 되나 / 다만` 3줄이고 **`다만` 줄이 모두 있다**(헌법 II, 계약 `help.caveat` `minLength: 1`).

**후속**: `S15P21E103-9` `T027`(`seed 재무 · metric_help 7`)이 이 문구로 시드를 만든다. 001 오너에게 전달됨. FR-021·SC-002가 이 시드에 의존한다.

---

**#1의 헌법 근거는 확보돼 있다.** 헌법 II PATCH 1.0.2(`S15P21E103-103`)가 `dev`에 머지됐고(`b3ffb2c`), 현행 본문이 이 배치를 명시적으로 허용한다:

> 3급 지표는 참고 지표 스트립 **하나**에만 둔다 — 1급(차트·관련 뉴스) 아래 **또는 관련 뉴스 옆의 단일 컨테이너**이며, 폭이 모자라면 그 안에서 **줄바꿈**한다. 지표를 개별 카드·개별 배경·테두리로 나누는 카드형 레이아웃 금지.

⚠️ **기획 문서가 레포보다 낡은 채로 끝났다** — `constitution.md` 본문과 `spec/screens.md §10`은 이 PATCH를 *"MR `!13` · 팀원 4/6 승인 대기"*로 적은 채였고, 레포 커밋 `9cd2751`의 *"원본은 승인 후 동기화"*는 실행되지 않았다. **2026-09-17에 기획 문서를 더 두지 않기로 해서 동기화하지 않는다** — 헌법의 진실은 `.specify/memory/constitution.md`다.
- 001 Key Entities에 **시세 일봉(PriceBar)** 을 추가했다 — 차트·이동평균·거래량 배수의 원천인데 001에 빠져 있었다. 002는 새 엔티티를 정의하지 않는다(헌법 I, 001 FR-027).
- Items marked incomplete require spec updates before `/speckit-clarify` or `/speckit-plan`
