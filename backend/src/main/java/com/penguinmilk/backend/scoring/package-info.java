/**
 * 004-ranking — 채점. T+1 성과율·확인율·누적 성적표.
 *
 * <p><b>엔진과 트리거를 분리한다</b>(헌법 VI, SC-01). {@code ScoringEngine}은 "무엇을 채점하는가"만
 * 알고 "언제"는 모른다. 1차 트리거는 {@code T1ScoringTrigger} 하나(10분 폴링)이고,
 * 2차의 즉시 채점은 <b>트리거만 추가</b>하면 된다 — 엔진은 그대로다.
 *
 * <p><b>Redis를 만지지 않는다.</b> 랭킹 ZSET은 {@code backend.ranking}이 소유하고,
 * 이 패키지는 PostgreSQL 리포지토리만 쓴다({@code ConstitutionArchTest}가 강제).
 * 확인율은 {@code orders.saw_*} 4컬럼 집계가 전부이고 전용 테이블·토픽·이벤트를 만들지 않는다(헌법 V).
 *
 * <p>돈 경로다 — 확인율·T+1 성과율·MDD·기여도 산식은 순수 함수({@code CheckRate}·{@code Scorecard})에
 * 모아 테스트가 먼저 온다(헌법 IX).
 *
 * <p>스펙: {@code specs/004-ranking/}. 산식의 진실은 {@code spec.md} FR-019·021·022.
 */
package com.penguinmilk.backend.scoring;
