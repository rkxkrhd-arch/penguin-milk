/**
 * 004-ranking — 랭킹·라이벌·포트폴리오 열람.
 *
 * <p><b>점수를 계산하지 않는다.</b> {@code ranking:live} ZSET에 올라가는 값은 반드시
 * {@code AssetValuationService.valuate().totalAssetKrw}에서 온다(001 R-05, NF-01).
 * 이 패키지는 그 값을 <b>올리고 읽고 정렬</b>할 뿐이다 — 총 평가자산 산식을 여기 다시 쓰면
 * 랭킹과 지갑이 갈라지고, 그건 사용자가 가장 먼저 알아채는 종류의 버그다.
 *
 * <p><b>Redis를 만지는 클래스는 {@code RankingBoard} 하나다.</b> 환율이 {@code fx},
 * 현재가가 {@code quote}만 만지듯 랭킹 키도 한 곳이다(헌법 VI, {@code ConstitutionArchTest}).
 * 서비스·컨트롤러에서 {@code StringRedisTemplate}을 주입하면 빌드가 깨진다.
 *
 * <p><b>라이벌은 필터다.</b> 전체 순위 목록을 {@code 나 + 등록한 라이벌}로 걸러 다시 매길 뿐,
 * 별도 ZSET도 별도 점수도 만들지 않는다(FR-012, RK-13). 친구 요청·수락·알림은 없다(FR-013).
 *
 * <p>스펙: {@code specs/004-ranking/}. 상수(한 페이지 행 수·상한)는 {@code RankingOrder},
 * 라이벌 상한·시드는 {@code backend.common.config.Constants} → {@code spec/plan.md §14}.
 */
package com.penguinmilk.backend.ranking;
