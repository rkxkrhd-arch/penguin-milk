# penguin-milk

전체 기획과 아키텍처, 스펙 문서는 Cushion `penguin-milk` 라이브러리에 있습니다. 자세한 내용은
`AGENTS.md`를 참고하시기 바랍니다.

## 로컬에서 core 프로파일 실행하기

```bash
git clone <repo>
cd S15P21E103
docker compose --profile core up
```

`.env` 파일이 없어도 개발용으로 안전한 기본값이 적용되므로 그대로 실행됩니다. 구글 OAuth처럼
실제 키가 필요해지면 `.env.example`을 `.env`로 복사한 다음 값을 채우시기 바랍니다. `.env` 파일은
git에 커밋되지 않습니다.

기동하면 다음 두 경로로 접속할 수 있습니다.

- `http://localhost/`: 프론트엔드 화면입니다.
- `http://localhost/health`: 백엔드 헬스체크입니다. 활성 상태인 blue와 green 중 한쪽이 응답합니다.

## 포트 규칙

| 포트 | 사용하는 곳 | 언제 사용하나 |
| --- | --- | --- |
| **3000** | **프론트엔드 개발 서버 (`pnpm dev`)** | 프론트엔드 화면을 만들 때 사용합니다. `next.config.ts`의 rewrites가 `/api`와 `/oauth2`를 `BACKEND_ORIGIN`(기본값 `http://localhost:18080`)으로 전달해 주므로, 이 포트 하나만으로 개발할 수 있습니다 |
| **80** | nginx (통합 스택) | `docker compose --profile core up`으로 전체를 확인할 때 사용합니다. blue-green 전환과 OAuth 콜백을 처리해야 하므로 통합 스택의 입구는 하나여야 합니다 |
| 18080 / 18081 | backend-blue / backend-green | 백엔드를 직접 호출하거나 디버깅할 때 사용합니다 |

**frontend 컨테이너는 호스트에 포트를 열지 않습니다.** 포트를 열면 `/api`가 연결되지 않는 불완전한
앱이 3000번 포트에 하나 더 생겨서 개발 서버와 충돌하고, 개발자가 그 앱에 잘못 접속하게 됩니다.
nginx가 `frontend:3000`으로 접속하는 것으로 충분합니다.

그래서 **`pnpm dev`와 `docker compose up`을 동시에 실행할 수 있습니다.**

### 프론트엔드 개발 시작하기

> 📘 **화면을 만들기 전에 [`frontend/AGENTS.md`](frontend/AGENTS.md)를 읽어야 합니다.**
> 색 토큰, 상태 처리(toast 사용 금지), 쿼리 키, 접근성, 테스트 규칙이 그 문서에 들어 있고,
> 규칙마다 **어겼을 때 무슨 일이 발생하는지**가 함께 적혀 있습니다.

```bash
cd frontend
pnpm install          # 패키지 매니저는 pnpm (package-lock.json 사용 금지)
pnpm gen:api          # 계약(openapi.yaml) → src/api/schema.d.ts 재생성
pnpm dev              # http://localhost:3000
```

`pnpm dev`는 포트를 3000번으로 고정합니다. 3000번 포트가 이미 사용 중이면 조용히 다른 포트로
옮겨 가지 않고 `EADDRINUSE` 오류를 내면서 즉시 실패합니다. 3001번 포트는 `full` 프로파일의
grafana가 사용하는 자리이므로, 개발 서버가 그 포트로 옮겨 가면 안 되기 때문입니다.

> **처음 한 번은 서비스 워커를 정리해야 합니다.** `localhost:3000`은 이 컴퓨터의 모든 Node
> 프로젝트가 공유하는 오리진입니다. 다른 프로젝트가 등록해 둔 서비스 워커(예를 들면 MSW)가 남아
> 있으면 이 프로젝트의 `/api` 요청을 가로채서 원인을 알기 어려운 실패를 만듭니다.
> DevTools → Application → Service Workers에서 해당 항목을 **Unregister** 하시기 바랍니다
> (또는 `chrome://serviceworker-internals`를 사용합니다).
> 증상은 다음과 같습니다: 개발 서버 콘솔에 `GET /mockServiceWorker.js 404`가 반복해서 찍히고,
> 화면에는 `일시적으로 불러올 수 없습니다`가 표시됩니다.

## 프로파일

| 프로파일 | 포함하는 서비스 | 용도 |
| --- | --- | --- |
| `core` | postgres · redis · backend-blue/green · frontend · nginx | 프론트엔드와 백엔드 개발에 사용합니다 (현재 여기까지 구현되어 있습니다) |
| `data` | 위 항목 + kafka · hdfs · yarn · spark · ai-batch · report-generate | 데이터 파이프라인 개발에 사용합니다 (아직 구현되지 않았습니다) |
| `full` | 전체 + prometheus · grafana | 통합 테스트와 발표에 사용합니다 (아직 구현되지 않았습니다) |

### `seed`: 목 데이터를 넣는 스프링 프로파일

