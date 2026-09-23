package com.penguinmilk.backend.search;

import com.penguinmilk.backend.company.CompanyTopicService.KeywordChip;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * {@code search:spiking:<날짜>} 키의 단일 소유자 — 급증 키워드 상위 N 캐시 (S15P21E103-293).
 *
 * <h2>왜 캐시가 필요한가</h2>
 *
 * {@link SearchRepository#findSpikingKeywords}는 90일치 {@code keyword_daily}를 집계한다. 009 백필이
 * 그 표를 2020년부터 205만 행으로 채운 뒤로 90일 창이 384,397행이 됐고, 조인과 집계가 디스크로
 * 넘쳐 {@code /api/keywords/trending}이 p95 <b>925ms</b>였다(2026-09-23 pma 실측). 뉴스 화면의
 * 좌측 지표 열은 넷이 다 올 때까지 통째로 기다리는데({@code news/page.tsx}, 카드가 하나씩 오면
 * 레이아웃이 튀어서), 셋은 30ms 안에 오고 이것 하나가 925ms라 열 전체가 1초를 기다렸다.
 *
 * <p>그런데 <b>결과는 하루 동안 모든 사용자에게 같다.</b> {@code keyword_daily}는 05:30 배치에서만
 * 바뀌고 파라미터는 상위 몇 개를 자를지뿐이다. 그래서 상위 {@value #CACHED_CAP}개를 한 번 구해
 * 두고 잘라 준다. 2글자 검색어(-292)에서 캐시를 고르지 않은 이유(검색어마다 답이 다르고 첫
 * 사용자가 매일 0.9초)가 여기서는 성립하지 않는다.
 *
 * <h2>부르는 곳이 둘이라 컴포넌트로 뺐다</h2>
 *
 * {@link TrendingKeywordService}(첫 화면 칩)와 {@link SearchService}(검색 0건 제안)가 같은 쿼리를
 * 쓴다. 005 SC-010이 "첫 화면 칩과 검색 제안이 100% 일치한다"를 요구하므로 <b>둘이 같은 캐시를
 * 읽어야</b> 한다. 한쪽만 캐시하면 TTL 동안 둘이 갈린다.
 *
 * <h2>키에 날짜를 넣는다</h2>
 *
 * 창의 기준일이 KST 자정에 바뀐다. 키가 하나면 자정 직후 TTL이 남은 동안 어제 창의 답을 준다.
 * 날짜를 키에 넣으면 새 날의 첫 요청이 자연히 미스가 된다. 어제 키는 TTL로 사라진다.
 *
 * <h2>TTL만 쓰고 명시적 무효화를 두지 않는다</h2>
 *
 * {@code CheckRateBoard}(012)와 같은 정책이다. 원천이 하루 한 번 배치라 무효화할 사건이
 * 배치 완료 하나인데, 그 신호를 받으려면 007과 배선을 새로 깔아야 한다. 10분 늦게 반영되는 것과
 * 비교해 얻는 것이 작다. {@value #TTL}은 "배치가 끝난 뒤 첫 화면에 새 칩이 뜨기까지"의 상한이다.
 *
 * <h2>Redis 실패를 삼킨다</h2>
 *
 * {@code RedisFxGate}·{@code CheckRateBoard}와 같다. 캐시는 성능을 위한 것이지 정확성의 원천이
 * 아니므로 못 읽거나 못 쓰면 DB가 답한다. 캐시 장애로 첫 화면이 죽으면 안 된다.
 *
 * <h2>직렬화</h2>
 *
 * {@code id:term} 줄을 개행으로 이었다. {@code redis-cli get}으로 눈에 보이는 것이 JSON보다 낫고,
 * 소비자가 이 클래스 하나다. {@code term}에 콜론이 들어갈 수 있으므로 <b>첫 콜론에서만</b> 가른다.
 * 깨진 줄은 건너뛴다. 빈 결과("급증 키워드 없음")도 빈 문자열로 캐시한다 — 그날 첫 화면이
 * 매번 DB를 치는 것을 막는다. 순서가 곧 순위이므로 줄 순서를 지킨다.
 */
@Component
public class SpikingKeywordBoard {

    public static final String KEY_PREFIX = "search:spiking:";

    /** 배치(05:30) 뒤 첫 화면에 새 칩이 뜨기까지의 상한. 원천이 하루 한 번 바뀌므로 이만큼이면 충분하다. */
    static final Duration TTL = Duration.ofMinutes(10);

    /**
     * 캐시에 담는 개수. 두 호출자 상한의 최댓값이어야 어느 쪽이 먼저 채워도 다른 쪽이 자를 수 있다
     * — 트렌딩 카드 {@value TrendingKeywordService#MAX_LIMIT}, 0건 제안 {@value SearchService#SUGGESTIONS}.
     */
    static final int CACHED_CAP = Math.max(TrendingKeywordService.MAX_LIMIT, SearchService.SUGGESTIONS);

    private static final Logger log = LoggerFactory.getLogger(SpikingKeywordBoard.class);

    private final SearchRepository searchRepository;
    private final StringRedisTemplate redis;

    public SpikingKeywordBoard(SearchRepository searchRepository, StringRedisTemplate redis) {
        this.searchRepository = searchRepository;
        this.redis = redis;
    }

    public static String key(LocalDate today) {
        return KEY_PREFIX + today;
    }

    /**
     * 기준일 {@code today}의 급증 키워드 상위 {@code cap}개. 순위 순이다.
     *
     * @param today 창의 기준일. 컨트롤러가 KST로 고정한 값이어야 한다(존 문제는
     *     {@link SearchRepository#findDailyCounts} 참고)
     * @param cap 상위 몇 개. {@value #CACHED_CAP}보다 크면 그만큼만 온다
     * @return 급증 키워드가 없으면 빈 목록 — 화면이 카드를 통째로 숨긴다(FR-026)
     */
    public List<KeywordChip> top(LocalDate today, int cap) {
        List<KeywordChip> all = readCache(today);
        if (all == null) {
            all = searchRepository.findSpikingKeywords(today, SearchService.TREND_DAYS,
                            SearchService.SUGGESTION_RECENT_DAYS, CACHED_CAP)
                    .stream()
                    .map(k -> new KeywordChip(k.getId(), k.getTerm()))
                    .toList();
            writeCache(today, all);
        }
        return all.size() <= cap ? all : List.copyOf(all.subList(0, cap));
    }

    /** 캐시가 없거나 못 읽으면 {@code null} — 호출부가 DB로 내려간다. 빈 문자열은 "없음"이라는 답이다. */
    private List<KeywordChip> readCache(LocalDate today) {
        String raw;
        try {
            raw = redis.opsForValue().get(key(today));
        } catch (DataAccessException e) {
            log.warn("급증 키워드 캐시를 읽지 못했다 — DB로 내려간다: {}", e.toString());
            return null;
        }
        if (raw == null) {
            return null;
        }
        List<KeywordChip> chips = new ArrayList<>();
        for (String line : raw.split("\n")) {
            if (line.isBlank()) {
                continue;
            }
            String[] parts = line.split(":", 2);
            try {
                chips.add(new KeywordChip(Long.parseLong(parts[0]), parts[1]));
            } catch (RuntimeException e) {
                log.warn("급증 키워드 캐시에 읽을 수 없는 줄이 있다 — 건너뛴다: {}", line);
            }
        }
        return chips;
    }

    private void writeCache(LocalDate today, List<KeywordChip> chips) {
        StringBuilder encoded = new StringBuilder();
        for (KeywordChip chip : chips) {
            encoded.append(chip.id()).append(':').append(chip.term()).append('\n');
        }
        try {
            redis.opsForValue().set(key(today), encoded.toString(), TTL);
        } catch (DataAccessException e) {
            log.warn("급증 키워드 캐시를 쓰지 못했다 — 다음 조회도 DB를 본다: {}", e.toString());
        }
    }
}
