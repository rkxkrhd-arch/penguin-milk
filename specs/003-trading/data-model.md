# Phase 1 Data Model: 003-trading (rev2)

> **스키마 변경 0.** 003은 새 엔티티·새 테이블·새 컬럼·새 Flyway 버전을 만들지 않는다.
> `backend/src/main/resources/db/migration/V1__baseline.sql`(= `specs/001-foundation/schema.sql`, 커밋 `0f0cba0`, Flyway V1, `verifySchemaSync`가 SHA 대조)이 003이 읽고 쓰는 **모든 컬럼을 이미 보유**한다.
> 이 문서는 (1) 001 엔티티에 003이 additive하게 더하는 쓰기 경로 코드 (2) `orders` INSERT·`position` upsert·`wallet.cash_krw` 증감 규칙 (3) 저장하지 않는 파생 값 — 을 정한다.
> 관련: `spec.md` FR-005·013·014·025·026, `research.md` R-03·R-04·R-07·R-08·R-16, `constitution.md III·V·VI`.

## 0. 003이 건드리는 테이블 — 전부 `V1__baseline.sql`에 존재

| 테이블 | 003의 관계 | 스키마 변경 | 근거 컬럼 (이미 있음) |
| --- | --- | --- | --- |
| `orders` | **INSERT (체결마다 1행)** | 없음 | `client_order_id UUID UK NOT NULL`, `fee_krw BIGINT NOT NULL DEFAULT 0`, `tax_krw BIGINT NOT NULL DEFAULT 0`, `amount_krw`, `fx_rate NUMERIC(12,4) NOT NULL CHECK (>0)`, `saw_news/chart/volume/fin BOOLEAN NOT NULL`, `saw_news_topic_ids BIGINT[]`(V3, NULL 허용 — 그 이전 주문), `metric_per/metric_pbr NUMERIC(12,4)` · `metric_recorded BOOLEAN NOT NULL DEFAULT false`(V5 — 체결 시점 지표), `side TEXT CHECK (buy|sell)`, `scored_* (004가 채움)` |
| `wallet` | `cash_krw` 증감 | 없음 | `cash_krw BIGINT NOT NULL CHECK (cash_krw >= 0)`, `kind`, `run_id` |
| `position` | upsert / 전량 매도 시 삭제 | 없음 | `qty INTEGER CHECK (qty > 0)` (전량 매도 = 행 삭제), `avg_price_local NUMERIC(18,4)`, `avg_fx_rate NUMERIC(12,4)`, PK `(wallet_id, company_id)` |
| `company` | 읽기 (market·currency·code) | 없음 | — |
| `fx_rate` | **직접 접근 안 함** — `FxGate` 경유 | 없음 | (헌법 III, ArchUnit `fxTableAccessOnlyInFxPackage`) |
| `market_calendar` | 읽기 (개폐 판정, `MarketCalendarRepository` 경유) | 없음 | `is_trading_day`, `open_at`, `close_at` |
| `daily_price` | 읽기 (컷인 ② 판정, `DailyPriceRepository` 경유) | 없음 | `close_local`, `trade_date` |

**새 테이블·Kafka 토픽·이벤트 없음**(헌법 V). 컷인 조건→이미지, 수수료율·세율, 시장 정보 3줄은 상수([contracts/constants.md](./contracts/constants.md)).

> rev1은 `orders.client_order_id`·`fee_krw`·`tax_krw`를 "001 정정 대상"으로 봤다. **이미 스키마에 있다** — 001이 `schema.sql` 주석 "003·004 컬럼 추가"로 흡수 완료. 001 `spec.md` Key Entities **산문**만 `client_order_id`만 언급하고 `fee_krw`/`tax_krw` 이름이 빠져 있다 → 001 docs MR 한 줄(선택, 003 비차단).

## 1. 001 엔티티 확장 — additive 코드 (스키마 무관)

`backend.wallet` 패키지의 001 소유 파일에 003이 추가하는 것. **★ 001 오너 리뷰**. `arch/data-model.md`·`schema.sql`은 건드리지 않는다.

### 1-1. `Order` (현재 `@Immutable` 읽기 매핑)

- 정적 팩토리 추가: `Order.record(Long userId, Long walletId, Long companyId, String side, int qty, BigDecimal priceLocal, BigDecimal fxRate, long amountKrw, long feeKrw, long taxKrw, boolean sawNews, boolean sawChart, boolean sawVolume, boolean sawFin, List<Long> sawNewsTopicIds, UUID clientOrderId)`.
- `@Immutable`은 Hibernate에서 **UPDATE만 막고 INSERT는 허용**한다 — 체결 1행 삽입에 문제 없음. `scored_*`·`executed_at`은 004/DB default.
- 게터 추가: `getTaxKrw()`는 이미 있음. `getSide()`, `getSawNews()` 등 필요분.

### 1-2. `Wallet` (현재 세터 없음)

