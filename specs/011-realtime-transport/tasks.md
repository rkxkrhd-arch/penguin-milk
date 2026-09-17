---

description: "Task list for 011-realtime-transport"
---

# Tasks: 실시간 시세 전파와 자산 푸시 (011-realtime-transport)

**Input**: Design documents from `specs/011-realtime-transport/`

**Prerequisites**: [plan.md](./plan.md) · [spec.md](./spec.md) · [research.md](./research.md) ·
[data-model.md](./data-model.md) · [contracts/README.md](./contracts/README.md) ·
[quickstart.md](./quickstart.md)

**Jira**: `S15P21E103-250` · **Branch**: `docs-S15P21E103-250-011-realtime-transport`

**Tests**: 포함한다. 자산 경로가 **헌법 IX의 돈 경로**(지갑 잔고·환율 환산)에 닿으므로 테스트를
구현보다 먼저 쓴다. `NF-01` 일관성 테스트 실패는 **머지 차단**이다.

**담당**: 이 목록은 **백엔드 담당 기준**이다. 프론트 전송 구현은 프론트 담당 몫이고
[contracts/README.md](./contracts/README.md)를 넘기는 것으로 끝난다(T041).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능 (다른 파일, 완료되지 않은 선행 작업 없음)
- **[Story]**: 어느 사용자 스토리인가 (US1~US4)

## Path Conventions

- 백엔드: `backend/src/main/java/com/penguinmilk/backend/` · 테스트 `backend/src/test/java/...`
- 수집기: `ai/collector/`
- 프록시: `nginx/`

---

## Phase 1: Setup — 원천을 확인하고 값을 만들 수단을 갖춘다

**Purpose**: 무엇 위에 지을지 확정하고, 장중을 기다리지 않고도 값을 만들 수 있게 한다

- [x] T001 원천 실시간 채널 실측 — **완료 (2026-09-15, pm 운영 앱키)**. ① 해외 지연 스트림 채널이
      열려 있다 ② 상한은 세션당도 계정당도 아니다 — **앱키당 세션 하나에 41종목**이고 두 번째 세션은
      `ALREADY IN USE appkey`로 거부된다 ③ 접속키는 조회 토큰과 별개 엔드포인트라 수집기에 영향이
      없다. 결과는 research R1·R2에 반영했고 `FR-004`·`FR-004a`를 그에 맞게 고쳤다
- [x] T003 [P] 실시간 경로 게이트를 `backend/src/main/resources/application.yml`에 더한다 —
      기존 `penguin.events.enabled`와 같은 결의 속성으로, **기본값은 꺼짐**. 브로커 주소·컨슈머 설정도
      여기 둔다
- [ ] T004 [P] `docker-compose.yml`의 **백엔드 서비스 블록에만** 게이트 환경변수를 더한다.
      ⚠️ **브로커 서비스 블록을 건드리지 않는다** — 진행 중인 뉴스 백필이 같은 브로커를 공유하고,
      정의가 바뀌면 배포가 브로커를 재생성해 백필의 송수신이 끊긴다(spec Assumptions)
- [ ] T005 [P] 프록시 설정을 `nginx/conf.d/default.conf`와 `nginx/pm/https.conf`의 `/api/` 위치에
      더한다 — 응답 버퍼링 끄기, 읽기 시한 늘리기, 프로토콜 전환 헤더 전달, 전송 계층 다중화 켜기.
      **전환 헤더 맵은 `nginx/pm/https.conf` 위쪽에 이미 선언되어 있으므로 재사용한다**(research R10).
      `008` 소관 파일이므로 변경 이유를 주석에 남긴다

**Checkpoint**: 값을 만들 수 있고, 게이트가 꺼진 채로 기존 동작이 그대로다

---

## Phase 2: Foundational — 전파 계층 (모든 스토리의 전제)

**Purpose**: 수집 채널을 소비해 종목별 최신 값을 구독자에게 나눠 줄 수 있게 한다.
**전송을 알지 못한다**(`FR-008`) — 이것이 US1의 웹소켓과 US2의 SSE가 같은 팬아웃을 쓰는 근거다

**⚠️ CRITICAL**: 이 단계가 끝나기 전에는 어떤 사용자 스토리도 시작할 수 없다

- [x] T006 [P] 기준 시각 판정 단위 테스트를 `backend/src/test/java/com/penguinmilk/backend/quote/stream/TickOrderingTest.java`에
      쓴다 — 기준 시각이 작은 값이 큰 값을 덮지 않는다, 같은 값은 무시한다, 기준 시각이 없는 값은
      버린다 (`FR-014`)
- [x] T007 [P] 컨플레이션 단위 테스트를 `backend/src/test/java/com/penguinmilk/backend/quote/stream/QuoteConflatorTest.java`에
      쓴다 — N건을 넣고 플러시하면 **1건만** 나온다, 그 값은 **마지막 것**이다, 버퍼가 종목 수를 넘지
      않는다 (`FR-006`·`SC-003`)
