<!--
Sync Impact Report
- Version change: 1.0.2 → 1.0.3 (PATCH, 문구) — 2026-09-17
  - 머리말: "원본은 Cushion constitution.md, 이 파일은 사본이다. 개정 MR은 둘을 함께 바꾼다"를
    삭제하고 이 파일이 원본임을 명시. 개발 워크플로의 "Cushion 원본을 함께 갱신한다"도 삭제.
    Cushion 라이브러리를 더 두지 않기로 해서 동기화할 대상이 없어졌다
  - Follow-up TODO(runbook/sdd-guide.md §6 브랜치 명명 충돌)를 닫음 — 같은 이유
  - ⚠️ 남은 것: 원칙 V 첫 항목이 spec/plan.md §15 목록에 통째로 기댄다. 목록을 볼 수 없게
    됐으나 조항 재정의는 PATCH 범위 밖이라 팀 판단으로 넘긴다
  - 원칙 I~IX 변경 없음 → 스펙 Constitution Check 재실행 불필요
- Version change: 1.0.1 → 1.0.2 (PATCH, 문구) — 2026-08-28
  - II 첫 항: "하단 참고 지표 스트립 한 줄" → "참고 지표 스트립 하나(단일 컨테이너, 폭이 모자라면 줄바꿈)".
    와이어프레임 v1에서 S5 참고 지표를 관련 뉴스와 같은 행(380px, flex-wrap 3열)에 두기로 결정해
    자구를 명확화. 카드형 금지 · 업종 평균 필수 · 위계 의도 변경 없음 (spec/screens.md §5 S5 · §10)
  - 원칙 I·III~IX 변경 없음 → 스펙 Constitution Check 재실행 불필요
- Version change: 1.0.0 → 1.0.1 (PATCH, 문구) — 2026-08-27
  - 개발 워크플로: "이슈"가 GitLab 이슈로 읽히던 것을 Jira 이슈(프로젝트 키 S15P21E103)로 명시.
    MR 본문 예시를 `#23` → `S15P21E103-23`으로, 브랜치 `<jira>` 자리가 Jira 키임을 명시.
    spec.md 변경 MR은 docs 이슈 하나로 묶는다는 문장 추가
  - 원칙 I~IX 변경 없음 → 스펙 Constitution Check 재실행 불필요
- Version change: (template) → 1.0.0 — 최초 비준
- Source: runbook/sdd-guide.md 부록 A 초안을 축약. 스펙·아키텍처 문서에 이미 있는 수치·상수는
  포인터로 바꾸고, Constitution Check에서 예/아니오로 판정 가능한 게이트만 남겼다
- Principles: I~IX 9개 (초안과 동일 번호). II·III·V·VIII 축약, VI에 채점 엔진 분리 추가,
  VII에 인증 라이브러리 위임 추가
- Added sections: 추가 제약, 개발 워크플로
- Removed vs 초안: 정보 위계 수치(70%·글자 크기 1/4), 환율 캐시 상수(TTL·원천), 금지어 목록 복사,
  확정 상수 복사, 15분 지연 배지(FR), main 머지 일정(D1·D5·D7), 18:00/18:30 일일 루틴,
  스펙 생성 1인 규칙 → 전부 spec/plan.md·glossary.md·runbook/sdd-guide.md 가 관리
- Reference fixes: arch/ai-pipeline.md §1 → §0·§4·§5
- Follow-up TODOs:
  - (닫힘 2026-09-17) runbook/sdd-guide.md §6 브랜치 명명(issue/…, spec/…, "PR")이
    gitlab-convention(<type>-<jira>-<desc>, MR, Squash)과 충돌했으나, 기획 문서를 더 두지
    않기로 해서 런북을 갱신하지 않는다. 브랜치 명명의 진실은 아래 개발 워크플로다
-->

# 펭귄밀크 Constitution

이 파일이 헌법 원본이고 spec-kit도 이 파일을 읽는다. 본문에 나오는 `spec/`·`arch/`·`runbook/` 경로는 기획 문서 기준이다.
모든 항목은 plan 단계 Constitution Check에서 예/아니오로 판정한다. 하나라도 "아니오"면 통과하지 않는다.