위의 표는 **docker compose 프로파일**을 정리한 것이고, `seed`는 그것과 별개인 **스프링
프로파일**입니다. `docker-compose.yml`이 백엔드에 `SPRING_PROFILES_ACTIVE: core,seed`를 전달합니다.

`seed`가 켜지면 다음 두 가지 동작이 실행됩니다.

- Flyway가 `seed/R__*.sql`을 함께 적용합니다. 목 종목 48개, 2026년 시장 캘린더, 일봉 90일치,
  목 사용자 `penguin1`과 `penguin2`, `penguin3`(주문과 포지션, 라이벌, 랭킹 스냅샷을 포함합니다)이
  들어갑니다.
- `SeedRunner`가 기동할 때 Redis를 채웁니다. `price:*` 현재가와 `fx:usdkrw`, `ranking:live`가
  대상입니다.

**운영 환경에는 `core`만 전달합니다.** 목 사용자가 실제 랭킹에 포함되면 안 되기 때문입니다.

통합 테스트도 같은 데이터를 사용합니다(`@ActiveProfiles("seed")`). 그래서 테스트 픽스처를 따로
만들지 않고, `seed/R__006_users.sql`에 적힌 값이 곧 테스트가 단언하는 값이 됩니다. 그 파일을
수정하면 여러 스펙의 테스트가 함께 실패합니다.

## 테스트

```bash
cd backend  && sh gradlew check       # 단위 + 통합 + 계약 + 헌법(ArchUnit) + 스키마 동기
cd frontend && pnpm lint && pnpm test && pnpm build
cd ai       && pytest && ruff check . ../jobs
```

### 백엔드 통합 테스트에는 Docker가 필요합니다

Testcontainers가 **postgres 16.15와 redis 7.4.11**을 직접 띄웁니다. Docker 데몬이 꺼져 있으면
`gradlew check`가 통합 테스트 단계에서 실패합니다. 컴파일 오류처럼 보이지만 실제 원인은 Docker
데몬이 꺼져 있다는 점입니다.

컨테이너는 **JVM 하나에 싱글턴으로 존재**하므로 테스트 클래스들이 같은 DB와 Redis를 공유합니다.
그래서 **변경한 것은 반드시 되돌려야 합니다**(`@AfterEach`). 생성한 사용자와 삭제한 `price:*` 키,
채점한 주문이 모두 대상입니다. 되돌리지 않으면 seed 상태를 단언하는 다른 클래스가 **실행 순서에
따라** 실패합니다. 이 문제로 실제로 세 번 테스트가 깨졌고, `PostgresRedisContainers`의
`capturePrices`와 `restorePrices`는 그래서 준비해 둔 것입니다.

커넥션 풀은 컨텍스트마다 4개로 제한되어 있습니다. 컨텍스트 수와 풀 크기를 곱한 값이 postgres의
`max_connections`(100)를 넘으면 Flyway가 커넥션을 얻지 못해서 그 컨텍스트 전체가 실패합니다.

### NF-01: 랭킹과 지갑의 총 평가자산은 같아야 합니다

**머지 게이트입니다.** 이 테스트가 실패하면 머지하지 않습니다(헌법 IX).

```bash
cd backend
sh gradlew test --tests 'com.penguinmilk.backend.ranking.RankingConsistencyIT'   # 004: 지갑 ↔ 랭킹 응답 ↔ ZSET
sh gradlew test --tests 'com.penguinmilk.backend.order.NfConsistencyIT'          # 003: 총자산 항등식
```

같은 사용자의 총 평가자산은 지갑과 랭킹, 포트폴리오에서 **원 단위까지** 일치해야 합니다.
몇 원이라도 다르면 "내 자산은 1,000만 원인데 랭킹에는 999만 원으로 표시된다"는 상황이 되고,
이런 종류의 버그는 이 서비스에 대한 사용자의 신뢰를 가장 크게 훼손합니다.

## 관측: `/prometheus`는 내부 전용입니다

백엔드가 `/health`와 `/prometheus`를 노출하지만 **nginx는 `/prometheus`를 프록시하지 않습니다**
(`nginx/conf.d/default.conf`, R-12). 그래서 외부에서 `http://localhost/prometheus`로 접속하면
404가 반환됩니다.

메트릭을 확인하려면 백엔드에 직접 접속해야 합니다.

```bash
curl http://localhost:18080/prometheus   # backend-blue
```

`/v3/api-docs`도 같은 이유로 내부 전용입니다. 계약 문서는 레포지토리의 `openapi.yaml`을 기준으로
삼고, 그 경로는 계약 검사 테스트가 사용합니다.

## 배포

`deploy/switch-blue-green.sh`는 nginx의 활성 backend를 blue와 green 사이에서 무중단으로 전환하는
스크립트입니다. 로컬에서 그대로 실행해서 리허설할 수 있습니다. 서버에 배포할 때에는
CI(`.gitlab-ci.yml`의 `deploy:server-b`)가 SSH로 접속해서 서버에서 동일한 스크립트를 실행합니다.
