# Implementation Plan: 펭귄밀크 실행 플랫폼과 운영 (008-platform)

**Branch**: `docs-S15P21E103-8-008-platform-clarify` → `docs-S15P21E103-8-008-server-topology` | **Date**: 2026-08-28, 개정 2026-09-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/008-platform/spec.md`

## Summary

1차 MVP가 돌아가는 실행 자원 전체를 정의한다. Docker Compose 3-프로파일(`core`/`data`/`full`)로 인프라를 계층화해 프론트/백엔드 개발자는 `core`만으로 5분·3GB 안에 개발을 시작하고, 데이터 개발자는 `data`로 파이프라인을 돌린다. Nginx Blue-Green으로 무중단 배포하고, Jenkins CI/CD(2026-08-28 GitLab CI 폐기·전환 결정)가 빌드·테스트·NF-01 환율 일관성 게이트·`core` 기동검사를 매 `dev` 머지마다 자동 실행한다. 랭킹 ZSET은 Spark Structured Streaming 5초 마이크로배치로 재계산하고(Clarifications 2026-08-28), LLM 키는 `report-generate` 컨테이너에만 격리한다(헌법 IV). 서버는 환경 쌍이다 — `pm`(스테이징·Jenkins·데이터·관측)은 `dev` 머지마다 Jenkins가 자기 자신에게 자동 배포하고, `pma`(발표)는 `main` 머지 후 수동 승인을 거쳐 `git archive | ssh`로 배포한다. `pma`는 1단계 `core`, 최종 `core` + Kafka + collector 경량 + `local[*]` 스트림이다(Clarifications 2026-09-02, FR-024·FR-025).

## Technical Context

**Language/Version**: Backend = Java 21 (Spring Boot 3.3.4, Gradle Kotlin DSL — `backend/build.gradle.kts`에 이미 구현), Frontend = TypeScript 5 / Next.js + React 18 + Tailwind CSS(Clarifications 2026-08-28 — `runbook/sdd-guide.md` 부록 E의 `React 18 / Vite`를 대체, 현재 `frontend/`는 아직 마이그레이션 전), Pipeline = Python 3.12

**Primary Dependencies**: `spring-boot-starter-web`·`spring-boot-starter-actuator`, **Flyway**(`flyway-core`·`flyway-database-postgresql` — `research.md` R6, PostgreSQL 스키마 적용 메커니즘), Next.js·React·Tailwind CSS, `lightweight-charts`(주가 차트), `d3-geo`(뉴스 지구본), `sentence-transformers`·`hdbscan`(ai-batch 임베딩·군집), Anthropic SDK(**`report-generate` 전용**, 헌법 IV), Apache Spark 3.5.7, Kafka 3.9.2(KRaft)

> Spring Security OAuth2(구글 로그인)는 001-foundation이 실제로 의존성에 추가하고 구현한다 — 008은 인증 구현을 만들지 않으므로(Constitution Check VII 참고) 여기서는 나열하지 않는다(analyze finding C9, 2026-08-28 정정).

**Storage**: PostgreSQL 16(`pg_trgm` 확장), Redis 7(AOF 활성·`noeviction`), HDFS(raw 적재·Parquet — `pm`+`pma` 네이티브 2노드, 컨테이너 아님. `research.md` R3)

**Testing**: Backend 단위+통합 — 실제 PostgreSQL·Redis 컨테이너 대상(Testcontainers, `research.md` R2). Frontend 컴포넌트 테스트는 최소. 돈 경로(주문 체결·지갑·환율 환산·랭킹·손익 분해)를 바꾸는 MR은 그 경로의 테스트를 구현보다 먼저 포함해야 머지 가능(헌법 IX). NF-01 환율 일관성 테스트 실패는 CI가 머지를 막는다.

**Target Platform**: Docker Compose(`core`/`data`/`full` 프로파일 + 서버 오버레이 `deploy/compose.{pm,pma}.yml`), Nginx Blue-Green + Let's Encrypt(webroot, certbot.timer), Jenkins CI/CD(`pm` 컨테이너, GitLab Multibranch — `runbook/ci-cd-status.md`), 개발 16GB 노트북 / `pm`(스테이징·CI·데이터·관측, `dev`)·`pma`(발표, `main`) — 각 4 vCPU·15GB Ubuntu 24.04. HDFS+YARN은 `pm`+`pma` 네이티브 2노드(`adr/0001-server-topology.md`). 서버 배치·배포 경로는 FR-024·FR-025

**Project Type**: web application — `backend/`·`frontend/`·인프라 실행 자원(`infra/`·`deploy/`·`nginx/`). 이 스펙 자체가 그 실행 플랫폼이라 "애플리케이션 로직"은 없다(Out of Scope).

**Performance Goals**: 조회 p95 200ms · 검색 p95 300ms · 랭킹 조회 p95 100ms · 환율 캐시 히트 1ms 미만 · 일일 배치 1시간 이내 · 스트림 지연 30초 이내(ZSET 5초 마이크로배치로 여유 확보) · 미니 백필 1시간 이내 (FR-021)

**Constraints**: 기준 통화 KRW · 환율 환산은 `getUsdKrwRate()` 단일 게이트만 통과(헌법 III) · LLM은 `report-generate`에만, 서빙 경로 호출 금지(헌법 IV) · Elasticsearch·MSA 금지(헌법 V) · `core` 프로파일만으로 프론트/백엔드 기동·개발, core 밖 서비스 기동 의존 금지 · 이미지 패치 버전 고정, `latest` 금지(FR-003) · CI/CD 도구 = Jenkins(Clarifications 2026-08-28)

**Scale/Scope**: 유저 수백 명 · 종목 48개 · 토픽 일 30건 + 백필 2,700건 · 시세 약 2만 행 · 서비스(컨테이너) 26종(`core` 7 + `data` 12 + `full` 관측 7. `consumer`·`collector-stream` 폐기 후 상시 수집기 4종·`stream-realtime` 신설로 22종 → 26종, 2026-09-04 T054. `nginx-config-init`·`kafka-init` 포함. Spark는 `spark-client` 단일 컨테이너로 YARN 제출, research.md R7) + pma 최종 프로파일 `"pma"`(core + kafka + `collector-price`·`collector-fx` + `stream-realtime` `local[*]` + `node-exporter`, T048) + 네이티브 HDFS+YARN 2노드(`pm`+`pma`) + 프로파일 4종(core·data·full·pma) · Kafka 채널 5개 · Redis 키 10종 · PostgreSQL 핵심 인덱스 12개

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 원칙 | 판정 | 근거 |
|---|---|---|
| I. 스펙이 진실이다 | PASS | `/speckit-clarify`로 HDFS+YARN·CI·ZSET 주기 확정, 스펙과 오늘 결정(Jenkins 전환)을 일치시켰다. 이 plan은 spec.md의 FR을 그대로 따른다. |
| II. 정보 위계 | N/A | 이 스펙은 UI 화면을 만들지 않는다(실행 자원 스펙). |
| III. 환율 단일 통과 | PASS | 이 스펙은 환율 게이트 자체를 구현하지 않지만, Redis 키 설계(`fx:usdkrw`·`fx:usdkrw:last`, TTL 없음)와 FR-023(`getUsdKrwRate(at?)` 시그니처 대비)이 단일 게이트를 인프라 레벨에서 지지한다. |
| IV. LLM 격리 | PASS | FR-011 — `ANTHROPIC_API_KEY`는 `report-generate` 컨테이너에만 주입, 기동검사가 다른 컨테이너의 키 존재를 실패로 처리(FR-002 계열 검사). |
| V. 단순성 | PASS | Elasticsearch 미사용(PostgreSQL `pg_trgm`으로 대체, FR-009), MSA 미사용(모듈러 모놀리스, `arch/architecture.md §5`). Out of Scope에 Kubernetes·ES 명시. |
| VI. 2차 확장 대비 | PASS | FR-023 — 리포지토리 계층, `getUsdKrwRate(at?)`, `wallet.kind`/`run_id`, `idx_fact_disclosed`, 재개 가능 백필 다섯 항목을 1차에 반영. |
| VII. 인증·개인정보 | N/A (이 스펙 범위 밖) | 인증 자체는 001-foundation이 구현. 이 스펙은 Spring Security OAuth2 의존성 존재만 명시(Technical Context). |
| VIII. 용어 | PASS | 도메인 `토픽`과 Kafka 토픽을 구분해 서술(`ingest.*`, `order.placed`로 항상 풀어쓴다). |
| IX. 테스트 | PASS | FR-016 — dev MR마다 빌드+테스트, NF-01 실패 시 머지 차단(Jenkins 게이트로 구현). |
| 추가 제약 — core 프로파일 3GB | PASS | FR-001·FR-002·FR-004, SC-001(5분·3GB 이내). |

위반 없음 — Complexity Tracking 표는 비워 둔다(Governance).

**Post-Design 재검토** (Phase 1 완료 후): `data-model.md`·`contracts/`·`quickstart.md`이 추가한 것은 기존 FR을 구체화한 참조 문서뿐이라 새 위반 없음. 특히 IV(LLM 격리)는 `contracts/compose-profiles.md`의 `data` 프로파일 계약으로, III(환율 단일 통과)는 `data-model.md §3`의 `fx:*` Redis 키 설계로 각각 다시 확인됨.

## Project Structure

### Documentation (this feature)

```text
specs/008-platform/
├── plan.md              # 이 문서
├── research.md          # Phase 0 산출물
├── data-model.md         # Phase 1 산출물 — 실행 자원(서비스·Kafka·Redis·Postgres·볼륨·환경변수)
├── quickstart.md        # Phase 1 산출물 — 검증 시나리오
├── contracts/           # Phase 1 산출물 — /health, compose 프로파일, Jenkins 파이프라인 스테이지 계약
└── tasks.md             # Phase 2 산출물 (/speckit-tasks, 이 문서에서 만들지 않음)
```

### Source Code (repository root)

이미 골격이 존재하는 실제 구조(Web application 형태를 이 프로젝트에 맞게 조정):

```text
backend/                 # Spring Boot 3, Java 21, Gradle Kotlin DSL
├── build.gradle.kts
├── src/main/java/com/penguinmilk/backend/
└── Dockerfile

