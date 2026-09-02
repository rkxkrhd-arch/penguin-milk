package com.penguinmilk.backend.topic.calc;

import java.util.Comparator;
import java.util.List;
import java.util.Set;

/**
 * 영향 종목 칩 (T051 · {@code data-model.md §3} · FR-016 · SC-006).
 *
 * <pre>
 * 1) topic_company 로 직접 연결된 종목       → representative = false
 * 2) 1)이 비었으면 같은 업종의 거래 가능 종목 → representative = true
 * 3) 정렬: |changePct| 내림차순, 동점이면 company.id
 * </pre>
 *
 * <p><b>둘을 섞지 않는 것이 핵심이다.</b> "이 뉴스가 이 종목에 영향을 줬다"와 "이 업종의 대표
 * 종목은 이것이다"는 다른 말인데 화면에서는 둘 다 칩 하나로 보인다 — {@code representative}가
 * 그 구분의 전부다.
 *
 * <p>순수 함수다. 후보를 어떻게 모으는지는 호출자(리포지토리) 소관이다.
 */
public final class ImpactedCompanies {

    /**
     * 거래 가능 시장 (SC-006). {@code company} 테이블에 이 둘만 있어서 지금은 항상 참이지만,
     * <b>국가가 늘면 이 가드가 유일한 방어선이다</b> — 열람 전용국 종목이 매수 가능한 칩으로
     * 보이는 순간 사용자는 살 수 없는 것을 사려 한다.
     */
    private static final Set<String> TRADABLE_MARKETS = Set.of("KR", "US");

    private ImpactedCompanies() {
    }

    /**
     * @param direct {@code topic_company}로 직접 연결됐는가. 아니면 같은 업종 대체 후보다
     */
    public record Candidate(long id, String market, String name, Double changePct, boolean direct) {
    }

    /** 계약 {@code ImpactedCompany}. */
    public record Impacted(long id, String name, Double changePct, boolean representative) {
    }

    public static List<Impacted> of(List<Candidate> candidates) {
        List<Candidate> tradable = candidates.stream()
                .filter(c -> TRADABLE_MARKETS.contains(c.market()))
                .toList();

        List<Candidate> picked = tradable.stream().filter(Candidate::direct).toList();
        boolean representative = picked.isEmpty();
        // 직접 연결이 하나도 없을 때만 업종 대체로 내려간다. 섞으면 사용자가 둘을 구분 못 한다.
        if (representative) {
            picked = tradable.stream().filter(c -> !c.direct()).toList();
        }

        return picked.stream()
                .sorted(byImpact())
                .map(c -> new Impacted(c.id(), c.name(), c.changePct(), representative))
                .toList();
    }

    /**
     * |changePct| 내림차순, 동점이면 id 오름차순.
     *
     * <p><b>{@code changePct}가 {@code null}이면 맨 뒤다.</b> 0으로 치면 "안 움직인 종목"과
     * "자료가 없는 종목"이 같은 자리에 서는데, 앞은 정보이고 뒤는 정보 없음이다.
     */
    private static Comparator<Candidate> byImpact() {
        return Comparator
                .comparingDouble((Candidate c) -> c.changePct() == null ? -1 : Math.abs(c.changePct()))
                .reversed()
                .thenComparingLong(Candidate::id);
    }
}