- `void applyBuy(long settleKrw)` — `this.cashKrw -= settleKrw`. 호출 전 `settleKrw <= cashKrw` 검증(FR-006), 위반 시 `CustomError(INSUFFICIENT_CASH)`.
- `void applySell(long settleKrw)` — `this.cashKrw += settleKrw`.
- `cash_krw`는 `@Column(nullable=false)` — dirty checking으로 UPDATE. `CHECK (cash_krw >= 0)`가 최후 방어선.

### 1-3. `Position` (upsert 헬퍼)

- `static Position open(long walletId, long companyId, int qty, BigDecimal priceLocal, BigDecimal fxRate)` — 신규 매수.
- `void addBuy(int qty, BigDecimal priceLocal, BigDecimal fxRate)` — 수량 가중 평균 재계산 (§2).
- `void reduce(int qty)` — 매도. `this.qty -= qty`. 평단·평균 환율 불변. `qty == 0`이면 호출부가 `delete`.

### 1-4. 리포지토리 쿼리 추가

| 리포지토리 (001) | 추가 메서드 |
| --- | --- |
| `WalletRepository` | `@Lock(PESSIMISTIC_WRITE) Optional<Wallet> findForUpdateByUserIdAndKind(Long userId, String kind)` |
| `OrderRepository` | `Optional<Order> findByClientOrderId(UUID clientOrderId)` · `List<Order> findByUserIdOrderByExecutedAtDesc(Long userId, Pageable)` (성적표) |
| `PositionRepository` | `Optional<Position> findByWalletIdAndCompanyId(Long walletId, Long companyId)` |
| `MarketCalendarRepository` | `Optional<MarketCalendar> findByMarketAndCalDate(String market, LocalDate date)` · `Optional<MarketCalendar> findFirstByMarketAndCalDateGreaterThanEqualAndTradingDayTrueOrderByCalDateAsc(String market, LocalDate date)` |

### 1-5. `AssetValuationService` 완성 (★ 001 오너 — 001 T054 계획분)

현재 `record Valuation(long totalAssetKrw, long cashKrw, long stockKrw, FxQuote fx)` →

```
record Valuation(
    long totalAssetKrw, long cashKrw, long stockKrw,
    long pnlKrw, double pnlPct,
    long priceEffectKrw, long fxEffectKrw,
    double cashRatioPct,
    FxQuote fx, OffsetDateTime asOf,
    List<PositionValuation> positions)

record PositionValuation(
    long companyId, String market, String name, String industry,
    int qty, BigDecimal avgPriceLocal, BigDecimal avgFxRate,
    BigDecimal currentPriceLocal,
    long valuationKrw, long pnlKrw, double pnlPct,
    long priceEffectKrw, long fxEffectKrw, double weightPct)
```

- 손익 분해식은 §4. 환율은 함수 안에서 `FxGate` 1회(모든 포지션 같은 값), 합산 후 1회 반올림(001 규약).
- `GET /api/wallet`(신규 `WalletController`) + 004 랭킹 점수 재계산 + 007 FR-023이 **같은 함수** 호출(NF-01).

## 2. `position` 갱신 규칙 (FR-014, R-08)

| 상황 | 처리 |
| --- | --- |
| 매수 (신규) | `Position.open(...)`. `avg_price_local` = 체결가, `avg_fx_rate` = 체결 환율(국내 1) |
| 매수 (추가) | `addBuy`: `qty += 체결 qty`. `avg_price_local` = `(old_qty·old_avg + buy_qty·price) / (old_qty + buy_qty)`. `avg_fx_rate` = 같은 수량 가중. **위탁수수료 미포함** |
| 매도 (일부) | `reduce`: `qty -= 체결 qty`. 평단·평균 환율 **불변** |
| 매도 (전량) | `positionRepository.delete(position)` (`qty > 0` CHECK). 재매수 시 새 기준으로 다시 누적 |

`avg_price_local NUMERIC(18,4)` · `avg_fx_rate NUMERIC(12,4)` — 소수 유지, 표시만 반올림. 매입원가 = `avg_price_local × qty × avg_fx_rate`.

## 3. `orders` INSERT · `wallet.cash_krw` 증감 (FR-025, R-04)

체결 1건 = `orders` 1행 INSERT (`Order.record(...)`):