frontend/                 # Next.js 15 + React 19 + Tailwind CSS 4 (standalone, 컨테이너 3000)
├── package.json
├── src/
└── Dockerfile

infra/
├── jenkins/              # pm의 Jenkins 컨트롤러 — compose.yml · Dockerfile(docker CLI·Node·pnpm 고정) · plugins.txt · init.groovy.d(1 executor)
├── prometheus/           # prometheus.yml — scrape 8종(pm backend blue/green · pma backend · pushgateway · postgres · redis · kafka · node · self)
├── scheduler/            # 새벽 배치 스케줄러 — Dockerfile(docker CLI + crond) · crontab(05:30 KST) · pipeline-daily.sh(체인 5단계)
└── grafana/              # provisioning/{datasources,dashboards} + dashboards/*.json 4장
                          # backup/ · nf-tests/ 는 T035·T037~T040에서 추가. HDFS+YARN은 여기 없음 — pm·pma 네이티브(2026-08-31)
ai/                       # ai-batch·report-generate·collector-* Python 소스 — 단일 Dockerfile(007이 구현)
jobs/                     # spark-client가 제출하는 Spark 잡(etl_news · financial_normalize · stream_realtime — 007)
deploy/
├── compose.pm.yml        # pm 오버레이 — TLS 볼륨 + Jenkins 네트워크
├── compose.pma.yml       # pma 오버레이 — TLS 볼륨 (Jenkins 없음, 1단계 core)
├── deploy-pm.sh          # dev→pm: 릴리스 디렉터리 · 변경 서비스만 갱신 (Jenkinsfile.deploy가 부른다)
├── deploy-pma.sh         # main→pma: Jenkins가 git archive로 넣은 릴리스를 기동 (레포 없음)
├── switch-blue-green.sh  # pm/pma 공용 Blue-Green 전환·롤백
├── enable-pm-https.sh    # 최초 TLS 발급 → https.conf 전환 (pma 지원 일반화 예정)
└── reload-nginx-after-cert-renewal.sh  # certbot deploy hook
nginx/
├── conf.d/default.conf   # 로컬 개발용 진입점
├── pm/{http,https}.conf  # pm — ACME · /jenkins/ 프록시 · TLS
└── pma/{http,https}.conf # pma — ACME · TLS (Jenkins 없음)
scripts/
├── ci/detect-changes.sh  # 변경 영역 플래그(BACKEND/FRONTEND/AI/DATA/PLATFORM/OBSERVABILITY/APP/CORE)
├── ci/cd-state.sh        # pm 배포 배칭 상태 — 최신 CI 성공 SHA · 처리 SHA · 배칭 창
└── check-image-tags.sh   # FR-003 lint
docker-compose.yml        # core/data/full 프로파일 정의 (서버 공용 본체)
.env.example              # 커밋되는 환경 변수 예시 (실제 값은 .env / 서버 shared/.env)
Jenkinsfile               # CI — detect changes · build · test · lint · verify(dev·core 변경 시) · deploy(main, 승인)
Jenkinsfile.deploy        # CD — dev→pm 배포 전용 잡. 5분 고정 배칭 · 동시 1개 · 진행 중 배포를 중단하지 않는다
```

**Structure Decision**: Web application 구조를 그대로 쓴다(`backend/` + `frontend/`). 이 스펙 고유의 실행 자원은 애플리케이션 코드 트리 밖의 `infra/`·`ai/`·`deploy/`·`nginx/`·루트 `docker-compose.yml`/`Jenkinsfile`에 둔다 — 헌법 추가 제약(`core` 밖 서비스 기동 의존 금지)을 지키려면 이 자원들이 코드가 아니라 컴포즈 프로파일·CI 스테이지로만 조건부 활성화돼야 한다.

## Complexity Tracking

> Constitution Check 위반 없음 — 표를 채우지 않는다.
