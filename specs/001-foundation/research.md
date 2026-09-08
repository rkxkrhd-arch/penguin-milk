# Research: 펭귄밀크 기반 기능 (001-foundation)

**Date**: 2026-08-28 | **Plan**: [plan.md](plan.md) | **Spec**: [spec.md](spec.md)

Phase 0 산출물. Technical Context의 미확정 항목과 설계 결정을 **결정 / 근거 / 기각 대안** 형식으로 적는다. 스펙(무엇)은 건드리지 않고 구현 방식(어떻게)만 정한다. 근거 문서는 Cushion `penguin-milk`.

---

## R-01. 인증 — Spring Security OAuth2 Client 위임

**Decision**: 구글 OAuth2는 `spring-boot-starter-oauth2-client`에 위임한다. 로그인 시작은 Spring 표준 경로 `GET /oauth2/authorization/google?returnTo=`, 성공 핸들러가 `google_sub`로 `users`를 조회해 (a) 없으면 세션에 `pendingGoogleSub`만 두고 닉네임 화면으로, (b) 있으면 `returnTo`로 보낸다. `users` 행은 닉네임 확정(`POST /api/users/me/nickname`) 시점에만 생긴다(clarify Q1).

**Rationale**: 헌법 VII "라이브러리에 위임, 직접 구현 금지"(FR-002). 구글 프로필의 이메일·이름·사진은 `OAuth2User` 속성으로 들어오지만 **저장하지 않고 `sub`만 꺼낸다** — `OAuth2UserService`를 커스텀해 속성 필터링. `arch/api.md §3-1`이 이 경로를 이미 계약으로 고정.

**Alternatives considered**: 직접 OIDC 구현(헌법 VII 위반) · NextAuth를 프론트에 두고 백엔드는 JWT 검증(세션 두 곳, 탈퇴 시 무효화 복잡) — 기각.

## R-02. 세션 — Spring Session Data Redis, 쿠키 `SESSION`, 7일

**Decision**: 서버 세션을 Redis `session:{sessionId}` Hash에 저장(`arch/infra.md §5`, TTL 7d). 쿠키 이름 `SESSION`, `HttpOnly`·`SameSite=Lax`. 다기기 동시 로그인 허용, 로그아웃은 해당 세션만 삭제(Edge Case "두 기기").

**Rationale**: blue/green 두 backend 인스턴스가 세션을 공유해야 전환 중 로그인이 안 끊긴다(008 FR-014). 탈퇴 시 그 사용자의 세션을 전부 지워야 하는데 Redis면 `FindByIndexNameSessionRepository`로 principal 기준 일괄 삭제가 된다. spec Assumptions "세션 유지·갱신은 위임 구현 기본값" — Spring Session 기본값(sliding expiration) 그대로.

**Alternatives considered**: JWT 무상태(탈퇴·로그아웃 즉시 무효화 불가, 헌법 VII 탈퇴 연쇄와 충돌) · 컨테이너 로컬 세션(blue/green 전환에 끊김) — 기각.

## R-03. 환율 게이트 — Redis 2단 + `fx_rate` 테이블, 서빙 경로 외부 호출 없음

**Decision**: `FxGate.getUsdKrwRate(Instant at = null)` 하나.
```
GET fx:usdkrw            (TTL 3600)         hit  → {rate, asOf, stale=false}
miss → SELECT rate, as_of FROM fx_rate ORDER BY as_of DESC LIMIT 1
        있음 → SET fx:usdkrw EX 3600 + SET fx:usdkrw:last → 반환 (stale은 R-04로 판정)
        없음 → GET fx:usdkrw:last  있음 → stale=true 반환
                                   없음 → FxUnavailable → 503 FX_UNAVAILABLE (미국 매매 차단, clarify Q4)
```
수출입은행 API 호출은 **007 수집기**가 하고 `fx_rate`에 적재한다. 백엔드 서빙 경로는 외부 API를 부르지 않는다.

