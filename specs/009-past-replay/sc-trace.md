# SC 대조표 (009-past-replay)

**기준일**: 2026-09-16 · **대상**: [spec.md](spec.md)의 SC-001 ~ SC-018 열여덟 · **작성 근거**: 그날의
작업 트리를 직접 읽었다([tasks-serving.md](tasks-serving.md)의 체크박스가 아니다).

**측정값과 증명 수단은 다른 것이다.** 이 표의 `지금 상태`는 *"그 기준이 만족되었다"*가 아니라
*"그 기준을 무엇이 지키고 있는가"*를 적는다. 자동 검증되는 SC는 테스트가 초록인 한 계속 참이고,
사람이 한 번 재는 SC(SC-004·SC-016)는 이 표에 값이 들어와야 판정이 선다. **둘을 한 칸에 적으면
"테스트가 있다"가 "기준을 통과했다"로 읽힌다.**

`지금 상태`는 넷 중 하나다.

| 표기 | 뜻 |
| --- | --- |
| **자동 검증됨** | 그 SC를 단언하는 테스트가 실제로 있다. 파일과 메서드를 근거 칸에 적었다 |
| **구현됨, 검증 미비** | 코드는 있는데 그 SC를 단언하는 것이 없다. 또는 재는 수단만 있고 값이 없다 |
| **미구현** | 코드도 수단도 없다 |
| **자동 측정 불가** | 기계가 잴 수 있는 종류의 값이 아니다 |

**⚠️ 이 표는 읽은 시점의 상태다.** 백엔드 `replay` 패키지는 지금도 커지는 중이라, 근거 칸에
"없다"라고 적힌 자리는 며칠 뒤에 생겨 있을 수 있다. 다시 채워야 하는 시점은 표 아래에 적었다.

경로 접두사는 줄인다 — 백엔드 테스트는 `backend/src/test/java/com/penguinmilk/backend/`,
프론트는 `frontend/src/`, 파이프라인은 `ai/`다. `#`은 테스트 메서드다.

---

## 표

