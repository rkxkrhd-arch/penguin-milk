# 004-ranking 계약

> **004의 HTTP 표면은 `specs/001-foundation/contracts/openapi.yaml`에 이미 정의돼 있다.** 여기에 복제하면 진실이 둘이 된다(헌법 I). 이 문서는 ① 004가 구현하는 operation 목록 ② 001 계약에 요청하는 정합 ③ 계약 검사 방법만 적는다.
> HTTP 밖의 내부 계약(Redis 키·잡·컷인 저장)은 [internal.md](./internal.md).

## 1. 004가 구현하는 operation (001 `openapi.yaml`, 태그 `ranking`·`orders`)

| method · path | 스키마 | `x-fr` | 004 코드 |
| --- | --- | --- | --- |
| `GET /api/ranking?tab=all\|rivals&cursor=&limit=` | `Ranking` | 004 FR-001~004, FR-012; 001 FR-014·015 | `ranking.RankingController` |
| `GET /api/ranking/search?q=` | `UserSearch` | 004 FR-010·011 | `ranking.RankingController` |
| `GET /api/ranking/suggest?q=` | `UserSuggest` | 004 FR-010·011 | 〃 |
| `POST /api/rivals` `{userId}` → `201 {rivalCount}` / `404` / `409 RIVAL_LIMIT·RIVAL_SELF` | — | 004 FR-010·011 | `ranking.RivalController` |
| `DELETE /api/rivals/{userId}` → `204` / `404` | — | 004 FR-011 | 〃 |
| `GET /api/users/{userId\|me}/portfolio` | `Portfolio` | 004 FR-014·015·016·022 | `ranking.PortfolioController` |
| `GET /api/users/me/orders?page=` | `{items: MyOrder[], page, hasMore}` | 004 FR-019·020 (003은 `saw` 저장만) | `scoring.MyOrdersController` |

관련 스키마: `Ranking` · `RankingRow` · `UserSearch` · `UserSuggest` · `Portfolio`(`holdings[]`·`scorecard`·`cutIn`) · `MyOrder`(`t1`) · `UserRef` · `CompanyRef` · `FxRate` · `Money` · `Error` — 전부 001 `components/schemas`. `GET /api/ranking` 하나만 `security: []`(비로그인 200 — FR-005 개정 2026-09-08)이고 나머지는 `cookieAuth` 필수 → 비로그인 401 `UNAUTHENTICATED`. 001 `OpenApiDiffTest`는 이 목록을 "004 소유"로 제외해 두었다.

> `security: []`가 순위표 하나에만 붙는다는 사실을 두 곳이 함께 지킨다 — `PublicPathContractTest`(계약이 공개라 한 경로가 실제로 열려 있는가)와 `SecurityConfigIT.rankingSearchStaysLoginOnly`(그 개방이 `/api/ranking/**`로 새지 않았는가).

### 응답 의미 — 계약 description을 그대로 구현한다