**Rationale**: spec Assumptions "원천 수집은 007, 이 스펙은 조회·재사용·폴백·표시". `arch/infra.md §5`의 흐름(캐시 miss → API 호출)에서 API 호출 주체를 수집기로 옮긴 것 — 일 1,000회 한도와 원천 장애를 서빙에서 격리(`arch/architecture.md §5` 분리 후보 "스트림 수집기"). `fx_rate` 테이블이 이력을 가져 2차 `getUsdKrwRate(at)`(헌법 VI)이 그대로 구현된다. Redis `fx:usdkrw:last`는 TTL 없음 — DB까지 죽어도 마지막 값을 낸다. 히트율은 Micrometer 카운터로 노출(008 FR-018 "환율 캐시 히트율").

**Alternatives considered**: 백엔드가 직접 API 호출(원천 장애가 서빙 지연으로, 인스턴스 2개가 각자 호출 → 한도 낭비) · Redis 없이 DB만(1ms 목표 미달, 헌법 III의 "같은 값" 보장은 되지만 성능 목표 위반) — 기각.

## R-04. stale 판정 — 나이가 아니라 "직전 영업일 고시인가"

**Decision**: `stale = as_of < 기대 고시 시각`, 기대 고시 시각 = `market_calendar(KR)` 기준 **가장 최근 거래일의 11:00 KST**(오늘이 거래일이고 지금이 11:00 이후면 오늘, 아니면 직전 거래일). 주말·공휴일에는 직전 영업일 고시가 기대값이므로 stale이 아니다(FR-020 "별도 안내 없음").

**Rationale**: "36시간 지나면 stale" 같은 나이 기준은 연휴에 오탐(금요일 고시를 월요일 아침에 쓰면 정상인데 stale로 표시). 원천이 영업일 11시 1회 고시라 기대 시각이 계산 가능하다. `market_calendar`는 001 엔티티이고 007이 채우며 seed에 1년치가 들어간다.

**Alternatives considered**: 고정 나이 임계(연휴 오탐) · 수집기가 stale 플래그를 써 줌(수집기 장애 = 플래그도 안 갱신, 자기 참조) — 기각. `data-model.md`도 "stale은 컬럼이 아니다 — 읽는 시점에 판정"으로 같은 결정.

## R-05. 총 평가자산 — `AssetValuationService` 단일 함수

**Decision**: `valuate(walletId) → {totalAssetKrw, cashKrw, stockKrw, pnlKrw, priceEffectKrw, fxEffectKrw, fx}`. 헤더(`/api/auth/me` 뒤의 `/api/wallet`)·지갑 화면·랭킹 점수 재계산(004·007 FR-023)이 **전부 이 함수**를 부른다. 환율은 함수 안에서 `FxGate` 한 번 호출해 모든 포지션에 같은 값 적용. 현재가는 `QuoteService`(Redis `price:{mkt}:{code}`, 원천 장애 시 마지막 값).

**Rationale**: FR-026 "헤더·지갑·랭킹이 같은 정의", FR-023/NF-01 "원 단위까지 일치". 같은 함수·같은 환율 스냅샷이면 일치가 구조적으로 보장된다. 원 단위 정수는 `BIGINT`(data-model §1) — 포지션별 `round(qty × price × rate)`가 아니라 **합산 후 1회 반올림**으로 정의해 랭킹 배치와 온라인 계산이 같은 식을 쓰게 한다(`Money` 규약).

**Alternatives considered**: 화면별 계산(NF-01 깨짐) · 랭킹은 Redis ZSET 점수를 그대로 쓰고 지갑은 온라인 계산(환율 갱신 타이밍 차이로 어긋남) — 기각. 랭킹 ZSET 갱신은 004/007이 이 함수를 호출해 넣는다.

## R-06. 에러 처리 — `CustomError` 단일 예외 + 전역 핸들러 단일 출구