| SC | 무엇을 재는가 | 지금 상태 | 근거 (파일·테스트 이름) | 남은 것 |
| --- | --- | --- | --- | --- |
| **SC-001** | 커서 종료일 이후 날짜를 가진 레코드가 0건 | **자동 검증됨** | `replay/ReplayAsOfLeakIT#noDateAfterTheCursorInAnyWeek` — 프리셋 × 전 주차를 돌며 응답의 모든 날짜를 재귀로 모아 `allSatisfy(d <= weekEnd)`. 픽스처가 주차마다 커서 **직후**에 토픽·환율·일봉을 심는다(`plantFixturesAroundEveryCursor` — S67) | 픽스처 프리셋이 **6주·8주 합성 둘**이다. 스펙이 요구한 것은 *"확정 창 셋의 시나리오 × 주차 전수"*이므로, 프리셋이 확정되면(S34) 그 셋으로 한 번 더 돌려야 한다 |
| **SC-002** | 세션 화면 100%에 as-of 배지, 배지 날짜 = 데이터 최신 날짜 | **자동 검증됨** | 같은 테스트의 `배지 날짜가 응답의 최대 날짜다(SC-002)` 단언(`dates.max() == weekEnd`). 화면 쪽은 `components/replay/AsOfBadge.tsx`가 응답 값을 그대로 그리고, `components/replay/__tests__/WeekScreen.test.tsx`의 `네 구획과 as-of 배지·진행 표시를 그린다` | 채점 화면에는 배지가 없다. 구간 전체를 보는 화면이라 커서가 없어서인데, 그 화면을 "세션 화면 100%"의 분모에 넣을지는 어디에도 적혀 있지 않다 |
| **SC-003** | 열 회차 뒤 실시간 잔고·순위·집계 넷·T+1 채점이 불변 | **자동 검증됨** | `replay/ReplayIsolationIT#tenRunsLeaveThePrimaryResultsUntouched`(매수·매도 20건 뒤 지갑·랭킹·집계 여섯이 글자까지 같다) · `wallet/OrderRepositoryIsolationIT#replay_orders_do_not_change_any_live_aggregate`와 `#the_same_orders_in_the_live_wallet_do_change_the_aggregates`(비교가 실제로 무언가를 본다) · `scoring/ScoringEngineIT#replay_wallet_orders_are_not_scored_by_t1_polling` | 없음 |
| **SC-004** | 날짜 선택 → 토픽 표시 1초(p95) | **구현됨, 검증 미비** | 계측 수단은 `lib/perf.ts`의 **`markDateChange()`**(`news-date:change` 마크)와 **`markDateReady()`**(`news-date:ready` measure, 예산 1000ms). 배선은 `app/news/page.tsx` — 날짜를 바꾸는 `go()`가 `markDateChange()`를 부르고, `dateAnswered`일 때만 `markDateReady()`를 부른다(직전 날짜 값 `isPlaceholderData`는 답으로 세지 않는다) | **측정값 없음.** 재는 절차: ① `/news?perf=1`을 **주소로 직접 연다**(기준점이 navigationStart라 다른 화면을 거치면 그만큼 값이 늘어난다) ② `◀ ▶`·달력·`오늘로`·구간 칩으로 날짜를 스무 번 넘게 바꾼다 ③ 콘솔의 `[perf] news-date:ready …ms`를 모아 p95를 낸다. 예산을 넘으면 다음 수단은 양옆 날짜 `prefetchQuery`다(그 판단의 근거가 `markDateReady` 주석에 있다) |
| **SC-005** | 미생성 날짜 100%가 안내를 보고, 토픽 0건인 날에는 0건 | **자동 검증됨** | 프론트 `components/news/__tests__/DatePicker.test.tsx` — `★ 안내가 서고 직전에 보던 날짜의 내용은 그대로 남는다` · `주소로 바로 들어와도 안내가 선다` · `★ 준비됐는데 0건인 날에는 이 문구가 뜨지 않는다`. 문구는 `components/news/DayNotReadyNotice.tsx`의 `NOT_PREPARED_MESSAGE`. 미생성과 0건을 가르는 원천은 `replay/NewsDayStatusRepositoryTest#readerDistinguishesUnpreparedFromEmpty`(미준비는 `prepared=false·topicCount=null`, 준비된 0건은 `prepared=true·0`) | 없음 |
| **SC-006** | 프리셋 100%가 4~26주·확정 창 안·검수 통과·해설 있음, 사건 2주 전 시작 | **구현됨, 검증 미비** | 가드는 있다 — `replay/ScenarioPresetRepositoryTest#onlyReviewedAndFullyCoveredPresetsAreListed`(미검수·하루 빠진 구간은 목록에 없다) · `#weeksBelowFourAreRejectedByCheck` · `#weeksAboveTwentySixAreRejectedByCheck`(스키마 CHECK). 프리셋 자체는 `infra/replay/scenario_presets.sql`에 **초안**으로 있다 | ① 셋 중 **W3(`최근 12주`)가 미완**이다 — `<W3_START>`·`<W3_END>` 자리와 해설이 비었고 `reviewed = FALSE`다 ② 이 파일은 마이그레이션도 seed도 아니라 **사람이 psql로 적용해야 한다**(아직 적용 전) ③ *"사건 발생일보다 2주 이상 앞에서 시작한다"*를 단언하는 테스트는 없다. 파일 주석이 W1·W2에 대해 사람 말로 적어 두었을 뿐이다 |
| **SC-007** | 채점 결과 100%에 여섯(초과수익률·최대 낙폭·기여도·환율 효과·확인율·판단 이력) | **구현됨, 검증 미비** | 계약이 여섯을 전부 `required`로 적었고(`specs/001-foundation/contracts/openapi.yaml`의 `ReplayScorecard`), `contract/ReplayContractTest#implementedOwnedPathsMatchContract`가 구현과 대조한다. 값의 산식은 `replay/calc/BenchmarkTest`·`ExcessReturnTest`·`FxEffectTest`·`RunLedgerTest`와 `replay/ReplayScoringTest#mddOfWeeklySeries`·`#contributions`·`#cumulativeReturn` | **매매가 있는 회차의 채점표를 통째로 단언하는 IT가 없다.** 채점표를 끝까지 보는 것은 `replay/ReplaySessionIT#finishEndsAndScorecardOpens` 하나인데 **주문 0건 회차**라 기여도가 비고 확인율·초과수익률이 `null`이다 — 여섯이 다 채워진 응답을 본 테스트가 아직 없다 |
| **SC-008** | 백필을 죽였다 다시 실행해도 끝난 파티션 재처리 0건 | **범위 밖(US1)** | 이 서빙 작업이 만드는 코드가 아니다. [tasks.md](tasks.md)의 `T001~`이 맡는다 | US1에서 채운다 |
| **SC-009** | 예산 가드 초과 실행 0건, 예상과 실제의 차이 20% 이내 | **범위 밖(US1)** | 같다 | US1에서 채운다 |
| **SC-010** | 원화 환산 100%가 그 주차 시점 환율 | **자동 검증됨** | `replay/ReplayOrderIT#placesAtWeekCloseWeekFxAndWeekEnd`(환율은 3주차 고시이고 뒤 고시가 아니다) · `#weekOneSeesOnlyEarlierFx`(3주차 고시가 앞 주차에 새지 않는다) · `replay/ReplayAsOfLeakIT`가 주차마다 주문 패널과 포트폴리오의 `fx.rate`를 그 주차 고시와 대조한다 · 밑단은 `fx/FxGateTest#atArgumentSelectsTheLatestQuoteOnOrBefore`·`#atBeforeAnyQuote_throwsFxUnavailable`·`#atDoesNotTouchTheCache` | 없음 |
| **SC-011** | 세션 경로에서 실시간 현재가를 읽는 코드 0곳, 빌드가 막는다 | **자동 검증됨** | `arch/ReplaySourceScanTest#replayPackageReadsNothingLive`(`QuoteService`·`AssetValuationService`·무인자 `getUsdKrwRate()`·`*.now(` 넷을 소스에서 금지) + `#scanActuallyReadsReplaySources`(빈 패키지에 조용히 통과하지 않는다) + `#theScanCatchesTheForbiddenReads`·`#theScanStaysQuietOnCursorBasedCode`(규칙에 이빨이 있는지). 바이트코드로 한 겹 더 보는 것은 `arch/ConstitutionArchTest`의 `replayDoesNotTouchRankingOrLiveQuotes` | S17(가드를 **일부러 부숴서** 확인)이 아직 체크되지 않았다. 다만 `#theScanCatchesTheForbiddenReads`가 그 단위 판을 이미 하고 있다 |
| **SC-012** | 주차를 되돌리는 경로가 화면·주소·API 통틀어 0개 | **자동 검증됨** | `contract/ReplayContractTest#noRewindPathExists`(계약과 생성 문서 양쪽에서 `rewind`·`back`·`prev` 같은 경로 조각과 `/week/{n}` 꼴을 막고, `advance`에 PUT·PATCH·DELETE가 없음을 단언) · `replay/ReplayAsOfLeakIT#thereIsNoRewindRoute`(요청으로 확인하고 커서가 그대로인지까지 본다) · `components/replay/__tests__/WeekScreen.test.tsx`의 `★ 화면 어디에도 이전 주로 가는 조작이 없다` · `replay/WeekCursorIT#backwardsIsConflict`·`#skipAheadIsConflict`·`#duplicateAdvanceIsConflict` | 없음 |
| **SC-013** | 주차 재무 표시 100%가 공시일 기준 | **자동 검증됨** | `ai/tests/test_week_metrics.py::test_march_week_sees_only_the_february_disclosure` · `::test_may_week_switches_to_the_may_disclosure` · `::test_fiscal_period_before_the_week_does_not_leak_if_disclosed_later` · `::test_facts_query_filters_by_disclosed_on`. 필터는 `ai/backfill/week_metrics.py`가 `compute_snapshot(..., as_of=주차_종료일)`을 그대로 불러 거는 것이라 **산식이 Java에 다시 쓰이지 않는다.** 서빙 쪽은 `replay/ReplayAsOfLeakIT`가 주차 화면의 `metrics`를 날짜 검사에 함께 넣는다 | 007 T081이 닫혀 `financial_fact`가 차야 실제 값이 들어간다. 그전에는 재무 칸이 빈 것이 옳다 |
| **SC-014** | 2차를 쓰지 않는 1차 화면 회귀 100% 통과 | **구현됨, 검증 미비** | 지키는 장치는 있다 — `wallet/OrderRepositoryIsolationIT`(집계 여섯 불변) · `fx/Nf01FxConsistencyIT` · `order/NfConsistencyIT` · `ranking/RankingConsistencyIT` · 뉴스 쪽 `topic/NewsDateResolverTest`(날짜 인자가 없으면 지금 동작 그대로) · 프론트 `DatePicker.test.tsx`의 `★ 아무것도 조작하지 않으면 네 요청 어디에도 date가 실리지 않는다` | **전수 실행(S87)이 남았다.** 이 문서를 쓰면서 빌드를 돌리지 않았다 — 같은 디렉터리에서 다른 작업이 Gradle을 쓰고 있어 락이 부딪힌다. `./gradlew check` · `pnpm test` · `pytest` 셋의 결과가 이 칸에 들어와야 판정이 선다 |
| **SC-015** | 가장 긴 시나리오 완주율 70% 이상 | **자동 측정 불가** | 없다. 사람이 끝까지 진행하는 비율이라 코드가 관찰할 수 있는 값이 아니다 | **사용자 테스트 일정에 붙인다**(S89도 같은 말을 한다). 착수 시점의 가장 긴 시나리오는 12주이고(FR-021), 중간 이탈자가 `남은 기간 건너뛰고 결과 보기`로 결과를 보는지도 그 자리에서 함께 본다 |
| **SC-016** | 주차 전진 → 네 가지 표시 1초(p95) | **부분 검증됨 — 서버 몫 실측, 화면 몫 미측정** | **서버 몫은 자동 검사가 있다**: `replay/WeekBudgetIT`가 12주 프리셋에서 주차 화면을 36번 불러 p95를 재고 1000ms를 상한으로 단언한다. **2026-09-16 실측 — 중앙값 27ms · p95 44ms · 최대 50ms.** 화면 몫 계측은 `lib/perf.ts`의 **`markWeekAdvance()`**(`replay-week:advance` 마크)와 **`markWeekReady()`**(`replay-week:ready` measure), 배선은 `components/replay/WeekScreen.tsx` — `다음 주로`를 누를 때 시작 표시를 찍고 그 주차 응답이 그려지면 잰다 | **화면 몫 측정값 없음.** 확정 프리셋과 백필된 창이 있어야 사람이 잰다. 절차는 SC-004와 같다 — `/replay?perf=1`로 들어가 회차를 시작하고 `다음 주로`를 스무 번 넘게 누른 뒤 콘솔의 `[perf] replay-week:ready …ms`를 모아 p95를 낸다. **서버가 예산의 5퍼센트를 쓰므로 롤업 표를 미리 만들지 않은 판단(plan-serving S3)은 실측으로 뒷받침됐다** — 예산을 넘긴다면 원인은 서버 조회가 아니라 왕복·렌더 쪽이다 |
| **SC-017** | 확정 창 100%가 2019년 10월 이후에서 시작 | **범위 밖(US1)** | 백필 대상 선정이라 이 서빙 작업이 만드는 코드가 아니다 | US1에서 채운다. 다만 프리셋이 확정 창 안에서만 만들어지므로(SC-006), `ScenarioPresetRepositoryTest#onlyReviewedAndFullyCoveredPresetsAreListed`가 이 조건을 간접적으로 물려받는다 |
| **SC-018** | 채점 화면 100%에 해설, 진행 중 노출 0건 | **자동 검증됨** | `contract/ReplayContractTest#commentaryLivesOnlyInTheScorecard`(`ReplayWeek`·`ScenarioPreset`에 `commentary`가 없고 `ReplayScorecard`에는 있으며, 계약이 그것을 `required`로 적었다) · `replay/ReplaySessionIT#weekScreenReflectsCursor`(주차 응답에 해설 필드가 없다)와 `#presetsAreListedWithoutCommentary` · 프론트 `WeekScreen.test.tsx`의 `★ 주차 응답에 해설이 실려 와도 화면에 나오지 않는다` · `Commentary.test.tsx`의 `★ 채점 화면은 해설을 그리고 순위를 그리지 않는다` | 없음 |