- `Ranking.items` = 커서가 가리키는 자리부터 `limit`행(기본 30·상한 50). `rank`는 **전체 순위 그대로**이고 페이지 안에서 다시 매기지 않는다. `nextCursor`가 `null`이면 마지막 페이지다 — 커서는 불투명한 문자열이고 화면이 만들거나 해석하지 않는다(FR-002 개정 2026-09-21, research R-16).
- `Ranking.me`는 **어느 페이지를 읽어도 함께 온다.** 화면이 목록 밖에 고정해 그려 100등의 자기 행도 늘 보이게 한다(SC-001) — 2026-09-21 이전의 `around`·`···`를 대신한다. 라이벌 탭에서도 내 행이며 순위는 재계산된 것이다.
- `limit`이 1~50 밖이거나 `cursor` 형식이 깨졌으면 `400 VALIDATION`. 커서가 가리키던 사람이 사라졌어도 **400이 아니다** — 그 정렬 키 뒤의 첫 행부터 이어 준다.
- `Ranking.me`는 **거의 항상 채워진다** — 가입 커밋 후 등재 + 읽기 시점 자가 복구(research R-01). `null`은 자가 복구까지 실패한 때뿐이다(현재가·환율 조회 불가). 신규 가입자도 시드 금액으로 목록에 들어간다(spec Edge Cases).
- `RankingRow.checkRatePct` `null` = 주문 0건 → 화면 `—`. 30 미만은 흐리게(화면). 정렬에는 동점일 때만 관여(FR-001).
- `RankingRow.isRival`은 **viewer 기준**. 내 행은 `isMe: true, isRival: false`.
- `Portfolio.holdings[]`에 수량·평단·손익 분해 필드가 **없다**(FR-015). `scorecard`·`cutIn`은 본인만, 타인은 `null`.
- `Portfolio.cutIn.key`는 003 `CutInRule.imageKey()` 값 중 `PORTFOLIO_VIEW` 것(`sold_too_early`·`genius`·`hodl`·`watching`).
- `MyOrder.t1.status` `pending` → 화면 `채점 대기`, `scored`면 `closeLocal`·`returnPct`(% 단위) 채움.
- `UserSearch.items[]`는 `RankingRow`와 **같은 행**이다 — 순위·자산·수익률·확인율은 전체 랭킹의 값 그대로이고 결과 안에서 다시 매기지 않는다. 상위 20명까지만 주고 `total`이 그보다 크면 화면이 좁히라고 안내한다. 검색어는 다듬은 뒤 2~16자, 아니면 `400 VALIDATION`.
- `UserSuggest.items[]`는 `UserRef`(id·닉네임)뿐이다 — 입력 중에 나가는 요청이라 순위·자산을 계산하지 않는다. `users`를 보므로 순위표에 아직 오르지 않은 사람도 제안에 나오고, 그를 골라 검색하면 잠시 0건일 수 있다(등재 직전).
- `POST /api/rivals` 재등록은 **상태 변경 없이 201** + 현재 `rivalCount`(research R-07). 자기 자신 → `409 RIVAL_SELF`, 21번째 → `409 RIVAL_LIMIT`, 대상 없음 → `404`.

### 에러 코드 — 새로 만들지 않는다 (001 `ErrorCode` 재사용)

`RIVAL_LIMIT`(409) · `RIVAL_SELF`(409) · `NOT_FOUND`(404) · `UNAUTHENTICATED`(401) · `NICKNAME_REQUIRED`(403) · `VALIDATION`(400) · `QUOTE_UNAVAILABLE`/`FX_UNAVAILABLE`(503, `retryable`) — 전부 존재. `throw new CustomError(ErrorCode.X)`.

## 2. 001 계약에 요청하는 정합 (001 계약 docs MR — 004 코드 MR과 분리)

> **순서 (2026-09-02 analyze O1)**: ②는 **US1 착수 전에** 머지되어야 한다. `Ranking.fx`가 지금은 required 비널인데 004 구현은 환율 성공값이 없을 때 `null`을 내린다. 계약을 먼저 고치지 않으면 서버가 자기 계약을 어기고, `pnpm gen:api`가 만든 비널 타입 때문에 프런트가 `fx.rate`에서 깨진다. `RankingContractTest`는 최상위 속성 **이름**만 비교하므로 이걸 잡아 주지 못한다. ①·③·④는 비차단이지만 같은 MR로 묶는다.

### ① `POST /api/rivals` 409 description에서 "이미 등록됨" 삭제

현재:

```yaml
        '409':
          description: "`RIVAL_LIMIT`(20명) · `RIVAL_SELF` · 이미 등록됨"
```

`Error.code` enum에 "이미 등록됨"에 대응하는 값이 없다. 004는 재등록을 **멱등 201**로 처리한다(R-07). 제안:

```yaml
        '201':
          description: 등록됨. 이미 등록된 상대면 상태 변경 없이 같은 응답(멱등)
        '409':
          description: "`RIVAL_LIMIT`(20명) · `RIVAL_SELF`"
```

