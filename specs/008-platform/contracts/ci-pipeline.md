# Contract: Jenkins 파이프라인 스테이지

Jenkins 잡 **두 개**가 보장하는 것 (FR-016, FR-025, research.md R1·R4·R8). 2026-09-10에 CI와 pm 배포를 분리했다(S15P21E103-214).

| 잡 | 스크립트 | 브랜치 | 동시 실행 정책 |
| --- | --- | --- | --- |
| Multibranch `penguinmilk` | `Jenkinsfile` | `dev`·`main` | `disableConcurrentBuilds(abortPrevious: true)` — 새 머지가 진행 중인 검증을 중단시킨다 |
| Pipeline `penguinmilk-deploy-dev` | `Jenkinsfile.deploy` | `dev` 하나 | `disableConcurrentBuilds()` — **중단하지 않는다.** 새 요청은 큐에서 기다린다 |

두 잡이 서로 다른 정책을 갖는 이유는 요구하는 성질이 반대이기 때문이다. 검증은 최신 커밋에 대해서만 유효하므로 낡은 실행을 죽여도 잃는 것이 없다. 반면 배포는 시작한 것을 끝내야 하고, 절반만 실행된 배포가 가장 위험하다. 한 빌드에 둘을 담으면 정책을 하나만 고를 수 있고, 2026-09-09까지는 검증 쪽 정책이 배포까지 끊고 있었다.

## CI — `Jenkinsfile`

| 스테이지 | 트리거 | 게이트 여부 | 실패 시 |
| --- | --- | --- | --- |
| `detect changes` | 모든 브랜치 | — | 마지막 성공 커밋(또는 MR 대상 브랜치)과의 diff로 `BACKEND/FRONTEND/AI/DATA/PLATFORM/OBSERVABILITY/APP/CORE_CHANGED` 플래그를 계산한다(`scripts/ci/detect-changes.sh`). 기준이 없으면 전체를 검사한다 |
| `build` (backend/frontend/ai) | 변경된 영역만 | 게이트 | 빌드 실패 시 이후 스테이지 중단. backend `bootJar`, frontend `pnpm build`, AI는 컨테이너 이미지 빌드. **산출물을 아카이브하지 않는다** — 받아 쓰는 곳이 없다(S15P21E103-194) |
| `test` (backend/frontend/ai) | 변경된 영역만 | **게이트 — NF-01 환율 일관성 테스트 포함 시** | backend `gradlew check`(Testcontainers·SchemaSyncIT). NF-01 실패는 `dev` 머지를 차단(헌법 IX). frontend `pnpm test`·`pnpm lint`, AI는 `scripts/ci/run-ai-tests.sh` |
| `lint` (image-tag · LLM 키 · seed 프로파일 · compose config) | 모든 브랜치 | 게이트 | `latest` 태그·미고정 패치 버전 발견 시 실패(FR-003). 서버에서 `seed` 프로파일이 켜지는 것도 여기서 막는다(R-10) |
| `verify` (`core:boot-check`) | **`dev`이면서 `CORE_CHANGED`** | 게이트 | 임시 프로젝트(`penguinmilk-ci-<n>`, 서브넷 172.28/16, 포트 2xxxx)로 `core` 기동 → `/health` 90초 폴링 — `contracts/health-check.md` |
| `deploy` (pma Blue-Green) | **`main`만**, `APP_CHANGED`, **수동 승인(`input`)** | 게이트(승인 후) | `git archive <sha> \| ssh pma tar -x` → `deploy/deploy-pma.sh`. SSH 접속·헬스체크 실패 시 대기 쪽만 롤백, 활성은 그대로(FR-014) |
| `post { success }` | **`dev`만** | 아니다 | 검증한 커밋을 배포 후보로 기록하고(`scripts/ci/cd-state.sh record-success`) CD 잡을 `wait: false`로 깨운다. **요청에 실패해도 CI는 SUCCESS로 남는다** — 실패시키면 `GIT_PREVIOUS_SUCCESSFUL_COMMIT`이 전진하지 못해 다음 빌드의 변경 범위가 누적된다 |