- [x] T008 [P] 구독 장부 단위 테스트를 `backend/src/test/java/com/penguinmilk/backend/quote/stream/QuoteSubscriptionsTest.java`에
      쓴다 — 같은 연결이 같은 종목을 두 번 넣어도 한 번, **차이만 반영**(유지되는 구독은 객체가
      그대로), 연결 종료 시 전부 정리, 아무도 안 보는 종목은 대상에서 빠짐 (`FR-007`·`FR-013`)
- [x] T009 구독 장부를 `backend/src/main/java/com/penguinmilk/backend/quote/stream/QuoteSubscriptions.java`에
      만든다 — 종목 → 연결 집합. **프로세스 메모리에만 둔다**(`FR-032`·research R8). 동시 접근에
      안전해야 하고, 팬아웃 도중 연결이 끊겨도 깨지지 않아야 한다
- [x] T010 컨플레이터를 `backend/src/main/java/com/penguinmilk/backend/quote/stream/QuoteConflator.java`에
      만든다 — 종목 → 최신 틱 맵에 덮어쓰기, 주기 플러시. **큐가 아니라 맵이다**(생산이 소비보다
      빨라도 자라지 않는다). 플러시 주기는 상수로 박지 말고 설정값으로 두고 **기본값은 T038의 측정
      뒤에 정한다**
- [x] T011 시세 틱 소비를 `backend/src/main/java/com/penguinmilk/backend/quote/stream/QuoteTickConsumer.java`에
      만든다 — **인스턴스마다 고유한 컨슈머 그룹**(`FR-033`), 시작 지점 latest, **오프셋을 커밋하지
      않는다**(research R4). 왜 `order.placed`와 정책이 반대인지 클래스 주석에 남긴다
- [x] T012 게이트를 `penguin.quotes.stream.enabled` 하나로 두고 컨슈머에 `@ConditionalOnProperty`를
      건다. 기본값은 꺼짐이고 `application.yml`이 그 값을 갖는다. 게이트가 꺼지면 컨슈머 빈이 아예
      만들어지지 않아 **기동이 성공한다**(`FR-028`).
      ⚠️ **No-Op 대체 구현은 만들지 않았다.** `NoOpOrderPlacedProducer`가 필요했던 이유는 주문 경로가
      프로듀서를 **주입받아 부르기** 때문이다 — 빈이 없으면 주문이 기동하지 못한다. 전파 계층은 반대
      방향이라 **아무도 컨슈머를 부르지 않는다.** 없으면 그냥 값이 안 들어올 뿐이다. 구현 하나짜리
      인터페이스를 세우지 않는다(헌법 V)
- [x] T013 게이트 검증을 `backend/src/test/java/com/penguinmilk/backend/quote/stream/QuoteStreamGateTest.java`에
      쓴다 — 기본값·명시적 꺼짐·켜짐 세 경우와, 전파 계층 상태 두 개가 게이트와 무관하게 늘 있는 것.
      ⚠️ **전체 기동 통합 테스트 대신 `ApplicationContextRunner`로 좁혔다.** 검증 대상이 조건 하나인데
      전체 기동은 Postgres·Redis 컨테이너를 요구해 도커 없이는 아예 돌지 않고, 도커가 있어도 수십 초를
      쓴다. **"브로커 없이 기동한다"는 사실은 기존 통합 테스트 전부가 이미 브로커 없이 돌며 매일
      증명하고 있어**, 여기서는 그 사실의 근거인 조건만 고정한다 (`SC-008`, 헌법 추가 제약)

**Checkpoint**: 틱이 들어와 종목별 최신 값으로 모이고, 구독자 목록을 알 수 있다. 아직 내보낼 통로는 없다

---

## Phase 3: User Story 1 — 장중에 현재가가 원천 속도로 움직인다 (Priority: P1) 🎯 MVP

**Goal**: 종목 상세를 열어 둔 사용자의 화면 숫자가 체결이 일어나는 대로 바뀐다

**Independent Test**: 목 생성기로 종목 A에 초당 1건을 넣고 상세를 열어 둔다. 1초 안에 숫자가 따라
움직이는지, 종목 B로 옮기면 A가 더 이상 오지 않는지 확인한다. 자산 푸시 없이 완결된다

### Tests for User Story 1 ⚠️

> **먼저 쓰고, 실패하는 것을 확인한 뒤 구현한다**

- [x] T002 [P] [US1] 목 틱 생성기를 `ai/collector/mock_price.py`에 더한다 — `--rate N`(초당 건수)와
      `--all`(전 종목) 인자. 출력 형식은 `ai/common/kafka.py`의 기존 시세 메시지와 **완전히 같아야
      한다**(`FR-003`). 부하 측정(US4)에도 쓴다.
      ⚠️ **Phase 1에서 여기로 옮겼다**(2026-09-16). Phase 2는 틱 소스가 전혀 필요 없어 단위 테스트로
      전부 검증했고, 목 생성기가 실제로 필요해지는 자리는 **화면을 눈으로 확인하는 quickstart §1~§4와
      부하 측정**이다. 앞당겨 만들면 왜 필요한지 모르는 채로 인자를 정하게 된다