**Decision**:
- `CustomError extends RuntimeException { ErrorCode code; String userMessage; boolean retryable; Map details }`. `ErrorCode`는 `openapi.yaml` `Error.code` enum과 1:1(계약 테스트가 대조).
- `GlobalExceptionHandler(@RestControllerAdvice)`가 **유일한 출구**: `CustomError` → 그대로, `MethodArgumentNotValidException`·`ConstraintViolationException` → `VALIDATION`(400, `details` 필드별), `DataIntegrityViolationException`(닉네임 유니크) → `NICKNAME_TAKEN`(409) — **경계에서의 변환**, 그 외 전부 → `INTERNAL`(500) + `ERROR` 로그(requestId, 스택). 응답에 스택·원인 문구 없음.
- 필터 계층(`RequestIdFilter` 등)에서 난 예외는 `FilterExceptionBridge`가 `HandlerExceptionResolver.resolveException(req, res, null, ex)`로 위임 → 같은 핸들러·같은 `ErrorResponse`.
- Spring Security: `AuthenticationEntryPoint` → `CustomError(UNAUTHENTICATED, 401)` → resolver. `AccessDeniedHandler` → 닉네임 미확정이면 `NICKNAME_REQUIRED`(403), 그 외 403.
- **서비스·컨트롤러에서 try/catch 금지.** 알려진 실패는 `throw new CustomError(...)`, 나머지는 던진다.
- `ErrorResponse { code, message, retryable, requestId, timestamp, details? }` — `requestId`는 `X-Request-Id` 응답 헤더와 같다.

**Rationale**: FR-028 ④ "에러 응답 형식(사용자 안내 문구 포함)"과 FR-029 "실패한 카드만 안내"는 출구가 하나여야 프론트가 `code`·`retryable`만 보고 동작한다. 오너 결정(2026-08-28). 헌법 VII — 메시지·로그에 PII 없음은 "애초에 PII를 컨텍스트에 안 싣는" 것으로 지킨다(MDC에 내부 `userId`만).

**Alternatives considered**: 도메인별 예외 계층 + 핸들러 여러 개(형식 드리프트) · 필터에서 직접 JSON 쓰기(핸들러와 이중화) · 예외마다 HTTP 상태를 컨트롤러에서 결정(출구 분산) — 기각.

## R-07. 에러 코드 정합 — `UNAUTHENTICATED` 채택, `INTERNAL` 추가

**Decision**: 기존 `openapi.yaml`(S15P21E103-97)의 코드 이름을 따른다 — 로그인 필요는 **`UNAUTHENTICATED`**(초안의 `AUTH_REQUIRED` 대신). `INTERNAL`(500)이 없어 추가. `Error` 스키마에 `requestId`(필수)·`timestamp`(선택) 추가. Cushion `arch/api.md §2-4·§4`를 같은 MR 시점에 동기화.

**Rationale**: 계약이 이미 dev에 머지돼 002~006이 참조 중. 이름 하나 바꾸는 것보다 따르는 게 싸다. `INTERNAL`이 없으면 전역 핸들러의 폴백 코드가 계약 밖이 된다.

**Alternatives considered**: `AUTH_REQUIRED`로 개명(전 스펙 파급) · 500은 코드 없이 빈 본문(FR-028 ④ 위반) — 기각.

## R-08. 닉네임 실시간 중복 검사

**Decision**: `GET /api/users/nickname-available?nickname=` — 서버는 정규식 검사(`^[가-힣A-Za-z0-9]{2,12}$`) 후 `SELECT 1 FROM users WHERE lower(nickname) = lower(?)`(`ux_users_nickname_ci` 인덱스). 프론트는 입력 후 **300ms 디바운스**, 응답 전엔 제출 버튼 비활성. 확정 `POST /api/users/me/nickname`은 **재검사 없이 INSERT** → 유니크 위반은 `NICKNAME_TAKEN`(409)로 변환(R-06 경계 변환). 계정 생성 + live 지갑 생성 + 시드 입금은 **한 트랜잭션**.

> 2026-09-08 정정: 정규식이 `^[가-힣A-Za-z0-9_]{2,16}$`로 바뀌었습니다. MVP 경품 이벤트 형식인 `[지역]_[반]_[이름]`이 밑줄을 쓰기 때문이며, 근거는 spec.md FR-004에 있습니다. 이 절의 나머지 결정(디바운스, 재검사 없는 INSERT, 유니크 위반 변환)은 그대로 유효합니다.

**Rationale**: FR-004 "입력 중 검사 + 제출 시 재검사" — 제출 시 재검사를 SELECT로 하면 그 사이 경합이 남는다(Edge Case "제출 순간 선점"). DB 유니크 제약이 최종 심판. 대소문자 무시는 `lower()` 함수 인덱스로 DB가 보장(data-model §3-1).

