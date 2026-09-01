package com.penguinmilk.backend.company.calc;

import java.time.LocalDate;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

/**
 * 겹침 캡션 — 002 FR-016 (ST-16), {@code specs/002-stock-page/data-model.md §2-8}.
 *
 * <p><b>1차 MVP의 데모 무기다.</b> 토픽 발생일과 거래량 급증일이 같으면 차트 아래에
 * {@code ★ 3/12 대형 파운드리 증설 발표 · 거래량 3.2× · 주가 +4.1%} 한 줄이 뜬다.
 * "뉴스가 시장에 어떻게 나타나는지"를 한 줄로 증명하는 자리다.
 *
 * <p>고르는 순서(FR-016 · Edge Case) —
 * <ol>
 *   <li>가장 <b>최근</b> 날짜</li>
 *   <li>같은 날이면 <b>직접 영향</b> 우선 — 업종 매핑(간접)보다 그 종목을 직접 가리키는 쪽</li>
 *   <li>그래도 같으면 토픽 id가 큰 것(최신)</li>
 * </ol>
 *
 * <p>SC-005가 "겹치는 종목의 100%에 캡션, 겹침이 없으면 0건"을 요구한다. 판정이 틀리면
 * 캡션이 뜨는지가 우연이 된다. DB·스프링에 의존하지 않는 순수 함수다(헌법 IX).
 */
public final class OverlapCaption {

    /** 거래량 급증일 — {@link VolumeRatio}가 {@code spike = true}로 판정한 날. */
    public record SpikeDay(LocalDate date, double volumeRatio, double changePct) {
    }

    /**
     * 관련 토픽 하루치.
     *
     * @param direct 토픽의 {@code impact}가 {@code direct}인가 — 화면에 배지로 나오는 값이다.
     *     {@code topic_company} 멤버십과 다르다(data-model.md §2-8이 impact를 지정)
     */
    public record TopicDay(long topicId, LocalDate date, String title, boolean direct) {
    }

    /** 001 계약 {@code Caption} 스키마. */
    public record Result(long topicId, LocalDate date, String title,
                         double volumeRatio, double changePct) {
    }

    private OverlapCaption() {
    }

    /**
     * @param topics 표시 구간 안의 관련 토픽(직접 ∪ 업종). 순서는 상관없다
     * @param spikes 표시 구간 안의 거래량 급증일. 순서는 상관없다
     * @return 겹치는 날이 없으면 {@code null} — 화면에 캡션을 그리지 않는다(SC-005)
     */
    public static Result of(Collection<TopicDay> topics, Collection<SpikeDay> spikes) {
        Objects.requireNonNull(topics, "topics");
        Objects.requireNonNull(spikes, "spikes");
        if (topics.isEmpty() || spikes.isEmpty()) {
            return null;
        }

        Map<LocalDate, SpikeDay> spikeByDate = new HashMap<>();
        for (SpikeDay s : spikes) {
            spikeByDate.put(s.date(), s);
        }

        TopicDay best = topics.stream()
                .filter(t -> spikeByDate.containsKey(t.date()))
                .max(Comparator.comparing(TopicDay::date)
                        .thenComparing(TopicDay::direct)          // false < true — 직접 영향이 뒤
                        .thenComparingLong(TopicDay::topicId))
                .orElse(null);

        if (best == null) {
            return null;
        }

        SpikeDay spike = spikeByDate.get(best.date());
        return new Result(best.topicId(), best.date(), best.title(),
                spike.volumeRatio(), spike.changePct());
    }
}