- [x] T014 [P] [US1] 틱 메시지 직렬화 테스트를 `backend/src/test/java/com/penguinmilk/backend/quote/stream/TickMessageContractTest.java`에
      쓴다 — 나가는 모양이 [contracts/README.md](./contracts/README.md) §①과 정확히 같다. 웹소켓은
      OpenAPI가 표현하지 못하므로 **이 테스트가 계약을 고정한다**
- [x] T015 [P] [US1] 연결 생명주기 테스트를 `backend/src/test/java/com/penguinmilk/backend/quote/stream/QuoteStreamHandlerTest.java`와 `QuoteStreamPublisherTest.java`에
      쓴다 — 구독 → 틱 수신 → 구독 변경(차이만 반영) → 연결 종료 시 장부 정리. **자격 없는 종목을
      구독해도 연결이 끊기지 않는다**(`FR-016`)

### Implementation for User Story 1

- [x] T016 [US1] 웹소켓 핸들러를 `backend/src/main/java/com/penguinmilk/backend/quote/stream/QuoteStreamHandler.java`에
      만든다 — `/api/quotes/stream`, 구독 메시지 수신. **연결 성립과 인증 확인을 다른 사건으로
      다룬다**(`FR-015`). 비로그인도 연결한다(`002 FR-027`)
- [x] T017 [US1] 컨플레이터 플러시를 구독자에게 내보내는 경로를 `QuoteStreamHandler`에 잇는다 —
      아무도 보지 않는 종목은 내보내지 않는다. 종목이 늘어도 **연결은 하나**(`FR-011`)
- [x] T018 [US1] 구독 자격 검사를 `QuoteStreamHandler`에 더한다 — **그 구독만 거부**하고 연결은
      유지한다(`FR-016`). 거부 메시지 모양은 contracts §① 참조
- [x] T019 [US1] 생존 확인을 `QuoteStreamHandler`에 더한다 — 주기적으로 확인 메시지를 보내고 제한
      시간 안에 답이 없으면 정리한다(`FR-017`). 주기와 시한은 설정값으로 둔다
- [x] T020 [US1] 수집기에 웹소켓 실시간 수집을 `ai/collector/price_kis.py`와 `ai/collector/kis_ws.py`에
      더했다 — 접속키 발급, 구독 등록, 수신 루프. 주기 조회는 그대로 남아 상한 초과 종목과 해외를 맡는다.
      ⚠️ **국내만 실시간이다.** 해외 채널이 열려 있는 것은 확인했지만(research R1) **프레임 배치를
      실측하지 못했다** — 미국장 시간에 한 번 받아 확인한 뒤에 올린다. 추측한 필드 위치로 가격을 읽으면
      조용히 틀린 숫자가 화면에 뜬다. 국내 프레임은 2026-09-17 09:09 KST 실서버에서 받아 확정했고
      그 프레임이 `tests/test_kis_realtime.py`의 픽스처다
- [x] T021 [US1] 수집기 재연결·재구독을 `ai/collector/price_kis.py`에 더한다 — 끊기면 스스로 다시
      붙고 **이전에 등록했던 종목을 다시 구독한다**(`FR-002`). 재시도 간격을 흩뜨린다
- [x] T022 [US1] 상한 초과 분기를 `ai/collector/price_kis.py`에 더한다 — **연결은 하나이고 국내·해외를
      함께 싣는다**(`FR-004a`). 거래량 상위 **41종목**만 실시간에 등록하고 **넘치는 일곱 종목은 주기
      조회로 떨어뜨리며**, 어느 종목이 어느 경로인지 로그와 지표로 드러낸다(`FR-004`).
      ⚠️ **시장별 세션 분리를 시도하지 않는다** — 앱키 하나가 세션 하나만 연다(T001 실측)

> ⚠️ **T015를 통합 테스트가 아니라 가짜 세션 단위 테스트로 썼다**(2026-09-16). `WebSocketSession`을
> 직접 만들어 넣으면 서버도 도커도 없이 연결 수명·구독 차이 반영·거부·정리를 전부 밟을 수 있고,
> **전송이 실패하는 상황까지 만들 수 있다**(실제 서버로는 재현이 까다롭다). 핸드셰이크와 프록시
> 경유는 T043의 quickstart 완주가 사람 눈으로 확인한다.

**Checkpoint**: US1이 독립적으로 동작한다. [quickstart.md](./quickstart.md) §1을 통과한다

---

## Phase 4: User Story 2 — 내 자산이 시세를 따라 움직인다 (Priority: P2)

