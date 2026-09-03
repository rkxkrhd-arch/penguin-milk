# Contract: Jenkins 파이프라인 스테이지

`Jenkinsfile`(레포 루트, `pm`의 Jenkins Multibranch Pipeline `penguinmilk`가 실행)이 각 브랜치·MR에 보장하는 것 (FR-016, FR-025, research.md R1·R4·R8). 2026-09-02 현행 7스테이지.

| 스테이지 | 트리거 | 게이트 여부 | 실패 시 |
| --- | --- | --- | --- |
| `detect changes` | 모든 브랜치 | — | 이전 성공 커밋(또는 MR 대상 브랜치)과의 diff로 `BACKEND/FRONTEND/AI/DATA/PLATFORM/APP_CHANGED` 플래그 계산(`scripts/ci/detect-changes.sh`). 기준이 없으면 전체 검사 |
| `build` (backend/frontend/ai) | 변경된 영역만 | 게이트 | 빌드 실패 시 이후 스테이지 중단. backend `bootJar`, frontend `pnpm build`(`.next/`), AI는 컨테이너 이미지 빌드 |
| `test` (backend/frontend) | 변경된 영역만 | **게이트 — NF-01 환율 일관성 테스트 포함 시** | backend `gradlew check`(Testcontainers·verifySchemaSync). NF-01 실패는 `dev` 머지를 차단(헌법 IX). frontend test/lint는 스크립트가 있을 때만 |
| `lint` (image-tag · compose config) | 모든 브랜치 | 게이트 | `latest` 태그·미고정 패치 버전 발견 시 실패(FR-003, `scripts/check-image-tags.sh`). `compose config` core/data 문법 검사 |
| `verify` (`core:boot-check`) | **`dev`만** | 게이트 | 임시 프로젝트(`penguinmilk-ci-<n>`, 서브넷 172.28/16, 포트 2xxxx)로 `core` 기동 → `/health` 90초 폴링. 실패 시 파이프라인 실패 — `contracts/health-check.md` |
| `deploy pm` | **`dev`만**, `APP_CHANGED` | 게이트(배포 실패 = 빌드 실패) | `deploy/deploy-pm.sh` — 같은 호스트 Docker 소켓, SSH 없음. backend 변경은 `switch-blue-green.sh`로 전환, 헬스 실패 시 대기 쪽만 롤백(FR-014) |
| `deploy` (pma Blue-Green) | **`main`만**, `APP_CHANGED`, **수동 승인(`input`)** | 게이트(승인 후) | `git archive <sha> \| ssh pma tar -x` → `deploy/deploy-pma.sh`. SSH 접속/헬스체크 실패 시 대기 쪽만 롤백, 활성은 그대로(FR-014). 승인 전에는 대기 |

## 전제

- Jenkins 컨트롤러는 `pm`의 컨테이너(`infra/jenkins/`), built-in 노드 1 executor. 전 스테이지가 한 워크스페이스에서 순차 실행된다(연속 빌드 시 `@2` 분리 방지).
- Credentials: `gitlab-api-token`(브랜치 탐색·checkout), `server-b-host`·`server-b-ssh-user`·`server-b-ssh-key`(pma SSH). 넷 다 등록 완료(2026-09-02). 셋 중 하나라도 없으면 `deploy`의 `withCredentials`가 실패해 안전하게 막힌다.
- `main`에 Jenkinsfile이 있어야 main 브랜치 잡이 생긴다 — Multibranch는 Jenkinsfile이 없는 브랜치를 무시한다.

## 이 계약이 대체하는 것

폐기된 GitLab CI(2026-08-28, `runbook/ci-cd-status.md` 이력)의 잡 `backend:build`·`frontend:build`·`backend:test`·`frontend:lint`·`image-tag:lint`·`core:boot-check`·`deploy:server-b`와 동등한 보장 — 도구만 Jenkins로 바뀌고 트리거·게이트 조건은 유지. `deploy pm`은 GitLab CI에 없던 추가 경로다(FR-025).

## 보장하지 않는 것

- `dev` MR 파이프라인 10분 이내(SC-002) — 2026-09-02 실측 약 15분(Testcontainers·Next 빌드). 단축은 별도 작업.
- pma TLS 발급·갱신 — 배포 스테이지 밖의 서버 운영 절차(`runbook/ci-cd-status.md`).
- `data` 프로파일 서비스의 상시 기동 — `deploy pm`은 변경된 AI 서비스만 `--no-deps`로 올린다. Kafka 상시 기동은 tasks.md T046.