**Alternatives considered**: 프론트만 검사(FR-004 위반) · 닉네임 예약 테이블(헌법 V, 불필요한 테이블) — 기각.

## R-09. 마이그레이션 — Flyway V1 = `schema.sql` 바이트 동일

**Decision**: `backend/src/main/resources/db/migration/V1__baseline.sql`은 `specs/001-foundation/schema.sql`의 **복사본**이고, Gradle `verifySchemaSync` 태스크가 두 파일의 SHA-256을 비교해 다르면 빌드 실패(`check`에 연결). 이후 변경은 `V2__…`부터, 앞뒤 호환(008 FR-015). 확장 `pg_trgm`은 V1 첫 줄(`CREATE EXTENSION IF NOT EXISTS`).

**Rationale**: `data-model.md` "DDL 원본은 schema.sql, Flyway V1로 그대로 들어간다". 컨테이너 안에서 `specs/`를 볼 수 없으니 복사본이 필요하고, 드리프트는 빌드가 잡는다. 헌법 V — 새 테이블은 001 spec → data-model → schema.sql → V_n 순서.

**Alternatives considered**: Flyway `filesystem:` 로케이션으로 `specs/` 직접 참조(컨테이너 이미지에 없음) · Hibernate `ddl-auto`(스키마 진실이 코드로 이동, 헌법 I 위반) — 기각.

## R-10. 목 seed — Flyway repeatable(`R__`) + `seed` 프로파일

**Decision**: `seed/*.sql`을 compose `core`에서 backend 컨테이너에 마운트하고 `SPRING_PROFILES_ACTIVE=core,seed`일 때만 `spring.flyway.locations`에 `filesystem:/seed`를 추가. `R__` 스크립트는 `TRUNCATE … CASCADE` 후 INSERT라 몇 번 돌아도 같은 상태(멱등). Redis 값(`price:*`, `fx:usdkrw:last`)은 seed 후 `SeedRunner`(ApplicationRunner, `seed` 프로파일)가 DB에서 읽어 SET. 데이터 범위: 종목 48, 일봉 90일, 토픽 ~30건(5개국) + 키워드(`term_jamo` 채움)·별칭·공출현·일별, 재무 스냅샷·`metric_help` 7행, 사용자 3 + 포지션·주문, `fx_rate` 1행, `market_calendar` 1년.

**Rationale**: 008 FR-005 "목 데이터 적재로 core 기동 직후 화면이 비지 않게", `-9` 완료 조건 "프론트에서 목 종목 목록이 보인다", 002·005·006 Assumptions "007 전에는 목 데이터로". 006이 자모·별칭·공출현을 목으로 갖는 것이 `S15P21E103-95` 의존 사항. 운영 프로파일에는 `seed`가 없으므로 실데이터를 덮어쓸 위험이 없다.

**Alternatives considered**: `docker-entrypoint-initdb.d`(DB 컨테이너 최초 1회만, 재적재 불편) · 백엔드 JSON 픽스처 + 시작 시 INSERT(SQL 두 벌 관리) — 기각.

## R-11. 자모 분해 — 006(Java)·007(Python) 공용 계약

**Decision**: 규칙을 `contracts/jamo-decomposition.md`에 고정한다 — 한글 음절(U+AC00~U+D7A3)을 초성 19·중성 21·종성 28 표로 분해해 **종성 없음은 생략**, 그 외 문자는 그대로, 결과는 공백 없이 이어 붙인다. `keyword.term_jamo`는 **007 적재가 채우고**, 006은 검색어를 같은 규칙으로 분해해 `idx_keyword_jamo_trgm`으로 비교한다. 두 구현은 같은 테스트 벡터(계약 문서의 표)를 통과해야 한다.

**Rationale**: 006 FR-002 ① "한글 유사 매칭은 자모 단위" — 저장 쪽과 조회 쪽이 다른 분해를 쓰면 매칭이 조용히 깨진다. Java와 Python이 각자 구현하되 계약 하나를 공유하는 게 라이브러리 의존 없이 가장 싸다. 컬럼·인덱스는 schema.sql에 이미 있음.

