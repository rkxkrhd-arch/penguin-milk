# Quickstart: 펭귄밀크 기반 기능 (001-foundation)

**Date**: 2026-08-28 | **Plan**: [plan.md](plan.md) | **Spec**: [spec.md](spec.md)

001이 끝났다는 것을 증명하는 실행 가이드. 헌법 IX — UI는 스토리별 수동 시나리오로 테스트를 대체할 수 있고, 돈 경로(환율 게이트·총 평가자산·시드·탈퇴)는 자동 테스트가 있어야 한다. 구현 코드는 여기 없다 — `tasks.md`와 구현 단계가 다룬다.

## 0. 준비

| 항목 | 명령·값 |
| --- | --- |
| 기동 | `docker compose --profile core up` (`.env` 없이 기본값으로 뜬다 — README). seed가 함께 적용된다(`SPRING_PROFILES_ACTIVE=core,seed`) |
| 확인 | `http://localhost/` 프론트 · `http://localhost/health` → `{"status":"UP"}` |
| 구글 OAuth | 실제 로그인 시나리오(US1·US4·US5)에는 `.env`의 `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI`가 필요. 없으면 seed 사용자로 세션 쿠키를 직접 심는 개발용 엔드포인트는 두지 않는다 — 대신 아래 §3 자동 테스트가 인증을 우회해 검증한다 |
| 목 데이터 | 종목 48 · 일봉 90일 · 토픽 ~30 · 키워드(자모·별칭·공출현) · 재무 · 사용자 3(`penguin1`·`penguin2`·`penguin3`, penguin1은 미국 종목 보유) · `fx_rate` 1행 · `market_calendar` 1년 |
| 스키마 | 빈 DB에서 Flyway `V1__baseline.sql`(= `schema.sql`)이 처음부터 돈다 — `-9` 완료 조건 |
| 계약 | `contracts/openapi.yaml`. 프론트 타입: `npx openapi-typescript specs/001-foundation/contracts/openapi.yaml -o frontend/src/api/schema.d.ts`. 백엔드 없이 프론트만: `npx @stoplight/prism-cli mock specs/001-foundation/contracts/openapi.yaml`(`:4010`) |

## 1. 수동 시나리오 (US1~US6)

각 시나리오는 spec.md의 Acceptance Scenarios 번호와 대응한다. **기대 결과가 하나라도 다르면 그 US는 미완료.**

### US1 — 첫 로그인과 지갑 지급

| # | 행동 | 기대 |
| --- | --- | --- |
| 1 | 로그아웃 상태에서 헤더 `로그인` → 구글 계정(처음 쓰는 것) 선택 | 닉네임 입력 화면. URL로 `/wallet`·`/ranking` 직접 진입 시도 → 닉네임 화면으로 되돌아옴(AS-1) |
| 2 | 닉네임에 `penguin1`(seed에 있음) 입력 | 300ms 안에 `사용 중` 안내, 제출 버튼 비활성. `PENGUIN1`도 같음 — 대소문자 무시(AS-2, FR-004) |
| 3 | `한글abc12` 입력 | 통과. `a`(1자)·`가나다라마바사아자차카타파`(13자)·`펭 귄`(공백)·`펭귄!` → 형식 안내 + 비활성(FR-004 규칙) |
| 4 | 유효 닉네임 제출 | 헤더에 `₩10,000,000` 총자산·현금. DB: `users` 1행 + `wallet(kind='live', cash_krw=10000000)` 1행, 같은 트랜잭션(AS-3, FR-024) |
| 5 | 로그아웃 → 같은 구글 계정으로 재로그인 | 닉네임 화면 없이 바로 진입, 잔고 그대로(AS-4). `wallet` 행 수 변화 없음 |
| 6 | `GET /api/auth/me`·`GET /api/wallet` 응답 JSON 검사 | `email`·`name`·`picture` 키 없음(AS-5, SC-005) |

### US2 — 어디서나 같은 환율

