# Penguin Milk

경제 뉴스가 어느 업종과 종목에 영향을 주는지 읽고, 그 정보를 확인한 뒤 모의로 매매해 보는 투자 학습 서비스입니다.

| 항목 | 내용 |
|---|---|
| 개발 기간 | 2026.08.18 ~ 2026.10.02 (약 7주) |
| 플랫폼 | 웹 |
| 개발 인원 | 6명 |
| 기관 | 삼성 청년 SW · AI 아카데미 15기 특화 프로젝트 · 빅데이터 (팀 E103) |

- **뉴스 → 업종 → 종목** — 한국·미국·중국·일본·독일의 경제 뉴스를 같은 사건끼리 토픽으로 묶어 지구본 위에 보여 주고, 토픽마다 영향을 받는 업종과 종목을 연결합니다.
- **확인하고 주문하기** — 시드 1,000만원으로 국내·미국 48개 종목을 모의 매매합니다. 주문 전에 뉴스·차트·거래량·재무를 얼마나 확인했는지가 **확인율**로 남아 수익률과 함께 랭킹에 표시됩니다.
- **과거 모의투자** — 코로나 침체, 러우전쟁 충격, SVB 파산 구간을 주 단위로 다시 겪어 보고 채점표를 받습니다. 매주 그 시점까지의 뉴스·주가·재무만 보입니다.

## 실행 화면

<table>
<tr>
<td align="center" valign="top"><img src="docs/screenshots/01-landing.png" width="410"/><br/>랜딩</td>
<td align="center" valign="top"><img src="docs/screenshots/14-news-member.png" width="410"/><br/>뉴스 — 지구본 · 헤드라인 · 급증 키워드 · 내 지갑</td>
</tr>
<tr>
<td align="center" valign="top"><img src="docs/screenshots/03-news-briefing.png" width="410"/><br/>뉴스 — 나라별 오늘의 토픽</td>
<td align="center" valign="top"><img src="docs/screenshots/04-topic.png" width="410"/><br/>토픽 상세 — 요약 · 영향 종목 · 근거 기사</td>
</tr>
<tr>
<td align="center" valign="top"><img src="docs/screenshots/05-stocks.png" width="410"/><br/>주식 — 차트 · 관련 뉴스 · 참고 지표 · 주문 패널</td>
<td align="center" valign="top"><img src="docs/screenshots/08-search.png" width="410"/><br/>검색 — 필터 · 키워드 추이</td>
</tr>
<tr>
<td align="center" valign="top"><img src="docs/screenshots/12-order-confirm.png" width="410"/><br/>주문 확인</td>
<td align="center" valign="top"><img src="docs/screenshots/17-order-result-checked.png" width="410"/><br/>체결 — 확인한 정보</td>
</tr>
<tr>
<td align="center" valign="top"><img src="docs/screenshots/15-wallet.png" width="410"/><br/>내 지갑 — 평가자산 · 업종 비중 · 보유 종목</td>
<td align="center" valign="top"><img src="docs/screenshots/16-ranking.png" width="410"/><br/>랭킹 — 평가자산 · 수익률 · 확인율</td>
</tr>
<tr>
<td align="center" valign="top"><img src="docs/screenshots/19-replay-week1.png" width="410"/><br/>과거 모의투자 — 주차 화면</td>
<td align="center" valign="top"><img src="docs/screenshots/22-replay-scorecard.png" width="410"/><br/>과거 모의투자 — 채점표</td>
</tr>
</table>