**Alternatives considered**: DB 함수(PL/pgSQL)로 분해해 양쪽이 DB에 위임(검색어 분해마다 DB 왕복, 배치 적재 시 함수 호출 비용) · 유니코드 NFD 정규화 사용(한글 음절 NFD는 초·중·종 분해가 되지만 종성 결합 자모 처리가 라이브러리마다 달라 벡터 불일치 위험) — 기각.

## R-12. 관측 노출 — Actuator 같은 포트, nginx가 경계

**Decision**: `management.endpoints.web.base-path=/`, `exposure.include=health,prometheus`. `/health`는 nginx가 프록시(008 FR-014 Blue-Green 게이트), `/prometheus`는 nginx가 **프록시하지 않아** compose 네트워크 안에서만 Prometheus가 긁는다(008 FR-018). `RequestIdFilter`가 `X-Request-Id`를 받거나 생성해 MDC·응답 헤더·`ErrorResponse.requestId`에 넣는다. 요청 로그는 JSON 한 줄(`ts, level, requestId, userId?, method, path, status, ms`) — `logback-spring.xml`. Micrometer 태그: `uri`(템플릿), `status`, `outcome`; 커스텀 카운터 `fx_cache_hit_total{result=hit|miss|last}`.

**Rationale**: clarify 기록 "노출은 001 골격, 수집·대시보드는 008". 관리 포트를 따로 두면 `/health`가 8080에서 사라져 nginx 헬스체크가 깨진다. 헌법 VII — 로그에 닉네임·이메일 없음, `userId`만.

**Alternatives considered**: `management.server.port=8081`(health 위치 이동으로 008 계약 변경) · 접근 로그를 nginx에만(requestId·userId 연결 불가) — 기각.

## R-13. CSRF — 쿠키 토큰 + 헤더 되돌림

**Decision**: 세션 쿠키 인증이므로 상태 변경 요청(POST/PUT/DELETE — 닉네임 확정·탈퇴·로그아웃·주문·라이벌)은 CSRF 보호를 켠다. `CookieCsrfTokenRepository.withHttpOnlyFalse()` + `XorCsrfTokenRequestAttributeHandler`(Spring Security 6 기본 권장). 서버가 `XSRF-TOKEN` 쿠키를 내리고, 프론트 `client.ts`가 그 값을 `X-XSRF-TOKEN` 헤더로 되돌린다. `GET`·`/health`·`/v3/api-docs/**`·OAuth2 콜백은 제외.

**Rationale**: 같은 오리진(nginx 뒤 `/api`)이지만 세션 쿠키 하나로 인증하는 구조라 CSRF가 가능하다. 토큰을 쿠키로 내리면 blue/green 인스턴스 간 공유 문제가 없고(세션 저장 불필요), 프론트는 헤더 한 줄이다.

**Alternatives considered**: CSRF 비활성 + `SameSite=Strict`만(구형 브라우저·서브도메인 배포 시 무방비) · 세션 저장 `HttpSessionCsrfTokenRepository`(Redis 세션에 토큰 저장 — 동작은 하지만 쿠키 방식보다 프론트 초기 요청이 하나 더 필요) — 기각.

---

## Technical Context 미확정 항목 → 해결

| 항목 | 해결 |
| --- | --- |
| Frontend 메이저 버전 | Next.js 15 · React 19 · TypeScript 5 · Tailwind CSS 4로 고정(008 결정을 001이 핀). 패치 핀은 008 FR-003 |
| Backend 메이저 버전 | Java 21 · Spring Boot 3.3.x(스캐폴드 3.3.4 유지). 3.4+ 승격은 별도 chore |
| 세션 저장소 | Redis (R-02) |
| 환율 API 호출 주체 | 007 수집기 (R-03) |
| 목 데이터 적재 방식 | Flyway R__ + seed 프로파일 (R-10) |
| 자모 분해 저장 위치·규칙 | `keyword.term_jamo`, 007 적재, 계약 문서 (R-11) |

## 이 plan이 열어 두는 것 (다른 스펙·후속)

- 랭킹 ZSET 갱신 주기(틱 vs 배치) — 004/007, `arch/infra.md §13`
- `POST /api/orders` 중복 재도착 200 vs 409 — 003 오너 ★ (`arch/api.md` 남은 결정)
- Spring Boot 3.3 → 3.4/3.5 승격 시점 — 008 이미지 핀 작업과 함께