| # | 행동 | 기대 |
| --- | --- | --- |
| 1 | `penguin1`(미국 종목 보유)로 지갑 화면과 랭킹 화면을 같은 시각에 열기 | 두 화면의 총 평가자산이 **원 단위까지 같다**(AS-1) — §3 NF-01 자동 테스트가 같은 것을 증명 |
| 2 | 미국 종목 상세(002 목 화면이어도) · 랭킹 화면 | `오늘의 기준환율 ₩1,3xx.xx · 고시 HH:MM` 표시(AS-2, FR-015) |
| 3 | Redis에서 `DEL fx:usdkrw` 후 `fx_rate` 테이블을 비우고(또는 007 수집기 중단 상태로) 재조회 | `fx:usdkrw:last`의 값이 쓰이고 `⚠ 환율 정보가 지연되고 있습니다` 표시, **매매 버튼은 활성**(AS-3, FR-019). 표시 자리는 기준환율 라벨 옆과 환산된 금액 옆이며, **좌측 레일에는 표시하지 않는다**(2026-09-04 오너 결정) |
| 4 | 시스템 날짜를 토요일로 두고(또는 `market_calendar`에서 오늘을 비거래일로) 환율 조회 | 금요일 고시값 + 금요일 시각 표시, **stale 아님**(AS-4, FR-020, R-04) |
| 5 | 환율 갱신 직후 1시간 안에 지갑·랭킹·종목 화면 순회 | 세 곳의 `fx.rate`·`asOf`가 같다(AS-5, FR-018) |
| 6 | (초기 상태 재현) `fx_rate` 비움 + `DEL fx:usdkrw fx:usdkrw:last` | `GET /api/fx/usdkrw` → 503 `FX_UNAVAILABLE`. 미국 종목 원화 표시 `환율 정보 없음`, 미국 매매 버튼 비활성, 국내 종목은 정상(clarify Q4). seed 복원 후 정상 |

### US3 — 전역 셸

| # | 행동 | 기대 |
| --- | --- | --- |
| 1 | 로그인 후 아무 화면 | 헤더: `뉴스 / 주식` 탭, 총 평가자산(원화, 손익 부호 emerald/pink), `🏆` 랭킹 버튼. 자산 클릭 → 지갑(AS-1). 모드 토글 없음(FR-010) |
| 2 | 로그아웃 후 아무 화면 | 자산 자리에 `로그인` 버튼(AS-2) |
| 3 | 화면 하단 | 면책 문구 "※ 본 서비스는 투자 조언이 아닌 데이터 기반 뉴스·재무 학습 및 모의 투자 훈련 목적입니다. 실제 투자와는 무관합니다." 고정(AS-3, FR-013) |
| 4 | 미국 종목 화면 | 현재가 근처 `15분 지연` 배지(AS-4, FR-016). 국내 종목 화면에는 없음 |
| 5 | 랭킹 화면 | "모의 투자 성적이며 실제 수익과 무관합니다" 추가 표시(AS-5, FR-014) |
| 6 | 화면 진입 → 헤더 자산·기준환율 표시까지 | 1초 이내(SC-009) — 브라우저 Network 탭 `GET /api/wallet` p95 |

### US4 — 로그인 없이 체험, 필요할 때 로그인 유도

| # | 행동 | 기대 |
| --- | --- | --- |
| 1 | 로그아웃 상태로 뉴스·주식 페이지 | 내용이 보인다(AS-1, FR-006). `GET /api/companies` 등 `security: []` 엔드포인트 200 |
| 2 | 매수 버튼 · 지갑 · 랭킹 · 포트폴리오 · 라이벌 중 하나 클릭 | 로그인 유도 다이얼로그, 배경 화면 유지(AS-2). API는 401 `UNAUTHENTICATED` |
| 3 | 다이얼로그에서 로그인 완료 | 원래 시도하던 화면·위치로 복귀(AS-3, `returnTo`) |
| 4 | 로그아웃 상태로 `/wallet` URL 직접 진입 | 로그인 유도 다이얼로그, 배경은 뉴스 페이지(Edge Case) |