**Goal**: 보유 종목 가격이 움직이면 헤더 총 평가자산과 평가손익이 따라 움직인다

**Independent Test**: 보유 종목이 있는 계정으로 헤더를 띄우고 그 종목에 틱을 넣는다. 1초 안에
총 평가자산이 바뀌는지, 보유하지 않은 종목에는 반응하지 않는지 확인한다

### Tests for User Story 2 ⚠️ — 돈 경로다

> **헌법 IX**: 돈 경로를 바꾸는 MR은 그 경로의 테스트를 포함한다. 없으면 머지 금지.
> **테스트를 구현보다 먼저 쓴다.**

- [x] T023 [P] [US2] **NF-01 일관성 통합 테스트**를 `backend/src/test/java/com/penguinmilk/backend/wallet/stream/AssetPushNf01IT.java`에
      썼다 — 푸시된 스냅샷을 `GET /api/wallet`의 반환과 **객체 전체로** 비교한다. 총 평가자산만
      맞추면 평가손익이나 환율이 어긋난 경우를 놓친다. **이 테스트 실패는 머지 차단**(`SC-010`, 헌법 IX)
      - 랭킹 점수와의 비교는 넣지 않았다. 자산 푸시는 랭킹을 읽지도 쓰지도 않으므로(`FR-010`) 이
        경로가 랭킹을 어긋나게 만들 수 없고, 지갑과 랭킹 사이는 007의 `Nf01FxConsistencyIT`가 이미
        막고 있다. 같은 단언을 두 곳에 두면 한쪽만 고쳐질 자리가 생긴다
      - **로컬에서 실행하지 못했다** — Testcontainers가 필요한데 이 컴퓨터에 Docker 데몬이 떠 있지
        않다. CI에서 확인한다
- [x] T024 [P] [US2] 재계산 대상 선별 단위 테스트를 `backend/src/test/java/com/penguinmilk/backend/wallet/stream/AssetPushServiceTest.java`에
      썼다 — 접속 중이면서 그 종목 보유자만 뽑힌다. 보유하지 않은 종목의 틱은 **아무 계산도
      일으키지 않는다**. 접속하지 않은 보유자는 제외된다(`FR-020`)
      - 파일 이름을 `AssetPushTargetTest`에서 바꿨다. T028의 컨플레이션까지 같은 클래스를 대상으로
        하므로 대상 선별만 가리키는 이름이 맞지 않는다
- [x] T025 [P] [US2] 자산 스냅샷 직렬화 테스트를 `backend/src/test/java/com/penguinmilk/backend/wallet/stream/AssetSnapshotContractTest.java`에
      썼다 — 나가는 모양이 contracts §②와 같고, **합계와 각 포지션이 한 스냅샷에서 나온다**(`FR-022`)
      - 값이 아니라 **타입이 하나인지**를 본다. SSE가 미는 것과 `GET /api/wallet`이 돌려주는 것이
        같은 타입이면 값이 갈릴 자리가 없다. 값 비교는 T023이 한다

### Implementation for User Story 2

- [x] T026 [US2] SSE 엔드포인트를 `backend/src/main/java/com/penguinmilk/backend/wallet/stream/AssetStreamController.java`에
      만들었다 — `GET /api/me/asset-stream`. **비로그인은 401**(`FR-018`). 죽은 연결을 정리한다.
      연결 직후 현재 스냅샷을 한 번 보내고(`FR-025`), `retry` 값을 매번 흩뜨린다(`FR-024`)
      - 지갑 조회는 `WalletService.myWalletId`로 옮겼다. 컨트롤러가 리포지토리를 직접 부르면
        헌법 VI를 어기고 `ConstitutionArchTest`가 잡는다
- [x] T027 [US2] 자산 푸시를 `backend/src/main/java/com/penguinmilk/backend/wallet/stream/AssetPushService.java`에
      만들었다 — 틱 → 대상 선별 → **기존 단일 산식 함수 호출** → 푸시. 산식을 다시 쓰지 않고
      (`FR-019`, `NF-01`) 랭킹 점수를 쓰지 않는다(`FR-010`)
      - 시세 플러시 루프에서는 **표시만 한다.** 거기서 지갑을 평가하면 그만큼 다음 시세가 밀린다
      - 대상 질의는 `PositionRepository.findWalletIdsHolding`로 **묶음당 한 번**이다
- [x] T028 [US2] 자산 컨플레이션을 `AssetPushService`에 더했다 — 지갑당 최신 스냅샷 하나를 모아
      주기로 내보낸다. 시세보다 성기다(`FR-021`)
      - 큐가 아니라 집합이다. 같은 지갑이 한 주기에 몇 번 지목되든 계산은 한 번이다
