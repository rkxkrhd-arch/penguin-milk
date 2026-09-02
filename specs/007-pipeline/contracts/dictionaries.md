# Contract: 사전 6종 · 재무 태그 · 매체 필터 파일 형식

**근거**: FR-003 · FR-011 · FR-013, research R9. 전부 git 버전 관리(`ai/dictionaries/`·`ai/filters/`), **변경은 다음 배치부터**. 사람이 채우고(스펙 Assumptions — 1~2주차 약 2~2.5일), 검증 배치가 형식·충돌을 거절한다.

## 별칭을 고를 때 — 원문 매칭 규칙 (2026-09-02 추가)

직접 매핑은 기사 원문(제목·요약)에서도 별칭을 찾는다(FR-009). 문자 체계에 따라 판정이 다르다.

| 문자 | 판정 | 이유 |
| --- | --- | --- |
| 라틴 | **단어 경계** (`(?<![0-9a-z])별칭(?![0-9a-z])`) | 부분 문자열로 찾으면 `ford`가 `Stanford`·`Oxford`·`Fordham`에, `intel`이 `intelligence`에 걸린다 — 전부 2026-09-02 GDELT 실데이터에 등장하는 표기다 |
| 한국어·CJK | 부분 문자열 | 조사가 붙어(`엔비디아의`) 경계가 생기지 않고, 공백으로 단어를 나누지도 않는다 |

**그래서 짧은 라틴 별칭도 등록할 수 있다** — 경계가 지켜지므로 `ford`는 안전하다.
다만 **그 자체로 흔한 일반 명사인 별칭은 여전히 피한다**(예: `run`·`gap`·`key`) —
단어 경계를 지켜도 "they run a test"의 `run`에 걸린다.

GDELT는 같은 회사를 `nvidia`와 `nvidia corp` 두 형태로 내보내는데, `normalize_entity()`가
법인격 접미사를 떼므로 **별칭은 접미사 없는 형태 하나만 등록하면 된다**.

## 사전 6종 (`ai/dictionaries/`)

| 파일 | 형식(CSV, UTF-8, 헤더 필수) | 검증 규칙 |
| --- | --- | --- |
| `alias.csv` | `alias,market,code` — 별칭→거래 종목 | ① `alias` 소문자·정규화 후 저장 ② **중복 별칭 거절**(하나의 별칭 → 하나의 대상) ③ **금지 그룹명 거절**: `sk`·`현대`·`삼성`·`gm` 등 다업종 이름(FR-011) ④ `(market,code)`가 `company`에 존재 |
| `foreign_industry.csv` | `name,industry` — 열람 전용국 기업→업종 직행(티커 없음) | 영문 키 필수 + 한글 병기 가능(§4-5 — GDELT 영문 정규화). `alias.csv`와 이름 충돌 거절 |
| `ticker_industry.csv` | `market,code,industry` — 48종목 | `company.industry`와 일치 검사 |
| `macro_keywords.csv` | `variable,term` — 게이트 전용 | `variable ∈ {rate,oil,fx,gold}`. **단어 수는 확신에 영향 없음(FR-010)** — 자유롭게 확장 가능 |
| `sensitivity.csv` | `variable,industry,coef` — 6업종×4변수 ≤24행 | `coef ∈ [-1,1]`, 0 행은 두지 않는다(미기재 = 무관) |
| `keyword_normalize.csv` | `surface,lang,canonical` — 외국어·동의어→한국어 대표 키워드 | `canonical`은 한국어. 순환·이중 매핑 거절. 미등재 = 원문 그대로(누락 허용) |

## 재무 태그 우선순위 (`ai/dictionaries/financial_tags.csv`, R9)

`metric,source,priority,tag` — `metric ∈ 지표 7종 원천 팩트`, `source ∈ {edgar,dart}`. 같은 `(metric,source)` 안에서 `priority` 순서로 첫 매칭 채택, 전부 실패 시 그 지표 NULL(FR-021).

## 매체 필터 (`ai/filters/`)

| 파일 | 형식 | 의미 |
| --- | --- | --- |
| `rss_feeds.csv` | `name,url` — 확정 6피드 | **화이트리스트** — 여기 없으면 수집 안 함 |
| `gdelt_domain_blacklist.txt` | 도메인 한 줄씩 | GDELT 2차 거름(1차는 주제 태그) |

키워드 블랙리스트는 파일이 아니라 **DB `keyword_blacklist`**(사람이 대시보드 검수 후 등록, FR-013) — 매체 단위 오염 제외(자동·매체별·일별)와 별개다.

## 검증 배치

배치 시작 시(사전 로드 시점) 위 규칙을 전부 검사하고, **하나라도 위반이면 그 배치는 사전 변경 전 버전으로 돈다** + QA 위반 메트릭. 형식 오류로 파이프라인이 서지 않게 하되, 잘못된 사전으로 오매핑을 만들지도 않는다(오매핑 0 원칙).