### US5 — 로그아웃과 탈퇴

| # | 행동 | 기대 |
| --- | --- | --- |
| 1 | 두 브라우저(A·B)로 같은 계정 로그인 → A에서 로그아웃 | A는 비로그인·`로그인` 버튼, **B는 유지**(AS-1, Edge Case "두 기기") |
| 2 | `penguin2`가 `penguin3`을 라이벌 등록(004 API 또는 seed) → `penguin3` 탈퇴(확인 단계 통과) | `penguin3`의 `users`·`wallet`·`position`·`orders`·`ranking_snapshot` 0행, `ranking:live`에 없음, `penguin2`의 라이벌 목록에서 사라지고 수가 1 감소(AS-2, FR-009, SC-006) |
| 3 | 탈퇴 버튼 클릭 직후 | "되돌릴 수 없음" 확인 단계가 먼저(AS-3) |
| 4 | 탈퇴한 구글 계정으로 다시 로그인 | 닉네임 화면부터, 확정 시 시드 ₩10,000,000 재지급 — 새 계정(clarify Q2) |


### US6 — 화면 안내 (둘러보기)

**이 스토리는 자동 테스트를 두지 않는다.** 헌법 IX가 돈 경로에만 테스트를 요구하고 UI는 이
표로 대체할 수 있게 해 두었다. 오버레이는 좌표를 재고 프레임을 세는 층이라 jsdom에서 재현하는
비용이 얻는 것보다 크다 — 대신 아래를 **빠뜨리지 않고** 도는 것이 이 스토리의 검증이다.