- [x] T029 [US2] 두 연결의 독립성을 `QuoteStreamPublisherTest`에서 확인한다 — 시세 구독자가 끊겨도
      자산 청취자는 그대로 받고, 자산 청취자가 터져도 시세 전파는 계속된다(`FR-023`)
      - `StreamIndependenceIT`를 새로 만들지 않았다. 두 전송이 갈라지는 자리가
        `QuoteStreamPublisher.flush()` 한 곳이라 그 단위 테스트에서 양방향을 다 볼 수 있고,
        컨테이너를 띄워야 확인되는 성질이 아니다

**Checkpoint**: US1·US2가 각각 독립적으로 동작한다. quickstart §2를 통과한다

---

## Phase 5: User Story 3 — 끊겨도 스스로 맞는 상태로 돌아온다 (Priority: P3)

**Goal**: 배포나 네트워크로 끊겨도 조작 없이 다시 붙고 끊긴 동안의 차이를 메운다

**Independent Test**: 백엔드를 재시작한다. 끊긴 표시가 뜨고, 살아나면 10초 안에 다시 붙고, 그 사이
바뀐 값이 반영되어 있는지 확인한다

> **재연결 시도 자체는 클라이언트가 한다.** 이 단계의 백엔드 몫은 **다시 붙은 뒤 상태를 맞춰 주는
> 것**과 **재접속이 몰리지 않게 흩뜨리는 것**이다

### Tests for User Story 3 ⚠️

- [ ] T030 [P] [US3] 복구 통합 테스트를 `backend/src/test/java/com/penguinmilk/backend/quote/stream/ReconnectRecoveryIT.java`에
      쓴다 — 재연결 직후 현재 상태를 한 번 받는다, 끊긴 동안 바뀐 값이 반영된다, 오래된 값이 최신을
      덮지 않는다(`FR-025`·`US3-6`)
- [ ] T031 [P] [US3] 인증 만료 처리 통합 테스트를 `backend/src/test/java/com/penguinmilk/backend/wallet/stream/AuthExpiryIT.java`에
      쓴다 — 만료된 세션의 재연결은 거부되고, **재시도를 유도하는 응답을 주지 않는다**(`FR-027`)

### Implementation for User Story 3

- [x] T032 [US3] 재연결 직후 스냅샷 송신을 `AssetStreamController`에 더했다 — 연결이 열리면 현재
      자산 상태를 한 번 보낸다(`FR-025`). **끊긴 구간을 재생하지 않는다** — 최신 값 하나면 충분하다
- [x] T033 [US3] 재접속 간격 안내를 `AssetStreamController`에 더했다 — `retry:` 값을 서버가 정하되
      **매번 다른 값을 내려 시각을 흩뜨린다**(`FR-024`·`SC-007`). 배포로 전원이 동시에 끊길 때
      한 시점에 몰리는 것을 막는다
      - T032와 함께 US2 구현(`S15P21E103-260`)에 들어갔다. 통로를 여는 코드가 한 곳이라 나눌 자리가
        없었다. 화면 쪽은 브라우저의 기본 재연결을 그대로 쓴다(`S15P21E103-266`)
- [x] T034 [US3] 동시 연결 상한을 `QuoteStreamHandler`와 `AssetStreamController`에 더했다 —
      넘으면 **가장 오래된 연결을 끊는다**(`FR-029`)
      - **인스턴스당과 사용자당을 함께 건다.** 앞만 두면 한 사람이 자리를 다 차지하고, 뒤만 두면
        사람이 늘 때 인스턴스가 무너진다. 시세는 비로그인도 보므로 주인을 알 수 없는 연결이 있고,
        그쪽은 인스턴스당 상한만 걸린다
      - **새 연결을 거부하지 않는다.** 거부하면 사용자가 지금 보고 있는 화면이 값을 못 받는다
      - 서버가 정책 위반 코드로 닫고 화면이 그 코드에는 다시 붙지 않는다. 그러지 않으면 끊고
        붙기가 끝없이 돈다
      - 순서를 시각이 아니라 **번호**로 매긴다. 배포 직후처럼 수십 개가 한꺼번에 붙으면 시각이
        같아져 아무나 끊긴다. 테스트를 쓰다가 실제로 이 증상을 만났다
      - ⚠️ 값은 잠정이다. 부하 측정이 소켓과 직렬화를 빼고 잰 것이라 배포 환경에서 다시 재야 한다

**Checkpoint**: quickstart §3을 통과한다

---

## Phase 6: User Story 4 — 부하에서 무너지지 않는다 (Priority: P4)

**Goal**: 동시 연결 100개·초당 200건에서 목표 지연을 지키고, 그 한계가 숫자로 남는다

**Independent Test**: 목 생성기로 초당 200건을 흘리고 연결 100개를 붙인 상태에서 반영 지연과 조회
p95를 잰다

### Implementation for User Story 4

