/**
 * 009-past-replay — 과거 모의투자(리플레이 세션)의 서빙 경로. 사용자에게 보이는 이름은
 * {@code 과거 모의투자}이고 코드·표 이름이 {@code replay}다(헌법 VIII).
 *
 * <p><b>이 패키지는 무엇을 하지 않는가</b>(plan-serving S1 · FR-036·FR-037 · SC-011).
 *
 * <ul>
 *   <li><b>실시간 현재가를 읽지 않는다.</b> {@code quote.QuoteService}를 부르지 않는다. 세션의 평가·주문
 *       패널·체결가는 전부 그 주차 종료일 이하의 마지막 {@code daily_price} 종가다(FR-037).</li>
 *   <li><b>현재 환율을 읽지 않는다.</b> {@code FxGate.getUsdKrwRate()} 무인자 호출이 없다. 환산은
 *       {@code getUsdKrwRate(at)}에 주차 종료일을 넘겨 받은 값만 쓴다(FR-039 · 헌법 III).</li>
 *   <li><b>시계를 읽지 않는다.</b> {@code OffsetDateTime.now()}·{@code LocalDate.now()}·{@code Instant.now()}가
 *       없다. 세션의 "지금"은 커서({@code AsOfCursor})이고, 세션 시작·종료 시각 같은 벽시계 값은 DB
 *       {@code DEFAULT now()}가 찍는다.</li>
 *   <li><b>커서 없는 조회가 없다.</b> 이 패키지의 모든 데이터 조회 메서드는 {@link com.penguinmilk.backend.replay.AsOfCursor}를
 *       첫 인자로 받는다. 커서 없이 게이트에 도달하면 빈 결과가 아니라 예외다(FR-036 fail-closed).</li>
 *   <li><b>기존 서비스에 분기를 넣지 않는다.</b> {@code wallet.AssetValuationService}·{@code order.OrderService}·
 *       {@code scoring.ScoringEngine.scoreT1()}을 부르지 않는다. 세션이 부르는 조회는 전부 여기 새로 낸다.
 *       돈 계산 코어({@code order.OrderPlacement.settle})와 채점 순수 함수({@code scoring.Scorecard}·
 *       {@code scoring.CheckRate})만 재사용한다 — 산식이 두 벌이 되지 않기 위해서다(헌법 IX).</li>
 *   <li><b>랭킹에 닿지 않는다.</b> {@code ranking} 패키지를 의존하지 않는다(FR-048).</li>
 *   <li><b>Redis·JdbcTemplate·EntityManager를 직접 쓰지 않는다.</b> {@code ConstitutionArchTest}의 저수준
 *       접근 허용 목록에 이 패키지가 없다 — 커서를 Redis에 두는 일이 자동으로 막힌다(S2).</li>
 * </ul>
 *
 * <p>위 목록 중 앞의 셋은 {@code arch/ReplaySourceScanTest}가 소스 텍스트로, 나머지는
 * {@code arch/ConstitutionArchTest}가 바이트코드로 빌드에서 막는다.
 *
 * <p>스펙: {@code specs/009-past-replay/} — {@code spec.md} US2~US5 · {@code plan-serving.md} · {@code tasks-serving.md}.
 */
package com.penguinmilk.backend.replay;