| # | 행동 | 기대 |
| --- | --- | --- |
| 1 | 로그아웃 상태로 `/news` 진입 | **묻는 자리**가 열리고 좌측 레일 아래쪽의 `화면 안내`가 강조됨. 버튼이 `나중에`·`둘러보기`이고 **진행 표시가 없음**(AS-1, FR-043a) |
| 1a | 그 상태에서 `둘러보기` 클릭 | `1 / 6`으로 넘어가고 나라 목록이 강조됨 — 묻는 자리는 여섯에 세지 않는다(FR-043a) |
| 1b | 묻는 자리가 뜬 채로 **지구본에서 나라를 먼저 고름** | 안내가 따라서 `2 / 6`으로 넘어감 — 이미 토픽을 보러 간 사람을 물음으로 붙들지 않는다(FR-043a) |
| 2 | 로그아웃 상태로 랜딩 `/` 진입 | **딤이 뜨지 않음.** 첫 칸 CTA로 `/news`에 들어서는 순간 묻는 자리가 그려짐(AS-1a, 010 FR-019) |
| 3 | 2번을 한 뒤 `/news`를 **새 탭에서 직접** 열기 | 묻는 자리가 그려짐. 랜딩에서 기다리기만 한 것은 "봤다"로 세지 않는다(FR-043) |
| 4 | `건너뛰기`로 닫고 **새로고침** | 다시 열리지 않음. DevTools → Session Storage에 `tour:offered` 있음(AS-1) |
| 5 | 닫은 뒤 좌측 레일의 `화면 안내`(640px 미만은 하단 탭 바) | 1단계부터 다시 열림 — 직접 누른 사람에게는 **묻는 자리를 건너뛴다**(FR-043a). 로그인 상태와 무관(FR-043) |
| 6 | 우측 열 동그라미에 마우스를 올림 · `Tab`으로 포커스 | **둘 다** `화면 안내`가 뜸 — 호버만 되면 키보드 사용자는 뜻을 모른다 |
| 7 | 브라우저를 완전히 닫고 다시 열어 `/news` | 한 번 더 열림 — 기억은 세션 안에만 둔다(헌법 V) |
| 8 | 1→6단계를 `다음`만 눌러 통과 | 나라 · 브리핑 · 영향 종목 · 참고 지표 · 주문 패널 · 내 순위 줄을 차례로 가리키고, `시작하기`에서 `/news`로 돌아옴(AS-5) |
| 9 | 강조된 자리를 **직접** 눌러 다음 화면으로 감 | 안내가 시키지 않았어도 그 단계로 넘어감. 도중에 딴 데로 가면 아무것도 그리지 않고, 돌아오면 다시 그림(AS-2·3, FR-038) |
| 10 | **창을 1024px 미만으로** 줄이고 5단계까지 진행 | 우측 주문 패널이 없어도 **하단 주문 바**가 강조됨(FR-042). 대비책이 없으면 딤도 말풍선도 없이 멈춘다 |
| 11 | 4·5단계에서 휠 · 터치 · 방향키 | 화면이 흐르지 않음. `건너뛰기`·`다음`·`Escape` 셋만 화면을 바꿈(AS-4, SC-014) |
| 12 | 4단계에서 참고 지표의 `ⓘ`를 누름 | 툴팁이 딤 **위로** 뜸 — 말풍선이 시킨 것을 말풍선이 가리지 않는다(FR-036a) |
| 13 | 안내가 켜진 동안 본문 링크 클릭 · 텍스트 선택 | 막히지 않음. 말풍선만 포인터를 받는다(SC-014, FR-037) |
| 14 | OS 움직임 줄이기를 켜고 안내를 진행 | 등장·퇴장·화면 미끄러짐 없이 최종 상태로 바로 보임. **남는 강조 상자가 없음**(FR-044) |
| 15 | 여섯 장의 문구를 읽음 | 각 장이 **자기가 가리키는 것**을 말함. `확인율`은 6단계에 한 번만 나온다 — **뜻은 랜딩 ④ 판단 칸이 말한다**(010 US4). 안내가 정의를 다시 적으면 조작 안내여야 할 자리가 설명문이 된다 |
| 16 | 2단계에서 **오늘 토픽이 0건인 나라**를 고름 | 패널이 `토픽 0건`으로 열리고 **닫히지 않음.** 말풍선이 `2 / 6`으로 남고 빛은 **패널에 그대로**(FR-042a) |
| 17 | 그 상태의 말풍선을 읽음 | 제목이 `이 나라는 오늘 뉴스가 없어요`, 주 버튼이 `다른 나라 보기`. **`다음`이 사라지지 않음** |
| 18 | `다른 나라 보기` 클릭 | 뉴스가 있는 나라로 옮겨 가고 **단계는 그대로 `2 / 6`.** 카드가 생기면 문구와 버튼이 평소로 돌아옴 |
| 19 | 이어서 `다음` 클릭 | `3 / 6`으로 넘어감 — 0건을 거쳐도 여섯 단계를 끝까지 통과함(SC-013) |

> 16~19번은 로컬에서 만들기 쉽다. 어느 나라의 오늘 토픽을 지우면 된다 — `seed` 파일은 건드리지
> 않는다(고치면 체크섬이 달라져 `TRUNCATE`가 다시 돈다). 되돌릴 때는 `seed/R__004_topics.sql`을
> 손으로 한 번 돌린다.

⚠️ **알려진 빈 자리**: 영향 종목이 없는 토픽을 열면 3단계가 그려지지 않는다(FR-042의 대비책
미정). 목 데이터로는 37건 중 26건이 그렇다. 8번을 돌 때 종목이 붙은 토픽을 골라야 여섯 장을
모두 볼 수 있다.

> 되돌리기: 콘솔에서 `sessionStorage.removeItem("tour:offered")`. 또는 새 탭을 연다.
## 2. 에러 형식 · 관측 (FR-028 ④ · FR-029 · Clarifications)