- [x] T035 [P] [US4] 지표를 `backend/src/main/java/com/penguinmilk/backend/quote/stream/QuoteStreamMetrics.java`와
      `backend/src/main/java/com/penguinmilk/backend/wallet/stream/AssetStreamMetrics.java`에 노출했다 —
      연결 수, 버퍼 크기, 접힌 중간 값 수, 반영 지연, 자산 평가·전송 횟수 (`FR-030`)
      - 두 파일로 나눴다. 하나로 합치면 전파 계층이 지갑을 알게 되고, 그 방향의 의존이 한 번 생기면
        다음 사람이 그 길을 다시 쓴다
      - 시세 지표는 청취자다. 반영 지연은 내보내는 순간에 재야 의미가 있어, 전파 코드에 지표 호출을
        심는 대신 T023에서 낸 청취자 통로를 그대로 썼다
      - 게이지는 각 클래스가 들고 있는 값을 **읽기만** 한다. 여기서 또 세면 두 값이 갈릴 자리가 생긴다
      - ⚠️ **이름 하나를 바로잡았다.** `dropped`는 "컨플레이션으로 접힌 값"이 아니라 "순서가 뒤집혀
        거절한 값"이었다. 접힌 값은 아무도 세고 있지 않아 `supersededCount()`를 새로 만들었다. 둘을
        섞으면 "내 설계가 얼마나 줄였나"와 "원천이 얼마나 뒤섞여 오나"를 구분할 수 없다
      - 두 계수기를 `LongAdder`로 바꿨다. `volatile long`에 `++`는 원자적이지 않아 스레드가 둘 이상이면
        조용히 덜 세는데, 이 숫자로 설정값을 정할 것이라 덜 센 값을 쓰면 안 된다
- [x] T036 [US4] 부하 측정을 `backend/src/test/java/com/penguinmilk/backend/quote/stream/QuoteStreamLoadTest.java`로
      돌리고 결과를 `quickstart.md` §4에 기록했다 (`SC-005`·`SC-009`)
      - **한 지점이 아니라 유입을 올려 가며 쟀다.** 명세가 정한 초당 200건에서는 종목당 4.2건이라
        컨플레이션이 접을 것이 없다. 한 지점만 쟀으면 "잘 돈다"는 말밖에 못 했을 것이다
      - 같은 부하를 컨플레이션을 켜고 한 번, 끄고 한 번 흘려 비교했다. 2,000/s에서 88.0%,
        10,000/s에서 97.6% 줄었고, 두 부하가 **똑같이 48,000건**을 내보냈다
      - 연결 수도 100·500·2,000으로 올려 쟀다. 버퍼는 셋 다 48에서 멈췄다
      - ⚠️ **소켓과 직렬화는 빠져 있다.** 구독자에게 보내는 일이 여기서는 메서드 호출이다. 연결
        상한을 이 숫자로 정하면 안 되고, 그 사실을 문서에 적었다
      - 🔴 **측정이 결함을 찾았다.** 순서 판정이 기준 시각만 보는데 원천의 시각이 초 단위라, 같은 초에
        난 체결이 전부 "낡은 값"으로 거절되고 있었다. 장중에 활발한 종목은 그 초의 첫 체결 가격이
        굳는다. 값이 다르면 새 값으로 보도록 고쳤고 `TickOrderingTest`가 고정한다
- [x] T037 [US4] 측정 결과로 `FR-006`의 플러시 주기와 `SC-003`의 초당 상한, `FR-029`의 연결 상한을
      확정하고 `application.yml`에 근거와 함께 남겼다
      - `flush-interval-ms: 200` 유지. 지연 p95가 곧 주기이고(186ms) `SC-001`의 1초 대비 다섯 배 여유다
      - 초당 유입 상한은 두지 않는다. 원천이 빨라져도 나가는 양이 늘지 않는다
      - 연결 상한은 `SC-003`의 100을 그대로 둔다. 전파 계층은 2,000에서도 주기를 지켰으므로 상한을
        정하는 것이 이 계층이 아니고, 소켓 쪽은 아직 재지 않았다
      - `asset-interval-ms`는 잠정값으로 남긴다. 자산 경로는 DB를 타므로 이 하네스로 잴 수 없다
- [x] T038 [US4] 런타임 스레드 모델 비교는 **이 하네스로 할 수 없다는 것**을 `quickstart.md` §4에
      적었다 (`FR-031`)
      - 가상 스레드가 이득을 내는 것은 블로킹 I/O를 기다리는 동안인데, 전파 계층에는 기다리는 구간이
        없다. 팬아웃이 메서드 호출이라 스레드 모델을 바꿔도 같은 일을 같은 코어에서 한다
      - 의미 있는 비교는 소켓 쓰기가 들어간 뒤에 가능하다. 적용 여부는 `008`이 정한다(research R9)

**Checkpoint**: quickstart §4를 통과하고 감당 범위가 문서에 숫자로 남았다

---

## Phase 7: Polish & Cross-Cutting