`verify`의 조건이 `CORE_CHANGED`인 이유는 그 스테이지가 띄우는 것이 `core` 프로파일 여섯 종뿐이기 때문이다. ai·data·관측 컨테이너는 `data`·`full` 프로파일에만 있어 core 기동과 무관하다. 그래서 문서만 바뀐 머지와 AI 소스만 바뀐 머지에서는 돌지 않는다. 판정 기준은 `scripts/ci/detect-changes.sh`에 한 곳으로 모여 있다.

## CD — `Jenkinsfile.deploy` (dev → pm)

| 스테이지 | 조건 | 하는 일 |
| --- | --- | --- |
| `배포 대상 판정` | 항상 | 배칭 창이 남아 있으면 그만큼 뒤로 다시 예약하고 끝낸다. 창이 끝났으면 닫고, 최신 CI 성공 SHA와 마지막 처리 SHA를 비교한다. 같으면 `NOT_BUILT`로 끝낸다 |
| `변경 영역 판정` | 배포할 것이 있을 때 | 대상 SHA가 클론에 있고 현재 브랜치의 조상인지 확인한 뒤 체크아웃한다. **`current` 심링크가 가리키는 마지막 성공 배포**를 기준으로 `detect-changes.sh`를 다시 돌린다 |
| `pm 배포` | `APP_CHANGED` | `GIT_COMMIT`만 대상 SHA로 바꿔 `deploy/deploy-pm.sh`를 부른다. 스크립트는 CI에 있던 때와 같다 |
| `사이클 기록` | 배포할 것이 있었고 **앞 스테이지가 실패하지 않았을 때** | 대상 SHA를 처리 완료로 적는다. `deploy-pm.sh`가 실패하면 선언형이 이 스테이지를 돌리지 않으므로 **실패한 커밋은 적히지 않고 다음 요청에서 다시 배포 대상이 된다** |
| `post { always }` | 항상 | 사이클 표시를 지운다 |
| `post { success }` | 대기 중인 성공이 있으면 | **그 시점부터** 새 5분 창을 열고 자기 자신을 다시 예약한다 |

### 배칭 창

**첫 요청 시점부터 5분 고정이고 연장되지 않는다.** 그 창이 닫히는 시점의 최신 CI 성공 커밋 하나만 배포한다.

```
22:30 A CI 성공  → 창 열림, 마감 22:35
22:31 B CI 성공  → 같은 창 (마감 그대로)
22:33 C CI 성공  → 같은 창 (마감 그대로)
22:35 창 닫힘    → C 한 번만 배포. A와 B는 따로 배포하지 않는다
```

배포가 도는 동안에는 창을 열지 않는다. 그 사이의 성공은 대기 상태로만 남고, 배포가 끝나는 시점부터 새 5분 창이 시작된다. 이 규칙이 없으면 배포 중에 열린 창이 배포 완료 직후에 만료되어 배포가 한 번 더 나간다.

만기가 지난 창은 다시 열지 않는다. 만기 시각에 CD가 곧바로 뜨지 못하는 일이 흔한데(executor가 하나뿐이라 CI가 물고 있으면 큐에서 기다린다), 그때 들어온 성공이 창을 새로 열면 배포가 계속 뒤로 밀린다.

### 상태

`$PM_DEPLOY_ROOT/shared/cd/` 아래 파일 세 개와 기존 `current` 심링크가 전부다(`scripts/ci/cd-state.sh`). DB도 Redis도 별도 서비스도 쓰지 않는다.

| 값 | 위치 | 쓰는 주체 |
| --- | --- | --- |
| 최신 CI 성공 SHA | `shared/cd/latest-success-sha` | CI의 `post { success }` |
| 마지막 처리 SHA | `shared/cd/last-handled-sha` | CD의 `사이클 기록` 스테이지 (배포 실패 시에는 돌지 않는다) |
| 배칭 창 마감 | `shared/cd/window-deadline` | 창을 여는 쪽이 만들고, 소비하는 CD가 지운다 |
| 배포 사이클 진행 중 | `shared/cd/cycle-running` | CD가 만들고 지운다 |
| **마지막 배포 성공 SHA** | `$PM_DEPLOY_ROOT/current` 심링크 | `deploy-pm.sh` 맨 끝 줄 — 성공했을 때만 옮겨진다 |