| 컬럼 | 값 |
| --- | --- |
| `client_order_id` | preview가 발급한 UUID |
| `side` | `buy` / `sell` |
| `qty` | 정수 (스테퍼 하한 1) |
| `price_local` | 확정 시점 현재가 (`QuoteService`) |
| `fx_rate` | 미국: 확정 시점 `FxGate.getUsdKrwRate().rate` / 국내: `1` |
| `amount_krw` | 국내 `price_local × qty` / 미국 `price_usd × qty × fx_rate` → `HALF_UP` 원 단위 |
| `fee_krw` | `amount_krw × 위탁수수료율` → `HALF_UP` |
| `tax_krw` | **매도만.** 국내 `amount_krw × 0.0015` / 미국 `amount_krw × 0.0000278` → `HALF_UP`. 매수 = 0 |
| `saw_news/chart/volume/fin` | 요청 바디 `saw` 확정 시점 값 |
| `saw_news_topic_ids` | 요청 바디 `sawNewsTopicIds` — 눌러서 연 토픽. 생략·`null`이면 빈 배열로 쓴다. **컬럼의 `NULL`은 V3 이전 주문만 뜻한다** |
| `metric_per` · `metric_pbr` | **요청이 아니라 서버가 채운다**(FR-030). 체결과 같은 트랜잭션에서 읽은 `financial_snapshot`의 `per`·`pbr`. 그 종목 행이 없거나 값이 결손이면 `NULL` — 어떤 경로로도 0을 채우지 않는다(헌법 II) |
| `metric_recorded` | 체결 경로는 언제나 `true`. **값이 `NULL`이어도 참이다** — `NULL`의 뜻이 "그때 자료가 없었다"와 "V5 이전 주문" 둘이라 이 컬럼이 그 둘을 가른다. `CHECK (metric_recorded OR (metric_per IS NULL AND metric_pbr IS NULL))`이 뒤집힌 조합을 막는다 |
| `executed_at` | DB default `now()` |
| `scored_*` | NULL (004 T+1) |

`wallet.cash_krw`:

| 주문 | `cash_krw` |
| --- | --- |
| 매수 | `applyBuy(amount_krw + fee_krw)` — 총 출금액 |
| 매도 | `applySell(amount_krw - fee_krw - tax_krw)` — 총 입금액 |

체결 전 `총 출금액 ≤ 가용현금`(FR-006) + `@Lock(PESSIMISTIC_WRITE)` 지갑 행 잠금(R-03). `CHECK (cash_krw >= 0)`(001)이 최후 방어선.

**총 평가자산 정의(001 FR-026) 무변경**: `현금 + Σ(수량 × 현재가 × 환율)`. 비용은 이미 `cash_krw`에서 빠져 랭킹·헤더·지갑이 같은 값(FR-028 = NF-01).

## 4. 파생 값 (저장 안 함 — 서버 계산)

| 값 | 식 | 쓰는 곳 | 계산 위치 |
| --- | --- | --- | --- |
| 예상 주문금액 | `qty × 현재가 (× 환율)` | 주문 패널 | `OrderPanelService` |
| `maxBuyQty` | `floor(가용현금 / (현재가 × (1 + 위탁수수료율) × 환율))` | 주문 패널 (R-05) | `MaxQuantity` |
| 총 출금액 / 총 입금액 `settleKrw` | `amount_krw ± fee_krw ± tax_krw` | 확인·결과 다이얼로그 | `TradingCost` |
| 양도차익 | `총 입금액 − (avg_price_local × qty × avg_fx_rate)` | 미국 매도 확인 (표시 전용) | `CapitalGains` |
| 양도소득세 | `양도차익 × 0.22` (`HALF_UP`), ≤0이면 `null` → `해당 없음 (손실 매도)` | 〃 | `CapitalGains` |
| 환율 효과 `fxEffectKrw` | `현재가_local(USD) × qty × (fxNow − avg_fx_rate)`, 국내 0 | 지갑 손익 분해 | `AssetValuationService` (R-07) |
| 주가 효과 `priceEffectKrw` | `총 손익 − 환율 효과` | 〃 | 〃 |
| 총 손익 `pnlKrw` | `평가액 − 매입원가` = `(현재가 × qty × fxNow) − (avg_price_local × qty × avg_fx_rate)` | 지갑·헤더 | 〃 |
| `cashRatioPct` | `cash_krw / totalAssetKrw × 100` | 지갑 | 〃 |
| 비중 `weightPct` | `valuationKrw / totalAssetKrw × 100` | 지갑 보유 목록 | 〃 |
| 컷인 조건 판정 | `CutInRule` 상수 맵 (R-11) | 체결 응답 (①②④⑧) | `CutInRule` |
| 시장 개폐 `market{open, nextOpenAt, closesAt}` | `market_calendar` + 서버 시각 (R-06) | 주문 패널 | `MarketHours` |

검증: 주가 효과 + 환율 효과 = 총 손익 (±1원). 매매 비용은 `cash_krw`에서만 빠져 이 항등식에 제3항이 없다(FR-013).

## 5. seed 픽스처

`seed/R__006_users.sql`(커밋됨)의 `penguin1`(US 포지션·주문 3건)·`penguin2`(국내만)·`penguin3`을 **NF-01 테스트가 공유**한다(001 `Nf01FxConsistencyIT`와 같은 값). 003 `NfConsistencyIT`는 여기에 비용 차감 케이스를 더하되, 필요하면 `seed/R__006_users.sql`에 행을 추가한다(001 오너 조율) — 새 seed 파일은 만들지 않는다.