> 위 화면은 저장소의 DB 덤프([`exec/03-db-dump.md`](exec/03-db-dump.md), 2026-09-28)를 로컬 PostgreSQL에 복원하고 백엔드와 프론트엔드를 로컬에서 띄워 캡처한 것입니다. 캡처할 때만 다음을 다르게 했습니다: 기준 시각을 덤프 시점(2026-09-28)으로 고정했고, Google 로그인 대신 로컬 전용 로그인을 썼고, 현재가는 시세 수집기 없이 마지막 일봉 종가로 채웠고, Redis는 대체 서버를 썼습니다. 주문과 과거 모의투자는 캡처용으로 가입한 사용자(`서울_1반_펭귄`)가 실제 API를 호출한 결과이며, 다른 사용자의 닉네임은 가렸습니다.
> 운영 환경에서 찍은 화면과 화면별 설명은 [`exec/04-demo-scenario.md`](exec/04-demo-scenario.md)에 있습니다.

## 주요 기능

| 기능 | 내용 |
|---|---|
| 뉴스 지구본 | 날짜별로 뉴스가 있는 나라를 지구본에 표시하고, 오늘의 헤드라인·급증 키워드·관심도 높은 업종을 함께 보여 줍니다. 나라를 고르면 그 나라의 오늘 토픽 카드가 업종·방향(긍정/부정/중립) 배지와 함께 열립니다 |
| 토픽 | 같은 사건을 다룬 기사를 하나로 묶은 단위입니다. LLM이 쓴 제목·요약, 대표 키워드, 영향 종목(직접/간접 영향), 근거 기사를 보여 줍니다 |
| 주식 | 6개 업종 48개 종목(국내·미국)의 현재가, 차트(MA20·MA60·거래량), 관련 뉴스, 참고 지표(PER·PBR·매출·영익·부채·현금흐름)를 한 화면에서 봅니다. 미국 종목은 기준환율로 원화 환산가를 함께 보여 줍니다 |
| 모의 주문 | 주문 확인창에서 주문금액·수수료·세금·주문 후 현금을 확인하고 체결합니다. 장중에는 확정 시점 시세로, 장 마감 뒤에는 마지막 거래 가격으로 체결됩니다 |
| 확인율 | 주문 전에 뉴스·차트·거래량·재무 가운데 무엇을 확인했는지를 주문마다 기록하고, 그 비율을 지갑과 랭킹에 보여 줍니다 |
| 지갑 · 포트폴리오 | 총 평가자산·수익률·환율 효과, 업종 비중, 보유 종목, 주문 전에 연 뉴스, 누적 성적표, 내 주문 목록을 봅니다 |
| 랭킹 · 라이벌 | 모든 사용자의 총 평가자산·수익률·확인율 순위표입니다. 라이벌로 등록한 사용자끼리만 모아 볼 수 있습니다 |
| 검색 | 키워드로 토픽을 찾습니다. 부분 일치와 가벼운 오타를 받아 주고, 기간·국가·업종 필터와 날짜별 키워드 추이 막대를 제공합니다 |
| 과거 모의투자 | 시나리오 세 가지(각 4주)를 주 단위로 진행합니다. 체결은 그 주차 종가로 이루어지고, 끝나면 수익률·S&P500 대비 초과수익률·최대 낙폭·확인율·환율 효과가 담긴 채점표가 나옵니다 |

## 시스템 구성

```mermaid
---
config:
  flowchart:
    wrappingWidth: 320
---
flowchart TB
    SRC["외부 데이터<br/>GDELT · 국내 RSS · KIS Open API<br/>수출입은행 · ECOS · DART · EDGAR"]
    COL["수집기"]
    KAFKA[("Kafka<br/>뉴스 · 시세 · 환율")]
    BATCH["뉴스 배치<br/>Spark ETL → ai-batch → report-generate"]
    STR["stream-realtime<br/>현재가 · 랭킹 갱신"]
    PG[("PostgreSQL")]
    RD[("Redis")]
    USER["사용자"]
    NGX["nginx"]
    FE["프론트엔드<br/>Next.js"]
    BE["백엔드<br/>Spring Boot · blue/green"]

    SRC --> COL
    COL --> KAFKA
    COL -- "일별 배치<br/>재무 · 매크로 · 일봉" --> PG
    KAFKA --> BATCH
    KAFKA --> STR
    BATCH -- "토픽 · 키워드 · 요약" --> PG
    STR -- "환율" --> PG
    STR -- "현재가 · 랭킹" --> RD
    USER --> NGX
    NGX --> FE
    NGX -- "/api · /oauth2" --> BE
    BE --> PG
    BE --> RD
```