- [x] T039 [P] `specs/007-pipeline/spec.md`의 `FR-001`을 정정했다 — 시세 둘을 원천의 실시간 채널로
      받는다는 사실과 41종목 상한을 적었다. **미국의 15분 지연 표기는 그대로 두었다**: 지연이 아니라
      전송만 바뀌었고, 지연된 값이 지연된 시각을 달고 실시간으로 온다
- [x] T040 [P] `specs/008-platform/spec.md`의 `FR-008`을 정정했다 — 5초 마이크로배치가 **랭킹 재계산
      소관**임을 분명히 하고, 현재가 전파가 별도 경로로 갈라졌으며 자산 푸시가 그 잡의 결과를 읽지도
      쓰지도 않는다는 것을 적었다(`FR-010`)
- [x] T041 [P] `specs/002-stock-page/contracts/README.md`에 한 문단을 덧붙였다 — `§2026-09-13`의
      "시세는 `useQuote()` 하나만 지난다"는 그대로 두고, 그 아래 전송이 상시 연결로 바뀐 것과
      `GET /api/quotes/{id}`의 쓰임이 주기 조회에서 스냅샷·폴백으로 옮겨 간 것만 적었다
- [x] T042 프론트 전송 구현까지 같은 담당이 수행했다 — 인계 대신 [handover.md](./handover.md)를
      팀 문서로 남긴다. 계약과 현재 상태, 남은 작업이 담당별로 들어 있다
      - 원래 계획은 계약만 넘기는 것이었다. 담당이 합쳐지면서 `S15P21E103-262`·`264`·`266`으로
        화면까지 직접 붙였고, 그 과정에서 화면 쪽 병합 규칙에 백엔드와 **같은 결함**이 있는 것을
        찾았다. 계약만 넘겼다면 인계받은 쪽이 그 자리에서 막혔을 것이다
- [ ] T043 [quickstart.md](./quickstart.md) §1~§5를 처음부터 끝까지 한 번 돌린다
      - ⚠️ **아직 못 돌렸다.** 브로커와 컨테이너가 필요한데 이 컴퓨터에 Docker 데몬이 없다.
        배포 환경에서 돌려야 한다
- [ ] T044 [quickstart.md](./quickstart.md) §6의 백필 무영향 확인을 돌린다 — 배포 뒤 백필 컨테이너
      생존, 진행 오프셋이 뒤로 가지 않음. **변경 목록에 `docker-compose.yml`의 브로커 정의와
      `seed/R__*.sql`이 없는지** MR 직전에 거른다
      - ⚠️ **아직 못 돌렸다.** pm 서버에서 확인해야 한다. 지금까지의 MR에는 그 두 파일이 한 번도
        들어가지 않았다

- [x] T045 배포 배선을 맞췄다 — nginx가 두 통로를 상시 연결로 통과시키고, 수집기를 실시간으로
      켤 수 있게 했다 (`S15P21E103-270`)
      - **nginx의 `/api/`로는 둘 다 동작하지 않았다.** 업스트림에 HTTP/1.0을 쓰고 있어 웹소켓
        핸드셰이크가 성립하지 않고, 버퍼링이 켜져 있어 SSE가 뭉쳐서 나가며, 읽기 시한 60초에
        조용한 연결이 끊긴다. 코드가 다 들어간 뒤에도 **화면에서는 아무것도 달라지지 않았을**
        자리였다
      - 상시 연결인 두 경로만 정규식 location으로 따로 받는다. `/api/` 전체에 걸면 평범한 조회
        응답까지 버퍼링이 꺼진다
      - 수집기의 `--realtime`은 환경변수로 가른다. 실시간으로 받는 종목은 주기 조회 목록에서
        빠지므로, 웹소켓이 오래 죽어 있으면 그 종목들은 값이 아예 오지 않는다. 되돌릴 수 있어야 한다

### 남은 작업

- [ ] T030 [US3] 복구 통합 테스트 — 재연결 직후 스냅샷, 끊긴 동안의 변화 반영, 오래된 값이 최신을
      덮지 않음. Testcontainers가 필요하다
- [ ] T031 [US3] 인증 만료 처리 통합 테스트 — 만료 세션의 재연결 거부
- [ ] 연결 상한의 **값**을 배포 환경에서 확정한다 — 상한 자체는 걸었지만(T034) 기본값은 잠정이다.
      부하 측정이 소켓과 직렬화를 빼고 잰 값이라 실제 한계를 말하지 못한다
- [ ] 해외 실시간 전환 — 미국 장중(한국 시각 22:30~05:00)에 `HDFSCNT0` 프레임을 한 번 받아 필드
      위치를 확인한 뒤 켠다. 국내와 같은 코드를 타고 지연 값이 `asOf`에 그대로 담긴다

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: 선행 없음. **T001이 0순위**이되 막혀도 T002로 뒤집어 진행한다
- **Phase 2 (Foundational)**: Phase 1 완료 후. **모든 사용자 스토리를 막는다**
- **Phase 3~6 (Stories)**: Phase 2 완료 후. 우선순위 순서로 진행
- **Phase 7 (Polish)**: 원하는 스토리가 끝난 뒤

