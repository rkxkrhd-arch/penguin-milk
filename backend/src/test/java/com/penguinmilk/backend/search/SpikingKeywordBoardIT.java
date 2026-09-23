package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.company.CompanyTopicService.KeywordChip;
import com.penguinmilk.backend.fx.FxStaleRule;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.time.LocalDate;
import java.util.List;
import java.util.Properties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * S15P21E103-293 — 급증 키워드 캐시. <b>값이 SQL과 같고, 두 번째 조회부터 SQL을 치지 않는다.</b>
 *
 * <p>{@code CheckRateBoardIT}(012)와 같은 짜임이다. 시간을 재지 않는다 — 캐시가 실제로 일을 하는지는
 * Redis 명령 호출 수로 본다. 캐시 히트면 {@code GET} 하나이고 {@code SET}이 없어야 한다.
 *
 * <p>시드의 {@code keyword_daily}는 {@code current_date} 기준 상대 날짜라 오늘 기준 창에 급증
 * 키워드가 있다. 그래서 빈 목록끼리 같다고 통과하는 헐거운 검증이 아니다.
 */
@SpringBootTest
@ActiveProfiles("seed")
class SpikingKeywordBoardIT extends PostgresRedisContainers {

    private static final LocalDate TODAY = LocalDate.now(FxStaleRule.KST);

    @Autowired
    private SpikingKeywordBoard board;

    @Autowired
    private SearchRepository searchRepository;

    @Autowired
    private TrendingKeywordService trendingKeywordService;

    @Autowired
    private StringRedisTemplate redis;

    @BeforeEach
    void clearCache() {
        redis.delete(SpikingKeywordBoard.key(TODAY));
    }

    @Test
    void firstCallFillsCache_secondCallReadsIt() {
        List<KeywordChip> first = board.top(TODAY, SpikingKeywordBoard.CACHED_CAP);

        assertThat(first).as("시드에 급증 키워드가 있어야 이 검증이 의미 있다").isNotEmpty();
        assertThat(redis.hasKey(SpikingKeywordBoard.key(TODAY))).as("첫 조회가 캐시를 채운다").isTrue();
        assertThat(board.top(TODAY, SpikingKeywordBoard.CACHED_CAP)).isEqualTo(first);
    }

    /** 캐시가 SQL과 같은 값을 같은 순서로 줘야 한다 — 순서가 곧 순위다. */
    @Test
    void cachedValuesEqualTheSqlInOrder() {
        List<KeywordChip> fromSql = searchRepository
                .findSpikingKeywords(TODAY, SearchService.TREND_DAYS,
                        SearchService.SUGGESTION_RECENT_DAYS, SpikingKeywordBoard.CACHED_CAP)
                .stream()
                .map(k -> new KeywordChip(k.getId(), k.getTerm()))
                .toList();

        assertThat(board.top(TODAY, SpikingKeywordBoard.CACHED_CAP))
                .as("캐시 미스 — DB에서 온 값").containsExactlyElementsOf(fromSql);
        assertThat(board.top(TODAY, SpikingKeywordBoard.CACHED_CAP))
                .as("캐시 히트 — 직렬화를 왕복한 값").containsExactlyElementsOf(fromSql);
    }

    /** 첫 화면 칩과 검색 0건 제안이 같은 캐시를 읽는다(005 SC-010). 제안은 상위 3개의 접두다. */
    @Test
    void trendingChipsAndSuggestionsShareOneRanking() {
        List<KeywordChip> chips = trendingKeywordService.trending(TrendingKeywordService.MAX_LIMIT);
        List<KeywordChip> suggestions = board.top(TODAY, SearchService.SUGGESTIONS);

        assertThat(suggestions).hasSizeLessThanOrEqualTo(SearchService.SUGGESTIONS);
        assertThat(chips).startsWith(suggestions.toArray(KeywordChip[]::new));
    }

    /** 캐시는 성능을 위한 것이지 정확성의 원천이 아니다. 키가 사라지면 DB가 답해야 한다. */
    @Test
    void survivesCacheLoss_fallsBackToDatabase() {
        List<KeywordChip> warm = board.top(TODAY, SpikingKeywordBoard.CACHED_CAP);

        redis.delete(SpikingKeywordBoard.key(TODAY));

        assertThat(board.top(TODAY, SpikingKeywordBoard.CACHED_CAP)).isEqualTo(warm);
    }

    @Test
    void secondCallIssuesNoWrite() {
        board.top(TODAY, 5);

        resetStats();
        board.top(TODAY, 5);

        assertThat(callsOf("get")).as("캐시 히트는 GET 하나").isEqualTo(1);
        assertThat(callsOf("set")).as("히트에 SET이 있으면 캐시가 일을 안 하는 것").isZero();
    }

    /** 키에 날짜가 들어간다 — 자정이 지나면 어제 캐시를 주지 않고 새 창을 계산해야 한다. */
    @Test
    void keyCarriesTheDate_soANewDayMisses() {
        board.top(TODAY, 5);
        LocalDate tomorrow = TODAY.plusDays(1);

        assertThat(redis.hasKey(SpikingKeywordBoard.key(tomorrow))).isFalse();
        board.top(tomorrow, 5);
        assertThat(redis.hasKey(SpikingKeywordBoard.key(tomorrow))).isTrue();
    }

    /** 손상된 줄 하나 때문에 캐시 전체를 버리면 캐시가 없는 것만 못하다. 콜론이 든 term도 살아야 한다. */
    @Test
    void skipsUnparsableLines_andKeepsColonsInTerms() {
        board.top(TODAY, 5);
        String sound = redis.opsForValue().get(SpikingKeywordBoard.key(TODAY));
        assertThat(sound).isNotNull();

        redis.opsForValue().set(SpikingKeywordBoard.key(TODAY),
                "이건:숫자가:아니다\n999:콜론:든:이름\n" + sound);

        List<KeywordChip> chips = board.top(TODAY, SpikingKeywordBoard.CACHED_CAP);
        assertThat(chips).as("깨진 줄만 건너뛰고 나머지는 살려야 한다").isNotEmpty();
        assertThat(chips.getFirst()).isEqualTo(new KeywordChip(999L, "콜론:든:이름"));
    }

    private void resetStats() {
        redis.execute((RedisCallback<Object>) connection -> {
            connection.serverCommands().resetConfigStats();
            return null;
        });
    }

    private long callsOf(String command) {
        Properties stats = redis.execute((RedisCallback<Properties>) connection ->
                connection.serverCommands().info("commandstats"));
        String line = stats == null ? null : stats.getProperty("cmdstat_" + command);
        if (line == null) {
            return 0;
        }
        for (String part : line.split(",")) {
            if (part.startsWith("calls=")) {
                return Long.parseLong(part.substring("calls=".length()));
            }
        }
        return 0;
    }
}