`last-handled`와 `current`를 나눠 두는 이유가 있다. 문서만 바뀐 사이클은 배포할 것이 없어 `deploy-pm.sh`를 부르지 않는데, 그때 `last-handled`만 전진시키고 `current`는 그대로 둔다. `last-handled`를 전진시키지 않으면 처리할 것이 남아 있다는 판정이 영원히 참이라 5분마다 빈 사이클이 돈다. 반대로 `current`를 전진시키면 다음 배포의 변경 범위 기준이 실제로 배포된 적 없는 커밋이 되어 그 사이의 변경을 통째로 놓친다.

**둘 중 어느 것도 배포에 실패한 커밋으로는 갱신되지 않는다.** `current`는 `deploy-pm.sh`가 끝까지 성공해야 옮겨지고, `last-handled`는 그 스크립트 뒤에 오는 스테이지가 적는데 선언형은 앞 스테이지가 실패하면 뒤를 돌리지 않는다. 그래서 실패한 커밋은 다음 요청에서 다시 배포 대상이 된다. 재시도가 폭주하지 않는 이유는 실패했을 때 `post { success }`가 돌지 않아 CD가 스스로 다음 사이클을 예약하지 않기 때문이다. 재시도의 상한은 5분 타이머가 아니라 dev 머지 빈도다.

## 전제

- Jenkins 컨트롤러는 `pm`의 컨테이너(`infra/jenkins/`), built-in 노드 1 executor. **배포가 도는 동안 CI는 큐에서 기다린다** — 종전에는 그 반대였다.
- CD 잡은 대상 커밋이 클론에 있어야 한다. shallow clone으로 설정하면 배포가 거부된다(다른 커밋을 배포하는 것보다 거르는 편이 안전하다).
- Credentials: `gitlab-api-token`(브랜치 탐색·checkout, CI와 CD 공용), `server-b-host`·`server-b-ssh-user`·`server-b-ssh-key`(pma SSH, CI만).
- `main`에 Jenkinsfile이 있어야 main 브랜치 잡이 생긴다 — Multibranch는 Jenkinsfile이 없는 브랜치를 무시한다.

## 이 계약이 대체하는 것

폐기된 GitLab CI(2026-08-28, `runbook/ci-cd-status.md` 이력)의 잡 `backend:build`·`frontend:build`·`backend:test`·`frontend:lint`·`image-tag:lint`·`core:boot-check`·`deploy:server-b`와 동등한 보장. pm 배포는 GitLab CI에 없던 추가 경로다(FR-025).

## 보장하지 않는 것

- `dev` MR 파이프라인 10분 이내(SC-002) — 2026-09-02 실측 약 15분. 그 뒤 백엔드 이미지 빌드(S15P21E103-195)·배포 상주 루프(S15P21E103-200)·AI 이미지 빌드 순서(S15P21E103-201)를 고쳤고, 이번에 문서 변경의 `verify`를 걷어냈다. **분리 이후 실측은 아직 없다.**
- feature 브랜치와 MR의 파이프라인 — 멀티브랜치 discovery에 `^(dev|main)$` 필터만 있다(S15P21E103-202).
- 배포 실패 시의 자동 재시도 주기 — 실패한 커밋은 다음 배포 요청에서 다시 대상이 되지만, CD가 타이머로 재시도를 예약하지는 않는다. 원인이 고쳐지지 않으면 머지가 들어올 때마다 같은 실패를 반복하므로 그때는 잡을 Disable한다.
- Jenkins가 배포 도중 재시작된 경우의 자동 복구 — 상태 파일은 남지만 진행 중이던 사이클은 이어지지 않는다. 다음 CI 성공이 새 요청을 만든다.