## Core Principles

### I. 스펙이 진실이다

- 모든 코드는 `specs/###-*/spec.md`의 `FR-###`를 구현한다. 스펙에 없는 기능은 만들지 않는다.
- FR에는 `spec/features.md`의 ID를 괄호로 병기한다 — `FR-014 (ST-14)`.
- 스펙과 코드가 어긋나면 스펙을 먼저 고친다. 코드 MR에 `spec.md` 변경을 섞지 않는다.

### II. 정보 위계 (spec/plan.md §2)

- 3급 지표(PER·PBR·매출 YoY·영업이익 YoY·영업이익률·부채비율·영업현금흐름)는 참고 지표 스트립
  하나에만 둔다 — 1급(차트·관련 뉴스) 아래 또는 관련 뉴스 옆의 단일 컨테이너이며, 폭이 모자라면
  그 안에서 줄바꿈한다. 지표를 개별 카드·개별 배경·테두리로 나누는 카드형 레이아웃 금지.
- 3급 숫자는 업종 평균 없이 표시하지 않는다.
- 3급 항목마다 ⓘ 툴팁이 있고, 툴팁은 "이게 뭔가 / 뭘 보면 되나 / 다만" 3줄이다. "다만" 생략 금지.
- 스크리너 카드에 재무 지표를 넣지 않는다. 예외는 사용자가 그 지표로 정렬했을 때 그 값 하나의 뱃지.

크기·비율(1급 영역, 3급 글자 크기)은 `spec/plan.md §2`·`spec/screens.md`가 정한다. 여기서 반복하지 않는다.

### III. 환율 단일 통과 (spec/plan.md §3-2, arch/architecture.md §1-1)

- USD→KRW 환산은 `getUsdKrwRate() → { rate, asOf, stale }` 하나만 통과한다. 다른 곳에서 환율을
  조회·계산·캐시하는 코드 금지.
- API 실패 시 마지막 성공값 + `stale=true`. stale이 매매를 막지 않는다.
- 미국 종목 주문은 체결 환율을 `Order.fx_rate`에 저장한다. 매입원가는 체결 환율, 평가액은 현재 환율.
- 랭킹 총 평가자산과 지갑 총 평가자산은 같은 환율이다. NF-01 테스트가 이를 증명한다.

### IV. LLM 격리 (arch/ai-pipeline.md §0·§4·§5, arch/infra.md §7)

- 키워드 추출·군집화·업종 매핑은 Python 규칙 기반. LLM 금지.
- LLM은 `report-generate` 컨테이너에서 토픽 제목·요약 생성에만 쓴다. Message Batches API + 구조화 출력.
- `ANTHROPIC_API_KEY`는 `report-generate`에만 있다. Backend·ai-batch·Frontend 금지.
- 서빙 요청 경로에 LLM 호출 없음. 온디맨드 생성 금지.
- 업종 간접 매핑의 방향은 텍스트가 아니라 그날 실제 매크로 변동률에서 나온다. 확신이 낮으면 표시하지 않는다.

### V. 단순성 — 하지 않는 것

- `spec/plan.md §15`의 NON-GOAL·2차 항목을 1차 스펙에 넣지 않는다.
  ⚠️ 2026-09-17 — 그 목록을 더 볼 수 없다(기획 문서 중단). **조항을 그대로 두되 판정할 근거가
  없으므로, 이 항목을 어떻게 다시 세울지는 팀이 정한다.** 조항을 고치는 것은 원칙 재정의라
  이 MR에서 손대지 않았다.
- Elasticsearch 금지. 키워드 검색은 PostgreSQL 조인 + `pg_trgm` (arch/architecture.md §1-3).
- MSA 분리 금지. 이벤트 기반 모듈러 모놀리스 (arch/architecture.md §5).
- 컷인 조건은 상수 맵, 확인율은 `Order.saw*` 4컬럼 집계. 이 둘을 위한 새 테이블·Kafka 토픽·이벤트 금지.
  컷인 이미지가 없어도 서비스는 동작한다.

### VI. 2차 확장 대비 (arch/architecture.md §7)

