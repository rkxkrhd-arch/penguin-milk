package com.penguinmilk.backend.topic.calc;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.topic.calc.ImpactedCompanies.Candidate;
import com.penguinmilk.backend.topic.calc.ImpactedCompanies.Impacted;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link ImpactedCompanies} — 005 T049 ({@code data-model.md §3} · FR-016 · SC-006).
 *
 * <p><b>대표 종목과 직접 영향 종목을 섞으면 사용자가 오해한다.</b> "이 뉴스가 이 종목에 영향을
 * 줬다"와 "이 업종의 대표 종목은 이것이다"는 완전히 다른 말인데, 화면에서는 둘 다 칩 하나로
 * 보인다. 그래서 {@code representative} 플래그가 틀리면 안 된다.
 */
class ImpactedCompaniesTest {

    private static Candidate direct(long id, String market, String name, Double changePct) {
        return new Candidate(id, market, name, changePct, true);
    }

    private static Candidate sameIndustry(long id, String market, String name, Double changePct) {
        return new Candidate(id, market, name, changePct, false);
    }

    @Test
    @DisplayName("topic_company로 직접 연결된 종목이 있으면 representative: false")
    void directLinksAreNotRepresentative() {
        List<Impacted> out = ImpactedCompanies.of(List.of(
                direct(1, "US", "TSLA", 3.2),
                sameIndustry(2, "KR", "현대차", 1.1)));

        assertThat(out).hasSize(1);
        assertThat(out.get(0).name()).isEqualTo("TSLA");
        assertThat(out.get(0).representative()).isFalse();
    }

    @Test
    @DisplayName("직접 연결이 비었으면 같은 업종 종목이 representative: true")
    void fallsBackToIndustryRepresentatives() {
        List<Impacted> out = ImpactedCompanies.of(List.of(
                sameIndustry(2, "KR", "현대차", 1.1),
                sameIndustry(3, "US", "GM", -2.0)));

        assertThat(out).hasSize(2);
        // 대표임이 드러나야 한다 — 사용자가 직접 영향으로 오해하면 안 된다(FR-016).
        assertThat(out).allMatch(Impacted::representative);
    }

    @Test
    @DisplayName("|changePct| 내림차순, 동점이면 company.id 오름차순")
    void sortsByAbsoluteChangeThenId() {
        List<Impacted> out = ImpactedCompanies.of(List.of(
                direct(10, "US", "A", 1.0),
                direct(11, "US", "B", -3.0),
                direct(12, "KR", "C", 2.0),
                direct(9, "KR", "D", 1.0))); // A와 동점 → id 작은 D가 먼저

        assertThat(out).extracting(Impacted::name).containsExactly("B", "C", "D", "A");
    }

    @Test
    @DisplayName("changePct가 null인 종목은 뒤로 — 자료 없음을 0으로 치지 않는다")
    void nullChangeGoesLast() {
        List<Impacted> out = ImpactedCompanies.of(List.of(
                direct(1, "US", "A", null),
                direct(2, "US", "B", 0.5)));

        assertThat(out).extracting(Impacted::name).containsExactly("B", "A");
        assertThat(out.get(1).changePct()).isNull();
    }

    @Test
    @DisplayName("거래 불가 종목은 섞이지 않는다 — market이 KR·US가 아니면 뺀다 (SC-006)")
    void excludesNonTradableMarkets() {
        // company 테이블에는 KR·US만 있지만, 국가가 늘면 이 가드가 유일한 방어선이다.
        List<Impacted> out = ImpactedCompanies.of(List.of(
                direct(1, "US", "TSLA", 3.2),
                direct(2, "JP", "토요타", 5.0))); // 거래 불가

        assertThat(out).extracting(Impacted::name).containsExactly("TSLA");
    }

    @Test
    @DisplayName("후보가 없으면 빈 목록 — null이 아니다")
    void emptyWhenNoCandidates() {
        assertThat(ImpactedCompanies.of(List.of())).isEmpty();
    }
}
