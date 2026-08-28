# Contract: Jenkins 파이프라인 스테이지

`Jenkinsfile`(신규, tasks 단계에서 작성)이 각 브랜치·MR에 보장하는 것 (FR-016, research.md R1).

| 스테이지 | 트리거 | 게이트 여부 | 실패 시 |
| --- | --- | --- | --- |
| `build` (backend/frontend) | 모든 브랜치 | 게이트 | 빌드 실패 시 이후 스테이지 중단 |
| `test` (backend/frontend) | 모든 브랜치 | **게이트 — NF-01 환율 일관성 테스트 포함 시** | NF-01 실패는 `dev` 머지를 차단(헌법 IX). 그 외 테스트는 001부터 실질화 전까지 임시로 non-blocking |
| `lint` (image-tag 등) | 모든 브랜치 | 게이트 | `latest` 태그·미고정 패치 버전 발견 시 실패(FR-003) |
| `verify` (`core:boot-check`) | **`dev`만** | 게이트 | `core` 프로파일 기동 실패 또는 `/health` 미응답 시 실패 — `contracts/health-check.md` 참고 |
| `deploy` (Blue-Green) | **`main`만, 수동 승인** | 게이트(승인 후) | SSH 접속/헬스체크 실패 시 대기 쪽만 롤백, 활성은 그대로(FR-014) |

## 이 계약이 대체하는 것

폐기된 GitLab CI(`runbook/ci-cd-status.md`)의 5개 잡(`backend:build`·`frontend:build`·`backend:test`·`frontend:lint`·`image-tag:lint`·`core:boot-check`·`deploy:server-b`)과 동등한 보장을 제공해야 한다 — 도구만 Jenkins로 바뀌고 트리거·게이트 조건은 유지.

## 보장하지 않는 것

- 배포 변수(`SERVER_B_HOST` 등)가 등록되기 전의 `deploy` 스테이지 성공 — EC2 도착 후 Jenkins Credentials에 등록되면 그대로 동작(`adr/0001-server-topology.md`).
- Jenkins 에이전트 가동 시간 — 서버 A 도착 전까지는 인프라 담당 PC 의존(research.md R4, 임시).