---

## 판정 요약

| 상태 | 개수 | SC |
| --- | --- | --- |
| 자동 검증됨 | 9 | SC-001 · 002 · 003 · 005 · 010 · 011 · 012 · 013 · 018 |
| 구현됨, 검증 미비 | 4 | SC-004 · 006 · 007 · 014 |
| 부분 검증됨 | 1 | SC-016 (서버 몫 실측 완료, 화면 몫 미측정) |
| 자동 측정 불가 | 1 | SC-015 |
| 범위 밖(US1) | 3 | SC-008 · 009 · 017 |

---

## 이 표를 다시 채워야 하는 시점

**둘이다.** 그때가 아니면 값이 바뀌지 않으므로 상시로 손대지 않는다.

1. **백엔드 `replay` 구현이 끝난 뒤** — 지금 근거가 비어 있거나 "…이 없다"라고 적힌 자리(SC-007의
   매매 있는 회차 채점표)가 그때 생긴다. 그리고 `./gradlew check` · `pnpm test` ·
   `pytest`를 전수로 돌려(S87) SC-014의 판정을 세운다.
2. **프리셋 셋이 확정된 뒤**(S34) — SC-006의 네 조건이 그제야 실제 데이터에 대해 참이 되고,
   SC-001의 누출 검사를 **합성 프리셋 둘이 아니라 확정 창 셋**으로 다시 돌릴 수 있다. SC-017도
   그 셋의 시작일로 확인된다.

SC-004·SC-016의 측정값과 SC-015의 완주율은 **사람이 한 번 재서 이 표에 적어 넣는 값**이라, 위 둘과
별개로 그 일정이 잡힐 때 채운다.
