package com.penguinmilk.backend.company;

/**
 * 계약 {@code MetricHelp} — 지표 하나의 고정 설명 3줄. 원천은 DB {@code metric_help} 7행이다
 * (002 FR-021).
 *
 * <p><b>두 화면이 같은 행을 쓴다.</b> 1차 종목 상세의 참고 지표 스트립({@code Metric.help})과
 * 과거 모의투자 주차 재무({@code ReplayWeek.metricHelp})가 그것이다. 문구를 화면에 복제하면
 * 한쪽만 고쳐져 같은 지표에 다른 설명이 붙는다 — S15P21E103-275에서 표기 규칙이 두 벌이라
 * 겪은 것과 같은 자리다.
 *
 * <p>{@link MetricService} 안의 중첩 레코드였는데 replay가 함께 쓰게 되면서 밖으로 냈다.
 * 서비스의 중첩 타입을 다른 패키지의 DTO가 참조하면 소유가 어디인지 읽히지 않는다.
 *
 * @param caveat {@code 다만} 줄. <b>비우지 않는다</b>(헌법 II — 한계를 함께 말한다)
 */
public record MetricHelp(String whatIs, String whatToLook, String caveat) {
}