- DB 조회는 리포지토리 계층에만. 컨트롤러·서비스에 쿼리 직접 작성 금지.
- `getUsdKrwRate(at?)` 시그니처를 열어 둔다 (1차는 `at` 미사용).
- `Wallet`에 `kind('live'|'replay')`·`run_id` 컬럼을 처음부터 둔다.
- 채점 엔진은 트리거와 분리한다.

### VII. 인증·개인정보 (spec/features.md AU-02·AU-05·RK-09)

- 인증은 구글 OAuth 단일 수단, 라이브러리(Spring Security OAuth2 / NextAuth 등)에 위임. 직접 구현 금지.
- 저장은 `google_sub`만. 실명·이메일·구글 프로필 이미지를 저장·표시하지 않는다.
- 포트폴리오 열람에서 주문 시각·개별 체결 이력을 노출하지 않는다 (RK-09).
- 회원 탈퇴 시 랭킹 ZSET 엔트리와 남이 나를 등록한 라이벌 관계를 함께 지운다.

### VIII. 용어 (glossary.md)

- 도메인 `토픽`과 `Kafka 토픽`을 구분한다. Kafka 쪽은 항상 풀어쓴다 — `kafkaTopic`, `KAFKA_TOPIC_*`.
- `glossary.md §8`의 금지어를 코드·문서·UI에 쓰지 않는다.

### IX. 테스트

- 돈 경로(주문 체결·지갑 잔고·환율 환산·랭킹 점수·손익 분해)를 바꾸는 MR은 그 경로의 테스트를
  포함한다. 없으면 머지 금지. 테스트는 구현보다 먼저 쓴다.
- NF-01 환율 일관성 테스트 실패는 머지 차단.
- UI는 스토리별 `quickstart.md` 수동 시나리오로 대체할 수 있다.

## 추가 제약

- 확정 상수(기준 통화·시드·거래 시장·열람 국가·환율 TTL 등)는 `spec/plan.md §14`가 정한다.
  코드에 §14와 다른 값을 두지 않는다.
- Docker Compose `core` 프로파일만으로 프론트/백엔드가 기동·개발된다. `core` 밖 서비스에
  기동 의존 금지 (arch/infra.md §1).

## 개발 워크플로

브랜치·커밋·MR 형식은 `gitlab-convention` 스킬을 따른다 (`<type>-<jira>-<desc>`, Conventional
Commits, Squash and merge). 헌법은 그 위에 다음만 더한다.

- MR은 `dev`로만. `main`은 `dev`에서 MR로만 받는다.
- `spec.md` 변경은 `docs` 타입 브랜치의 별도 MR로, 스펙 오너가 승인한다. 코드 MR에 섞이면 거절.
- 이슈 추적은 Jira 단일(프로젝트 키 `S15P21E103`). GitLab 이슈는 쓰지 않는다. 브랜치 이름의
  `<jira>`는 이 Jira 이슈 키다 — `docs-S15P21E103-95-spec-006-001`.
- MR 본문에 Jira 이슈 키와 구현한 FR을 적는다 — `S15P21E103-23 · FR-012, FR-013 (OR-06, OR-07)`.
- Jira 이슈는 유저 스토리 단위. 제목은 `[기능명세 ID]`로 시작한다. `spec.md` 변경 MR은 여러 FR에
  걸치므로 `docs` 이슈 하나로 묶는다.
- 돈 경로(III·IX) MR은 리뷰어 2명.

## Governance

- 이 헌법은 스펙·플랜·코드보다 우선한다. 위반 MR은 머지하지 않는다. "임시" 우회 금지 —
  필요하면 개정 MR.
- 개정은 MR로, 팀원 2/3 이상 승인 (현재 6명 중 4명). 개정 시 버전을 올린다 — MAJOR: 원칙
  제거·재정의, MINOR: 원칙·절 추가, PATCH: 문구. 영향받는 스펙의 Constitution Check를 다시 돈다.
- 개정 시 버전·날짜를 갱신한다.
- `plan.md`의 Complexity Tracking 표는 헌법 위반 정당화에 쓰지 않는다. 비어 있어야 한다.

**Version**: 1.0.3 | **Ratified**: 2026-08-26 | **Last Amended**: 2026-09-17