- **뉴스 배치**: Spark on YARN(HDFS)의 뉴스 ETL → `ai-batch`(키워드 · 군집 · 업종 매핑) → `report-generate`(토픽 제목 · 요약) 순서로 돕니다.
- **프로파일**: PostgreSQL · Redis · 백엔드 · 프론트엔드 · nginx는 `core` 프로파일로 뜨고, 수집기 · Kafka · Spark · `ai-batch` · `report-generate` · `stream-realtime`은 `data` 프로파일에서 추가로 뜹니다.
- **LLM**: 키워드 추출·군집화·업종 매핑에는 LLM을 쓰지 않고, LLM은 사람이 읽을 토픽 제목과 요약을 쓰는 데만 사용합니다. 화면을 그리는 경로(서빙)에는 LLM이 없습니다.

## 기술 스택

| 영역 | 기술 |
|---|---|
| Frontend | Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · TanStack Query · zustand · d3-geo · ogl(WebGL) |
| Backend | Java 21 · Spring Boot 3.3 · Spring Security (Google OAuth 2.0) · Spring Data JPA · Spring Session (Redis) · Flyway · springdoc-openapi |
| Data | PostgreSQL 16 (`pg_trgm`) · Redis 7 · Kafka 3.9 (KRaft) · Hadoop 3.4 (HDFS · YARN) · Spark 3.5 |
| AI | Python · 임베딩 `intfloat/multilingual-e5-small` · SSAFY GMS (Gemini 2.5 Flash-Lite, 토픽 제목·요약) |
| Infra | Docker Compose · nginx (blue-green) · Jenkins · Prometheus · Grafana · Loki · Alloy · Tailscale |
| 외부 데이터 | 한국투자증권 KIS Open API · 한국수출입은행 환율 · 한국은행 ECOS · DART · SEC EDGAR · GDELT · 국내 언론사 RSS |

## 저장소 구조

```
penguin-milk/
├── frontend/            프론트엔드 (Next.js)
├── backend/             백엔드 (Spring Boot)
├── ai/                  수집기 · 뉴스 배치(키워드·군집·업종 매핑) · 토픽 제목·요약 생성
├── jobs/                Spark 잡 (뉴스 ETL · 실시간 시세 스트림 · 재무 정규화)
├── infra/               스케줄러 · 모니터링(Prometheus · Grafana · Loki · Alloy) · Jenkins · 백업 설정
├── nginx/               nginx 설정 (로컬 · pm · pma)
├── deploy/              배포 스크립트 · blue-green 전환 · 서버별 compose 오버레이
├── seed/                목 데이터 (seed 프로파일)
├── specs/               기능별 스펙 · 계획 · API 계약 (001 ~ 012)
├── bench/               성능 측정 스크립트와 결과
├── scripts/             CI 점검 스크립트
├── exec/                포팅 매뉴얼 (빌드·배포 · 외부 서비스 · DB 덤프 · 시연 시나리오)
├── portfolio/           홍보 자료 · 페이지 사진
├── docs/screenshots/    이 README의 실행 화면
├── docker-compose.yml   core · data · full 프로파일
├── Jenkinsfile          CI 검증 (배포는 Jenkinsfile.deploy)
└── erd.png              ERD
```

## 문서

