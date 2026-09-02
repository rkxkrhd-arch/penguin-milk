# 004-ranking 내부 계약 — Redis 키 · 잡 · 컷인 저장

> HTTP 밖에서 004가 다른 스펙(001·003·007·008)과 맞물리는 지점. 값·형식이 바뀌면 여기와 `arch/infra.md §5`를 같은 MR에서 고친다.

## 1. Redis `ranking:live` · `ranking:updated_at` — 쓰기 주체 계약

| 키 | 타입 | member / value | TTL |
| --- | --- | --- | --- |
| `ranking:live` | ZSET | member = `users.id`를 **10진 문자열**로(`"42"`), score = 총 평가자산 **원 단위 정수**(`double`로 저장되지만 정수값) | 없음 |
| `ranking:updated_at` | String | 마지막 ZSET 쓰기 시각 **epochSeconds**(`"1756800000"`) | 없음 |

**쓰기 주체와 의무**

| 주체 | 코드 | 의무 |
| --- | --- | --- |
| 004 `RankingBoard.put/putAll` | `backend.ranking` | ZADD 후 `SET ranking:updated_at` |
| 001 `SeedRunner.seedRanking()` | `RankingBoard.put` 경유 | (자동) |
| 001 `WithdrawalService.withdraw()` | `RankingBoard.remove` | updated_at 갱신 안 함(순위 재계산 아님) |
| **007 `jobs/stream_realtime.py` `process_batch()`** | `r.zadd(RANKING_KEY, …)` 직후 | **`r.set("ranking:updated_at", int(time.time()))` 1줄 추가 요청**(007 오너). 반영 전까지 `updatedAt`은 004 쪽 갱신만 반영 |

**점수의 원천**: Java는 `AssetValuationService.valuate(walletId).totalAssetKrw`, Python은 `total_asset_krw(cash, positions, fx_last)` — 같은 산식(001 FR-026)·합산 후 1회 HALF_UP·같은 환율 원천(`fx:usdkrw:last`는 `FxGate`가 유지). 어느 쪽도 다른 산식을 두지 않는다(NF-01, `ai/tests/test_valuation.py` + `RankingConsistencyIT`가 증명).

**읽기**: 004만(`RankingBoard.all()` → `ZREVRANGE 0 -1 WITHSCORES`). 동점·닉네임 정렬은 애플리케이션(R-02).

**비어 있을 때**: `ZCARD == 0` && `users` 비어 있지 않음 → `RankingService`가 최신 `ranking_snapshot` 배치로 `putAll`(복원, R-06).

## 2. 스케줄 잡 (백엔드 `@Scheduled`, 008 `scheduler` 컨테이너 의존 없음)

| 잡 | 클래스 | 스케줄 | 멱등·중복 실행 |
| --- | --- | --- | --- |
| 랭킹 스냅샷 | `ranking.RankingSnapshotJob` | `0 0 * * * *`(매시) + `0 31 15 * * MON-FRI` zone `Asia/Seoul` + `0 1 16 * * MON-FRI` zone `America/New_York` | `pg_try_advisory_xact_lock(hashtext('ranking-snapshot'))` — 못 잡으면 종료. 한 실행 = 한 `captured_at` |
| T+1 채점 | `scoring.T1ScoringTrigger` → `ScoringEngine.scoreT1()` | `fixedDelay` `${penguin.scoring.interval:PT10M}` | `UPDATE … WHERE scored_at IS NULL` — 잠금 불필요 |

- `arch/infra.md §6`의 `t1-scoring`(cron + 채점 엔진 호출)은 이 트리거가 대신한다. 008 `scheduler`에 잡을 등록하지 않는다 — `core` 프로파일에서도 채점·스냅샷이 돌아야 한다(헌법 추가 제약).
- 프로퍼티: `penguin.scoring.interval`(기본 10분). 스냅샷 cron은 상수(`spec.md` Assumptions 기본값).
- blue·green 두 인스턴스가 모두 돈다. 스냅샷은 락으로 한 번, 채점은 멱등이라 두 번 돌아도 같은 결과.

## 3. 컷인 "같은 조건 하루 1회" — 프론트 localStorage

| 키 | 값 | 만료 |
| --- | --- | --- |
| `cutin:{imageKey}:{yyyy-MM-dd}` (KST 날짜) | `"1"` | 날짜가 키에 있어 자연 만료. 오래된 키는 표시 시점에 같은 `imageKey`의 다른 날짜 키를 지운다 |

- `features/trade/CutInLayer.tsx`(003)에 `useCutInOnce(key)` 추가 — 키가 있으면 렌더 생략, 없으면 렌더 + 기록. 003 결과 다이얼로그(①②④⑧)와 004 포트폴리오(③⑤⑥⑦)가 같은 훅을 쓴다.
- 서버는 조건 판정 결과(`cutIn.key`)만 준다. 표시 이력은 서버에 없다(헌법 V·VI — 003 T064 ⚠ 해소).
- `localStorage` 접근은 try/catch — 차단된 브라우저에서는 매번 표시(연출 과다일 뿐 기능 무영향).

## 4. 컷인 ③⑤⑥⑦ 판정 입력 (서버, `PortfolioService`, 본인 열람 시)

| # | 키 | 조건 | 입력 |
| --- | --- | --- | --- |
| ③ | `sold_too_early` | 최근 7일 매도 주문 중 `현재가 ≥ price_local × 1.10`인 것이 있음 | `OrderRepository.findByUserIdAndSideAndExecutedAtAfter(me, "sell", now−7d)` + `QuoteService.getQuote` |
| ⑤ | `genius` | 누적 수익률 ≥ +20% | `valuate().totalAssetKrw`, `SEED_KRW` |
| ⑥ | `hodl` | 누적 수익률 ≤ −20% | 〃 |
| ⑦ | `watching` | 보유 0 && 시장 6업종 평균 `changePct` ≥ +3% | `positions` 비어 있음 + 그 사용자 마지막 체결 시장(없으면 `KR`)의 `company` 전부 `QuoteService.getQuote` 평균 |

순서 ③→⑤→⑥→⑦ 첫 충족 1개(003 우선순위 ①→⑧의 부분열). 임계값은 003 `CutInRule` 상수(`contracts/constants.md §4`)를 재사용 — 004에 숫자를 다시 쓰지 않는다. 조회 실패 → `null`.

## 5. 상수 (저장 데이터 아님)

| 값 | 위치 | 출처 |
| --- | --- | --- |
| 상위 N = 10, 주변 ±3 | `ranking.RankingService` 상수 | `spec.md` FR-002·Assumptions |
| 확인율 흐림 임계 30% | **프론트만**(정렬 무관) | FR-003 |
| 라이벌 최대 20 | `Constants.RIVAL_MAX`(001, 존재) | FR-011·§14 |
| 시드 ₩10,000,000 | `Constants.SEED_KRW`(001) | §14 — 수익률·누적 수익률·기여도 분모 |
| 스냅샷 cron 3개 | `RankingSnapshotJob` | Assumptions |
| 채점 폴링 10분 | `penguin.scoring.interval` | SC-007 1시간 목표 |
| 컷인 임계 −5 / +10 / +20 / −20 / +3 / 80 | 003 `CutInRule` | 003 constants.md §4 |
