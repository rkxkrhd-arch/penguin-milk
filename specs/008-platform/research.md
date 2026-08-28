# Research: 008-platform

Phase 0. Technical Context의 항목 대부분은 헌법·`arch/infra.md`·`runbook/sdd-guide.md` 부록 E·오늘 Clarifications로 이미 확정되어 NEEDS CLARIFICATION이 남지 않는다. 아래는 plan 단계에서 실제로 "어떻게 구현할지"를 결정해야 하는 항목만 다룬다.

## R1. Jenkins 파이프라인 구조

- **Decision**: Declarative Pipeline(`Jenkinsfile`, 레포 루트). 스테이지는 폐기된 `.gitlab-ci.yml`과 동일하게 `build → test → lint → verify(core:boot-check) → deploy`. `verify` 스테이지는 `dev` 브랜치에서만 실행(`when { branch 'dev' }`), `deploy`는 `main`에서만 수동 승인(`input` 스텝).
- **Rationale**: 팀이 이미 GitLab CI에서 이 5단계 구조를 검증했다(`runbook/ci-cd-status.md`) — 도구만 바뀌었지 워크플로 자체를 다시 설계할 이유가 없다. Declarative Pipeline은 Scripted보다 Jenkinsfile이 짧고 팀 전원이 읽기 쉽다.
- **Alternatives considered**: Scripted Pipeline — 유연하지만 이 정도 규모(5 스테이지, 조건 분기 2개)에는 과하다. Multibranch Pipeline 자동 감지 — 브랜치별 Jenkinsfile 트리거는 유용하지만 지금은 `dev`/`main` 두 갈래만 다르게 동작하면 되므로 단일 Jenkinsfile의 `when` 조건으로 충분.

## R2. Backend 통합 테스트 전략

- **Decision**: Testcontainers(PostgreSQL 16, Redis 7 공식 이미지)로 Jenkins 에이전트 안에서 실제 컨테이너를 띄워 통합 테스트를 돈다. Docker-in-Docker(에이전트에 Docker 소켓 마운트) 필요.
- **Rationale**: 헌법 IX가 "돈 경로 테스트는 구현보다 먼저" + `research.md` 아닌 실제 목표는 "실제 PostgreSQL·Redis 컨테이너" — Testcontainers는 JVM 테스트 안에서 컨테이너 생명주기를 관리해 Jenkins 파이프라인에 별도 compose 기동 스텝을 추가하지 않아도 된다.
- **Alternatives considered**: `docker compose --profile core up`을 테스트 전 별도 스텝으로 띄우고 고정 포트로 접속 — 파이프라인 스텝이 늘고 포트 충돌·정리(teardown) 책임이 CI 스크립트로 넘어간다. Testcontainers는 JUnit 생명주기에 정리를 맡길 수 있어 더 단순하다(헌법 V — 단순성).

## R3. HDFS + YARN Docker 이미지

- **Decision**: `apache/hadoop:3.4.x` 계열(단일 배포 이미지에서 namenode/datanode/resourcemanager/nodemanager 역할을 커맨드로 분기). 정확한 패치 버전은 FR-003(패치 고정) 적용 시점에 확정.
- **Rationale**: `arch/infra.md §1`이 "Hadoop 3.x"까지만 지정하고 배포사는 남겨뒀다. Apache 공식 이미지가 유지보수·CVE 대응 측면에서 서드파티 배포판보다 안전하고, 이미 같은 방식으로 고정한 `postgres`·`redis`·`nginx`(공식 이미지 + 패치 버전 고정)와 정책이 일관된다.
- **Alternatives considered**: `bde2020/hadoop` 시리즈 — 커뮤니티에서 널리 쓰이고 문서가 많지만 유지보수 주기가 불규칙하다. Bitnami Hadoop — 라이선스·이미지 크기가 이 프로젝트 규모에 과하다.

## R4. Jenkins 에이전트 실행 위치 (임시)

- **Decision**: 서버 A/B 도착(EC2, ~08-31) 전까지는 인프라 담당 PC를 Jenkins 에이전트(Docker executor)로 임시 등록한다. 기존 GitLab Runner를 그 자리에서 대체.
- **Rationale**: GitLab CI 때도 동일한 임시 구성으로 `core:boot-check`까지 검증을 마쳤다(`runbook/ci-cd-status.md`). 서버가 아직 없으니 선택지가 없다 — EC2 도착 후 에이전트를 서버 A로 이전하는 것으로 후속 처리.
- **Alternatives considered**: 없음 — 서버 미도착 상태에서의 유일한 실행 가능 옵션.

## 해결됨 (Clarifications 2026-08-28, 참고용 — 상세는 spec.md)

- HDFS+YARN 포함 확정
- CI 실행 환경 GitLab CI → Jenkins
- 랭킹 ZSET 갱신 주기 5초 마이크로배치