### Story Dependencies

- **US1 (P1)**: Phase 2 후 바로. 다른 스토리에 의존하지 않는다 — **MVP**
- **US2 (P2)**: Phase 2 후 바로 가능하지만 **틱이 흘러야 눈으로 확인된다.** US1과 병행하되 검증은
  US1 뒤에 한다. 전파 계층을 공유하므로 새 팬아웃을 만들지 않는다
- **US3 (P3)**: US1·US2의 연결이 있어야 끊을 것이 생긴다
- **US4 (P4)**: US1·US2가 있어야 부하를 걸 대상이 생긴다

### Within Each Story

- 테스트를 먼저 쓰고 **실패하는 것을 확인한 뒤** 구현한다
- 장부·컨플레이터(상태) → 소비자(입력) → 핸들러(출력) 순서
- **T023(NF-01)은 US2의 어떤 구현보다 먼저다** — 헌법 IX

### Parallel Opportunities

- T002~T005 전부 병렬 (다른 파일, 서로 의존 없음)
- T006~T008 전부 병렬 (단위 테스트 셋)
- T014·T015 병렬 · T023~T025 병렬 · T030·T031 병렬
- T039~T041 병렬 (서로 다른 스펙 문서)
- **US1의 백엔드(T016~T019)와 수집기(T020~T022)는 다른 언어·다른 파일이라 병렬 가능하다**

---

## Parallel Example: Phase 2

```bash
# 단위 테스트 셋을 함께 쓴다 (전부 다른 파일)
Task: "기준 시각 판정 테스트 — TickOrderingTest.java"
Task: "컨플레이션 테스트 — QuoteConflatorTest.java"
Task: "구독 장부 테스트 — QuoteSubscriptionsTest.java"
```

## Parallel Example: User Story 1

```bash
# 백엔드와 수집기를 나눠 진행한다
Task: "웹소켓 핸들러 — QuoteStreamHandler.java"        (T016~T019)
Task: "수집기 실시간 전환 — price_kis.py"              (T020~T022)
```

---

## Implementation Strategy

### MVP First (US1만)

1. Phase 1 Setup — **T001이 막히면 T002로 뒤집고 계속 간다**
2. Phase 2 Foundational — 전파 계층. 여기가 학습량이 가장 크다
3. Phase 3 US1 — 시세 웹소켓
4. **멈추고 검증**: quickstart §1
5. 여기까지가 MVP다. 시세가 실시간으로 흐른다

### Incremental Delivery

1. Setup + Foundational → 틱이 모인다
2. US1 → **시세가 실시간이다** (MVP, 시연 가능)
3. US2 → 자산이 따라 움직인다
4. US3 → 끊겨도 돌아온다
5. US4 → 한계를 숫자로 안다

### 위험과 대응

| 위험 | 대응 |
| --- | --- |
| ~~T001에서 원천이 막힌다~~ | **해소됨 (2026-09-15)** — 국내·해외 채널 모두 열려 있다 |
| **앱키 하나에 세션 하나뿐이다** | pm 수집기가 연결을 쥐면 **로컬에서 붙을 수 없다**(`ALREADY IN USE appkey`). T020·T021은 **목 틱 생성기로 개발**하고, 실원천 확인이 필요할 때만 pm 수집기를 잠시 내린다. 그래서 T002가 편의가 아니라 **전제**다 |
| **48종목이 상한 41을 넘는다** | T022의 분기가 필수다. 일곱 종목은 주기 조회로 남는다. 동적 등록은 **만들지 않는다**(헌법 V) |
| 구독 상한이 계정당이다 | T022의 분기가 발동한다. 동적 등록은 **만들지 않는다**(헌법 V) |
| 백필이 도는 중이다 | T004·T044가 막는다. 브로커 정의와 seed를 건드리지 않는다 |
| **`price_kis.py`를 009가 함께 쓴다** | 2026-09-15에 009의 휴장일 조회(`fetch_kr_holidays`)가 같은 파일에 들어왔다. **T020 착수 직전에 이 파일의 dev 상태를 다시 본다** — 지금은 추가뿐이라 겹치지 않지만 009가 계속 건드리는 중이다 |
| 상수를 먼저 정하고 싶어진다 | T037까지 미룬다. 측정 전 상수는 근거 없는 상수다 |

---

## Notes

- `[P]` = 다른 파일, 선행 없음
- 커밋은 태스크 하나 또는 논리 묶음마다. **`spec.md`·`plan.md` 변경은 코드 MR에 섞지 않는다**(헌법 I)
- 메시지 채널을 가리킬 때는 도메인 `토픽`과 구분해 항상 풀어쓴다(헌법 VIII)
- **T023(NF-01)이 이 목록에서 가장 중요한 테스트다** — 자산 푸시가 새 계산 경로를 만들지 않았음을
  이것이 지킨다