| # | 행동 | 기대 |
| --- | --- | --- |
| 1 | `GET /api/users/nickname-available?nickname=a` | 400 `{code: VALIDATION, message, retryable: false, requestId, details}`. 응답 헤더 `X-Request-Id` = 본문 `requestId` |
| 2 | 로그아웃 상태 `GET /api/wallet` | 401 `UNAUTHENTICATED`, 같은 `Error` 형식(필터·EntryPoint 경로도 출구가 하나) |
| 3 | Redis 중단 후 `GET /api/quotes/{id}` | 503 `QUOTE_UNAVAILABLE`/`UPSTREAM_UNAVAILABLE`, `retryable: true`. 화면은 그 카드만 `일시적으로 불러올 수 없습니다 · 다시 시도`, 나머지 정상(FR-029) |
| 4 | 강제 예외(테스트 전용 엔드포인트 없음 — §3 단위 테스트로 대체) | 500 `INTERNAL`, 응답에 스택·원인 없음, 서버 로그에 `requestId`로 ERROR 1건 |
| 5 | `curl http://localhost/health` · 컨테이너 안에서 `curl backend:8080/prometheus` | 200 / 메트릭 텍스트(`http_server_requests_seconds`, `fx_cache_hit_total`). **호스트에서 `http://localhost/prometheus`는 404**(nginx 미프록시) |
| 6 | 백엔드 로그 한 줄 | JSON, `requestId`·`userId`(내부 ID)·`method`·`path`·`status`·`ms`. 닉네임·이메일 없음 |

## 3. 자동 테스트 (돈 경로 · 헌법 IX)

```bash
cd backend
./gradlew test                     # 단위 + 통합(Testcontainers: postgres:16 · redis:7 자동 기동, Docker 필요)
./gradlew test --tests '*Nf01*'    # NF-01만
./gradlew verifySchemaSync         # V1__baseline.sql == specs/001-foundation/schema.sql (SHA-256)
./gradlew test --tests '*OpenApiDiff*'   # /v3/api-docs ↔ contracts/openapi.yaml
```

| 테스트 | 증명하는 것 | 스펙 |
| --- | --- | --- |
| `Nf01FxConsistencyIT` | 환율 고정 → 지갑 총 평가자산 == 랭킹 점수(원 단위). **실패 시 머지 차단**(008 FR-016) | FR-023 · SC-002 |
| `FxGateTest` | 캐시 히트 / miss→DB / DB 없음→last(stale) / 전부 없음→`FxUnavailable`. 주말 stale=false | FR-017~020 · SC-003 |
| `AssetValuationTest` | 현금 + Σ(수량×현재가×환율), 합산 후 1회 반올림, 국내 환율 1 | FR-026 |
| `SeedGrantIT` | 닉네임 확정 = users + wallet(live, 10,000,000) 한 트랜잭션. 유니크 위반 → 409 `NICKNAME_TAKEN` | FR-003·004·024 · SC-001 |
| `WithdrawCascadeIT` | 탈퇴 → 귀속 데이터 0행 + ZREM + 역방향 라이벌 삭제 + 세션 전부 무효 | FR-009 · SC-006 |
| `GlobalExceptionHandlerTest` · `FilterExceptionBridgeTest` | CustomError·검증 실패·유니크 위반·미상 예외·필터 예외·EntryPoint가 전부 같은 `Error` 형식, `INTERNAL`에 스택 없음 | FR-028 ④ · FR-029 |
| `ConstitutionArchTest` (ArchUnit) | `fx:` Redis·`fx_rate` 접근은 `fx` 패키지만 · `@Repository` 밖 쿼리 금지 | 헌법 III · VI · SC-004 |
| `JamoTest` | `contracts/jamo-decomposition.md` 테스트 벡터 전부 | 006 FR-002 ① |
| `OpenApiDiffTest` | 구현이 계약을 벗어나지 않음 | FR-028 |

프론트: `npm test`는 셸 컴포넌트(Header 로그인/비로그인 분기, StaleFxBadge) 최소. 나머지 UI는 §1 수동.

## 4. 완료 판정

- §1 다섯 시나리오 전부 기대와 일치 · §2 여섯 항목 일치 · §3 전 테스트 녹색
- `-9` 완료 조건: `docker compose --profile core up` → 프론트에 목 종목 목록 · 빈 DB에서 마이그레이션 완주
- 그 뒤 001 스토리 이슈 `-17`~`-21`이 Ready(런북 §7-1)
