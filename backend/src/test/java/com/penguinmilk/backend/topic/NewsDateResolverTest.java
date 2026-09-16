package com.penguinmilk.backend.topic;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.util.Optional;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

/**
 * {@link NewsDateResolver} — 005 T008 (FR-011).
 *
 * <p>이 값이 틀려도 <b>화면은 그럴듯하게 그려진다</b> — 지구본이 돌고 툴팁이 뜨는데
 * 건수만 전부 0이다. 그래서 단위 테스트가 필요하다.
 *
 * <p>{@code @Transactional}로 각 테스트가 롤백되므로 seed를 건드려도 다음 테스트에 새지 않는다.
 */
@SpringBootTest
@ActiveProfiles("seed")
@Transactional
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class NewsDateResolverTest extends PostgresRedisContainers {

    @Autowired
    private NewsDateResolver resolver;

    @Autowired
    private EntityManager em;

    private void insertTopic(LocalDate on, String industry) {
        boolean labelled = industry != null;
        em.createNativeQuery("""
                insert into topic (cluster_id, country_code, occurred_on, industry, direction, impact, confidence)
                values (:cid, 'kr', :on, :ind, :dir, :imp, :conf)
                """)
                .setParameter("cid", "t-" + on + "-" + industry + "-" + System.nanoTime())
                .setParameter("on", on)
                .setParameter("ind", industry)
                .setParameter("dir", labelled ? "up" : null)
                .setParameter("imp", labelled ? "direct" : null)
                .setParameter("conf", labelled ? 0.9 : null)
                .executeUpdate();
        em.flush();
    }

    private void deleteAllTopics() {
        em.createNativeQuery("delete from topic_company").executeUpdate();
        em.createNativeQuery("delete from topic_article").executeUpdate();
        em.createNativeQuery("delete from topic_keyword").executeUpdate();
        em.createNativeQuery("delete from topic").executeUpdate();
        em.flush();
    }

    @Test
    @DisplayName("적재된 것 중 가장 최근 날짜를 돌려준다 — 오늘 배치가 끝났으면 오늘")
    void picksLatest() {
        deleteAllTopics();
        LocalDate today = LocalDate.now();
        insertTopic(today.minusDays(3), "auto");
        insertTopic(today, "semiconductor");

        assertThat(resolver.resolve()).contains(today);
    }

    @Test
    @DisplayName("오늘 배치가 아직이면 직전 적재일이 나온다 — 조건문 없이 max 하나로 성립한다")
    void fallsBackToPreviousDay() {
        deleteAllTopics();
        LocalDate today = LocalDate.now();
        insertTopic(today.minusDays(1), "semiconductor");

        assertThat(resolver.resolve()).contains(today.minusDays(1));
    }

    @Test
    @DisplayName("업종 라벨 없는 토픽은 max를 끌어올리지 못한다 — 그 행이 이기면 전 국가 0건인 날이 뽑힌다")
    void unlabelledTopicDoesNotWin() {
        deleteAllTopics();
        LocalDate today = LocalDate.now();
        insertTopic(today.minusDays(1), "semiconductor"); // 노출 가능한 마지막 날
        insertTopic(today, null); // 라벨 없음 — 저장되되 미노출(007 FR-014)

        // 오늘이 아니라 어제여야 한다. 오늘이 나오면 화면이 "오늘 0건"으로 그려진다.
        assertThat(resolver.resolve()).contains(today.minusDays(1));
    }

    @Test
    @DisplayName("토픽이 하나도 없으면 비어 있다 — 없는 날짜를 오늘로 지어내지 않는다")
    void emptyWhenNoTopics() {
        deleteAllTopics();

        Optional<LocalDate> resolved = resolver.resolve();

        assertThat(resolved).isEmpty();
    }

    // ── 009 S21 · FR-009·FR-011 — 요청이 날짜를 주면 그 날짜 그대로 ──

    @Test
    @DisplayName("009 — 요청한 날짜는 토픽이 없어도 그대로다 (미생성 날짜도 404가 아니라 그 날짜)")
    void requestedDateIsReturnedAsIs() {
        deleteAllTopics();
        LocalDate requested = LocalDate.of(2020, 3, 13);
        insertTopic(LocalDate.now(), "semiconductor"); // 최신 적재일이 따로 있어도 요청이 이긴다

        assertThat(resolver.resolve(requested)).contains(requested);
    }

    @Test
    @DisplayName("009 — 날짜를 주지 않으면(null) 종전과 같이 적재된 최신 날짜다")
    void nullRequestFallsBackToLatest() {
        deleteAllTopics();
        insertTopic(LocalDate.now().minusDays(2), "auto");

        assertThat(resolver.resolve(null)).contains(LocalDate.now().minusDays(2));
        assertThat(resolver.resolve(null)).isEqualTo(resolver.resolve());
    }
}
