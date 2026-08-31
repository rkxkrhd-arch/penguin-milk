package com.penguinmilk.backend.company.calc;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 겹침 캡션 — 002 FR-016 (ST-16), {@code specs/002-stock-page/data-model.md §2-8}.
 *
 * <p><b>1차 MVP의 데모 무기다.</b> 토픽 발생일과 거래량 급증일이 겹치면 차트 아래에
 * {@code ★ 3/12 대형 파운드리 증설 발표 · 거래량 3.2× · 주가 +4.1%} 한 줄이 뜬다.
 *
 * <p>SC-005가 <b>"겹치는 종목의 100%에 캡션, 겹침이 없으면 0건"</b>을 요구한다. 판정이 조용히
 * 틀리면 캡션이 뜨는지 안 뜨는지가 우연이 되고, 그러면 데모에서 아무 일도 일어나지 않는다.
 * 먼저 실패(헌법 IX).
 */
class OverlapCaptionTest {

    private static final LocalDate D = LocalDate.of(2026, 3, 1);

    private static OverlapCaption.SpikeDay spike(int dayOffset, double ratio, double changePct) {
        return new OverlapCaption.SpikeDay(D.plusDays(dayOffset), ratio, changePct);
    }

    private static OverlapCaption.TopicDay topic(long id, int dayOffset, String title, boolean direct) {
        return new OverlapCaption.TopicDay(id, D.plusDays(dayOffset), title, direct);
    }

    @Test
    @DisplayName("겹침이 없으면 null — SC-005 '겹침 없는 종목에 0건'")
    void noOverlapIsNull() {
        List<OverlapCaption.SpikeDay> spikes = List.of(spike(1, 3.2, 4.1));
        List<OverlapCaption.TopicDay> topics = List.of(topic(10, 5, "다른 날 토픽", true));

        assertThat(OverlapCaption.of(topics, spikes)).isNull();
    }

    @Test
    @DisplayName("★ 같은 날이면 캡션이 뜬다 — 거래량 배수와 등락률은 급증일 값을 쓴다")
    void overlapProducesCaption() {
        List<OverlapCaption.SpikeDay> spikes = List.of(spike(3, 3.2, 4.1));
        List<OverlapCaption.TopicDay> topics = List.of(topic(10, 3, "대형 파운드리 증설 발표", true));

        OverlapCaption.Result r = OverlapCaption.of(topics, spikes);

        assertThat(r).isNotNull();
        assertThat(r.topicId()).isEqualTo(10);
        assertThat(r.date()).isEqualTo(D.plusDays(3));
        assertThat(r.title()).isEqualTo("대형 파운드리 증설 발표");
        assertThat(r.volumeRatio()).isEqualTo(3.2);
        assertThat(r.changePct()).isEqualTo(4.1);
    }

    @Test
    @DisplayName("★ 여러 건이면 가장 최근 1건 — FR-016 '겹치는 날이 여러 개면 가장 최근'")
    void manyOverlapsPickLatest() {
        List<OverlapCaption.SpikeDay> spikes = List.of(
                spike(2, 2.1, 1.0), spike(9, 4.0, -2.0), spike(5, 2.5, 3.0));
        List<OverlapCaption.TopicDay> topics = List.of(
                topic(10, 2, "옛날", true), topic(20, 9, "최근", true), topic(30, 5, "중간", true));

        OverlapCaption.Result r = OverlapCaption.of(topics, spikes);

        assertThat(r.topicId()).isEqualTo(20);
        assertThat(r.date()).isEqualTo(D.plusDays(9));
        assertThat(r.volumeRatio()).isEqualTo(4.0);
    }

    @Test
    @DisplayName("★ 같은 날 여러 토픽이면 직접 영향 우선 — Edge Case")
    void sameDayPrefersDirectImpact() {
        List<OverlapCaption.SpikeDay> spikes = List.of(spike(4, 3.0, 2.0));
        List<OverlapCaption.TopicDay> topics = List.of(
                topic(10, 4, "간접 영향 토픽", false),
                topic(20, 4, "직접 영향 토픽", true));

        assertThat(OverlapCaption.of(topics, spikes).topicId()).isEqualTo(20);
    }

    @Test
    @DisplayName("같은 날·같은 영향이면 토픽 id가 큰 것 — 최신")
    void sameDaySameImpactPicksNewerId() {
        List<OverlapCaption.SpikeDay> spikes = List.of(spike(4, 3.0, 2.0));
        List<OverlapCaption.TopicDay> topics = List.of(
                topic(10, 4, "먼저", true), topic(77, 4, "나중", true));

        assertThat(OverlapCaption.of(topics, spikes).topicId()).isEqualTo(77);
    }

    @Test
    @DisplayName("제목이 없는 토픽도 캡션에 실린다 — 화면이 대표 키워드로 대체한다(§7)")
    void nullTitleIsAllowed() {
        List<OverlapCaption.SpikeDay> spikes = List.of(spike(1, 2.0, 0.5));
        List<OverlapCaption.TopicDay> topics = List.of(topic(10, 1, null, true));

        OverlapCaption.Result r = OverlapCaption.of(topics, spikes);

        assertThat(r).isNotNull();
        assertThat(r.title()).isNull();
    }

    @Test
    @DisplayName("한쪽이 비면 null — 토픽만 있거나 급증만 있는 경우")
    void emptySideIsNull() {
        List<OverlapCaption.SpikeDay> spikes = List.of(spike(1, 3.0, 1.0));
        List<OverlapCaption.TopicDay> topics = List.of(topic(10, 1, "t", true));

        assertThat(OverlapCaption.of(List.of(), spikes)).isNull();
        assertThat(OverlapCaption.of(topics, List.of())).isNull();
        assertThat(OverlapCaption.of(List.of(), List.of())).isNull();
    }
}