| 대상 | 문서 |
|---|---|
| 로컬 실행 · 테스트 · 관측 · 배포 | 아래 [개발 · 운영 가이드](#개발--운영-가이드) |
| 작업 규칙 | [`AGENTS.md`](AGENTS.md) — 상황별로 읽어야 할 문서의 목차와 데이터 변경 규칙 |
| 프론트엔드 | [`frontend/AGENTS.md`](frontend/AGENTS.md) — 색 토큰, 상태 처리, 데이터 계층, 접근성, 테스트, API 목업 |
| 기능별 스펙 | [`specs/`](specs/) — 기능마다 `spec.md` · `plan.md` · `tasks.md` · `contracts/` |
| DB 스키마 | [`backend/src/main/resources/db/migration/README.md`](backend/src/main/resources/db/migration/README.md) · [`erd.png`](erd.png) |
| 빌드 · 배포 | [`exec/01-build-and-deploy.md`](exec/01-build-and-deploy.md) — 제품 버전, 환경 변수, 배포 절차 |
| 외부 서비스 | [`exec/02-external-services.md`](exec/02-external-services.md) — OAuth, KIS, 환율, 공시, 뉴스, LLM 키 발급 정보 |
| DB 덤프 | [`exec/03-db-dump.md`](exec/03-db-dump.md) — 2026-09-28 운영 DB 덤프와 복원 절차 |
| 시연 시나리오 | [`exec/04-demo-scenario.md`](exec/04-demo-scenario.md) — 운영 화면 캡처와 화면별 설명 |

---

## 개발 · 운영 가이드

### 로컬에서 core 프로파일 실행하기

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

### 포트 규칙

| 포트 | 사용하는 곳 | 언제 사용하나 |
| --- | --- | --- |
| **3000** | **프론트엔드 개발 서버 (`pnpm dev`)** | 프론트엔드 화면을 만들 때 사용합니다. `next.config.ts`의 rewrites가 `/api`와 `/oauth2`를 `BACKEND_ORIGIN`(기본값 `http://localhost:18080`)으로 전달해 주므로, 이 포트 하나만으로 개발할 수 있습니다 |
| **80** | nginx (통합 스택) | `docker compose --profile core up`으로 전체를 확인할 때 사용합니다. blue-green 전환과 OAuth 콜백을 처리해야 하므로 통합 스택의 입구는 하나여야 합니다 |
| 18080 / 18081 | backend-blue / backend-green | 백엔드를 직접 호출하거나 디버깅할 때 사용합니다 |

**frontend 컨테이너는 호스트에 포트를 열지 않습니다.** 포트를 열면 `/api`가 연결되지 않는 불완전한
앱이 3000번 포트에 하나 더 생겨서 개발 서버와 충돌하고, 개발자가 그 앱에 잘못 접속하게 됩니다.
nginx가 `frontend:3000`으로 접속하는 것으로 충분합니다.

그래서 **`pnpm dev`와 `docker compose up`을 동시에 실행할 수 있습니다.**

#### 프론트엔드 개발 시작하기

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
> 프로젝트가 공유하는 오리진입니다. 다른 프로젝트가 등록해 둔 서비스 워커가 남아 있으면 이
> 프로젝트의 `/api` 요청을 가로채서 원인을 알기 어려운 실패를 만듭니다.
> DevTools → Application → Service Workers에서 이 프로젝트의 것이 아닌 항목을 **Unregister**
> 하시기 바랍니다(또는 `chrome://serviceworker-internals`를 사용합니다).
> 증상은 다음과 같습니다: `/api` 요청이 백엔드에 닿지 않고, 화면에는 `일시적으로 불러올 수
> 없습니다`가 표시됩니다.
>
> 이 프로젝트가 등록하는 `mockServiceWorker.js`는 남아 있어도 괜찮습니다. 목업을 켠 화면이
> 없으면 그 워커는 요청을 그대로 통과시킵니다.

#### 백엔드 없이 화면만 띄우기 (API 목업)

백엔드나 데이터베이스를 띄우지 않고 화면을 확인하려면 API 목업을 켭니다.

```bash
cd frontend
pnpm dev:mock         # http://localhost:3000, /api를 MSW가 가로챕니다
```

로그인한 상태로 시작하므로 구글 로그인을 지나지 않아도 되고, 과거 모의투자는 시나리오 선택부터
채점표까지 그대로 돌아갑니다. 무엇을 덮고 무엇을 덮지 않는지는
[`frontend/AGENTS.md`](frontend/AGENTS.md)의 **API 목업** 절에 있습니다.

목업은 브라우저 안에서만 돕니다 — **데이터베이스를 읽지도 쓰지도 않습니다.**

### 프로파일

| 프로파일 | 포함하는 서비스 | 용도 |
| --- | --- | --- |
| `core` | postgres · redis · backend-blue/green · frontend · nginx | 프론트엔드와 백엔드 개발에 사용합니다 (현재 여기까지 구현되어 있습니다) |
| `data` | 위 항목 + kafka · hdfs · yarn · spark · ai-batch · report-generate | 데이터 파이프라인 개발에 사용합니다 (아직 구현되지 않았습니다) |
| `full` | 전체 + prometheus · grafana | 통합 테스트와 발표에 사용합니다 (아직 구현되지 않았습니다) |

#### `seed`: 목 데이터를 넣는 스프링 프로파일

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

### 테스트

```bash
cd backend  && sh gradlew check       # 단위 + 통합 + 계약 + 헌법(ArchUnit) + 스키마 동기
cd frontend && pnpm lint && pnpm test && pnpm build
cd ai       && pytest && ruff check . ../jobs
```

#### 백엔드 통합 테스트에는 Docker가 필요합니다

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

#### NF-01: 랭킹과 지갑의 총 평가자산은 같아야 합니다

**머지 게이트입니다.** 이 테스트가 실패하면 머지하지 않습니다(헌법 IX).

```bash
cd backend
sh gradlew test --tests 'com.penguinmilk.backend.ranking.RankingConsistencyIT'   # 004: 지갑 ↔ 랭킹 응답 ↔ ZSET
sh gradlew test --tests 'com.penguinmilk.backend.order.NfConsistencyIT'          # 003: 총자산 항등식
```

같은 사용자의 총 평가자산은 지갑과 랭킹, 포트폴리오에서 **원 단위까지** 일치해야 합니다.
몇 원이라도 다르면 "내 자산은 1,000만 원인데 랭킹에는 999만 원으로 표시된다"는 상황이 되고,
이런 종류의 버그는 이 서비스에 대한 사용자의 신뢰를 가장 크게 훼손합니다.

### 관측: `/prometheus`는 내부 전용입니다

백엔드가 `/health`와 `/prometheus`를 노출하지만 **nginx는 `/prometheus`를 프록시하지 않습니다**
(`nginx/conf.d/default.conf`, R-12). 그래서 외부에서 `http://localhost/prometheus`로 접속하면
404가 반환됩니다.

메트릭을 확인하려면 백엔드에 직접 접속해야 합니다.

```bash
curl http://localhost:18080/prometheus   # backend-blue
```

`/v3/api-docs`도 같은 이유로 내부 전용입니다. 계약 문서는 레포지토리의 `openapi.yaml`을 기준으로
삼고, 그 경로는 계약 검사 테스트가 사용합니다.

### Grafana에 접속하기: Tailscale을 씁니다

Grafana는 pm 서버의 `127.0.0.1:3001`에만 묶여 있어서 인터넷에서는 닿지 않습니다. 예전에는
`ssh -L 3001:127.0.0.1:3001 pm`으로 터널을 뚫어야 했지만, 지금은 Tailscale에 참가하면
브라우저에서 바로 열립니다.

1. https://tailscale.com/download 에서 Tailscale을 설치합니다.
2. 팀 tailnet에 초대받은 계정으로 로그인합니다. 초대는 인프라 담당자에게 요청하시면 됩니다.
3. 브라우저에서 아래 주소를 엽니다. 즐겨찾기에 넣어 두시면 됩니다.

   `https://penguinmilk-pm.tail5efabd.ts.net:8443/`

4. Grafana 계정으로 로그인합니다. 익명 열람은 꺼져 있습니다.

Tailscale에 연결되어 있지 않으면 이 주소는 아예 이름조차 풀리지 않습니다. Funnel은 켜지
않았으므로 tailnet 바깥에서는 어떤 경로로도 접근할 수 없습니다.

#### 포트가 8443인 이유

`tailscale serve`는 가상 프록시가 아니라 호스트에 실제 소켓을 엽니다. pm에서는 nginx가
`0.0.0.0:80`과 `0.0.0.0:443`을 이미 차지하고 있어서 tailscaled가 같은 포트의 IPv4 주소를
잡지 못하고, 그 상태로 두면 IPv6로 접속한 사람만 Grafana를 보고 IPv4로 접속한 사람은
서비스 nginx를 보게 됩니다(2026-09-08 실측). 그래서 충돌하지 않는 포트를 따로 씁니다.
주소에서 `:8443`을 없애려면 nginx의 공개 주소를 `0.0.0.0`에서 특정 IP로 좁혀야 하는데,
그것은 서비스 진입점을 건드리는 일이라 하지 않았습니다.

### 로그: Grafana에서 컨테이너 로그를 봅니다

pm과 pma의 Docker 컨테이너 로그는 각 서버의 Alloy가 Docker API로 읽어서 pm의 Loki로 보냅니다.
보존 기간은 14일이고, 그 뒤에는 Loki의 compactor가 실제로 지웁니다.

Grafana에서 보는 방법은 두 가지입니다.

- **대시보드**: 왼쪽 메뉴에서 "로그"를 엽니다. 서버와 서비스를 고르고 검색어를 넣으면 됩니다.
- **Explore**: 데이터소스로 `Loki`를 고르고 아래 예시를 붙여 넣습니다.

```logql
{host="pma", service="stream-realtime"}
{host="pm", service="backend-blue"}
{host="pm", service="nginx"}
{host="pm"} |= "ERROR"
{host=~"pm|pma"} |~ "(?i)(error|exception)"
sum by (service) (rate({host="pm"} |= "ERROR" [5m]))
```

라벨은 다섯 개뿐입니다.

| 라벨 | 값 |
| --- | --- |
| `host` | `pm` 또는 `pma` |
| `service` | compose 서비스 이름입니다. 예를 들어 `backend-blue`, `nginx`, `stream-realtime`, `collector-price`입니다 |
| `environment` | pm은 `dev`, pma는 `prod`입니다 |
| `compose_project` | `s15p21e103`, `s15p21e103-pma`, `jenkins` 중 하나입니다 |
| `job` | 항상 `docker`입니다 |

**로그 본문으로 라벨을 만들지 마세요.** 라벨 조합 하나가 Loki에서 스트림 하나이고, 스트림이
늘어나면 인덱스와 메모리가 그만큼 커집니다. 본문 검색은 `|=`나 `|~` 같은 행 필터가 맡습니다.

### 배포

`deploy/switch-blue-green.sh`는 nginx의 활성 backend를 blue와 green 사이에서 무중단으로 전환하는
스크립트입니다. 로컬에서 그대로 실행해서 리허설할 수 있습니다.

서버 배포는 Jenkins 잡 두 개가 나눠 맡습니다. `Jenkinsfile`이 검증만 하고, dev를 pm에 올리는
일은 `Jenkinsfile.deploy`가 별도 잡으로 합니다. 배포 잡은 CI 성공이 여러 건 몰리면 5분 동안
묶어서 가장 최신 것 하나만 올리고, 배포가 도는 중에 새 머지가 들어와도 그 배포를 중단하지
않습니다. main을 pma에 올리는 일은 `Jenkinsfile`에 남아 있고 수동 승인을 거칩니다.
자세한 계약은 `specs/008-platform/contracts/ci-pipeline.md`에, 왜 이렇게 나눴는지는
`specs/008-platform/troubleshooting-ci-cd.md`에 있습니다.