**거절 시 대안**: `ErrorCode`에 `RIVAL_EXISTS` 추가 + 프론트 처리 — 001·004 코드 둘 다 늘어난다.

### ② `Ranking.fx`를 nullable로

`Ranking`은 `fx: FxRate` **required**다. 환율 성공값이 한 번도 없으면(001 FR-019, clarify Q4) `FxGate`가 `FX_UNAVAILABLE`을 던지고, 그대로 두면 **국내 종목만 보유한 사용자들의 랭킹도 503**이 된다. `Wallet.fx`는 같은 이유로 이미 nullable로 정정됐다(`d912955`). 제안:

```yaml
        fx:
          description: 환율 게이트 값. 성공값이 한 번도 없으면 null → 화면은 `환율 정보 없음`(001 FR-019). stale은 null이 아니다 — 값 + ⚠
          oneOf:
            - $ref: '#/components/schemas/FxRate'
            - type: 'null'
```

004 `RankingService`는 `FxUnavailableException`을 이 한 곳에서 잡아 `fx: null`로 내린다. **거절 시**: 503으로 전파 — 헤더 환율 하나 때문에 순위표가 통째로 `RetryCard`가 된다(FR-029 "그 카드만"과 어긋남).

### ③ (선택) `GET /api/ranking`·`GET /api/users/{userId}/portfolio`에 `503` 선언

포트폴리오는 `valuate()`가 현재가를 못 읽으면 `QUOTE_UNAVAILABLE`(503, retryable)을 낸다 — 002가 `GET /api/companies/{id}`에 대해 같은 요청(002 contracts/README §2-2 ④)을 했다. 계약에 `'503': { $ref: '#/components/responses/Unavailable' }`를 선언하면 프론트가 `RetryCard`로 처리하는 근거가 계약에 남는다. springdoc 생성 문서는 선언 응답만 담으므로 `ContractDocs` 검사는 선언 여부와 무관하게 통과한다 — **비차단**.

### ④ `Ranking.me` description에 null 조건 명시 *(2026-09-02 analyze U2)*

현재 `me`는 `oneOf [RankingRow, null]`인데 언제 `null`인지가 어디에도 없다. 004는 가입 커밋 후 등재 + 읽기 시점 자가 복구로 이 값을 거의 항상 채운다(research R-01). 한 줄만 더하면 프런트가 빈 상태를 언제 그려야 하는지 안다.

```yaml
        me:
          description: >
            내 행. 신규 가입자도 시드 금액으로 포함된다(가입 커밋 후 등재 + 읽기 시점 자가 복구).
            null은 현재가·환율을 읽지 못해 자가 복구까지 실패한 경우뿐이다 — 목록은 정상 응답한다.
          oneOf: [ { $ref: '#/components/schemas/RankingRow' }, { type: 'null' } ]
```

스키마 구조는 그대로라 `ContractDocs` 대조에 영향이 없다. **비차단**.

## 3. 계약 검사

`backend/src/test/java/com/penguinmilk/backend/ranking/RankingContractTest.java` — 002 `CompanyContractTest`와 같은 방식: `ContractDocs.loadContract()` ↔ `/v3/api-docs`, 위 5 operation에 `assertMatchesContract`. 응답 상태 ⊆ 계약, 200 스키마 최상위 속성 이름 일치. 어긋나면 머지 차단.

## 4. 목 서버 · 타입

```
npx @stoplight/prism-cli mock specs/001-foundation/contracts/openapi.yaml    # localhost:4010
cd frontend && pnpm gen:api                                                  # src/api/schema.d.ts 재생성 (계약 정정 머지 후)
```

프론트는 `paths["/api/ranking"]["get"]["responses"]["200"]…` 타입만 쓴다(`frontend/AGENTS.md §0`). 손으로 쓴 응답 인터페이스 금지.
