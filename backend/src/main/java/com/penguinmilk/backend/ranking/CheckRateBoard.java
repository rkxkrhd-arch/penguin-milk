package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.scoring.CheckRate;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.SawAggregate;
import java.math.BigDecimal;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * {@code saw:agg} 키의 단일 소유자 — 전 사용자 확인율 집계 캐시 (012).
 *
 * <h2>왜 캐시가 필요한가</h2>
 *
 * 순위표의 확인율은 {@link OrderRepository#sawAggregateAll()}에서 온다. 그 쿼리는
 * {@code orders}를 {@code wallet}과 조인해 {@code group by}를 하고(009 FR-024가 플레이 지갑을
 * 거르려고 조인을 더했다), {@code orders}의 인덱스는 {@code (user_id, executed_at DESC)}뿐이라
 * <b>전량 스캔</b>이다.
 *
 * <p>그리고 이 경로를 타는 빈도가 셋 겹쳐 늘었다. 순위표 화면이 30초마다 폴링하고
 * ({@code frontend/src/lib/ranking.ts}), 무한 스크롤이라 <b>페이지를 넘길 때마다 같은 집계가
 * 한 번씩 더 돌며</b>({@link RankingService#board} 주석), 비로그인에도 열려 있다(AU-06).
 * 그래서 비용이 요청마다가 아니라 <b>페이지마다 × 방문자 전체</b>이고, 그 비용은 사용자 수가
 * 아니라 <b>누적 주문 건수</b>에 비례한다.
 *
 * <p>2026-09-22 실측: 주문 1만 건에서 랭킹 조회 p95 11ms, 5만 건에서 32ms, <b>10만 건에서
 * 1.95초</b>였고 초당 200건을 받아내지 못했다. 쿼리 하나는 19.55ms인데 그것을 초당 200번 돌려
 * postgres가 22코어 중 14개를 썼다 — DB가 느린 것이 아니라 <b>같은 전량 스캔을 반복하는
 * 구조</b>가 한계다(008 FR-021 목표는 p95 100ms). 측정 절차와 원시 결과는 {@code bench/}에 있다.
 *
 * <h2>TTL만 쓰고 명시적 무효화를 두지 않는다</h2>
 *
 * 체결할 때마다 지우는 쪽이 더 정확해 보인다. 그런데 이 값을 쓰는 화면은 순위표 하나이고
 * <b>그 화면 자체가 30초 폴링</b>이다 — 30초 늦게 반영되는 것과 폴링 주기가 같아서 사용자가
 * 구분할 수 없다. 개인 포트폴리오의 내 확인율은 이 경로가 아니라
 * {@code sawAggregate(userId)} 단건 쿼리라 즉시 반영된다.
 *
 * <p>무효화를 넣으면 {@code order} 패키지가 이 클래스를 알아야 하고, 체결 경로에 Redis 쓰기가
 * 하나 더 붙는다. 얻는 것이 사용자가 볼 수 없는 30초라 넣지 않았다.
 *
 * <h2>Redis 실패를 삼킨다</h2>
 *
 * {@code RedisFxGate}와 같은 정책이다. <b>캐시는 성능을 위한 것이지 정확성의 원천이 아니므로</b>
 * 못 읽거나 못 쓰면 DB가 답한다. 캐시 장애로 순위표가 죽으면 안 된다.
 *
 * <h2>직렬화</h2>
 *
 * {@code userId:sawSum:orderCount} 줄을 개행으로 이었다. JSON을 쓰지 않는 이유는 소비자가 이
 * 클래스 하나이고, 형식이 단순할수록 {@code redis-cli get saw:agg}로 눈에 보이기 때문이다.
 *
 * <p><b>확인율을 계산해서 담지 않고 입력 두 개를 담는다.</b> 파생 값을 저장하지 않는다는 규칙
 * (헌법 V)이고, 산식이 {@link CheckRate}에만 있어야 순위표와 성적표의 확인율이 갈리지 않는다.
 *
 * <p>깨진 줄은 건너뛴다 — 한 줄 때문에 전체를 버리면 캐시가 없는 것만 못하다.
 */
@Component
public class CheckRateBoard {

    public static final String KEY = "saw:agg";

    /** 순위표 폴링 주기와 같다. 이보다 길면 체결이 표에 늦게 뜨고, 짧으면 캐시가 일을 덜 한다. */
    static final Duration TTL = Duration.ofSeconds(30);

    private static final Logger log = LoggerFactory.getLogger(CheckRateBoard.class);

    private final OrderRepository orderRepository;
    private final StringRedisTemplate redis;

    public CheckRateBoard(OrderRepository orderRepository, StringRedisTemplate redis) {
        this.orderRepository = orderRepository;
        this.redis = redis;
    }

    /**
     * userId → 확인율(0~1).
     *
     * @return 주문이 없는 사용자는 <b>키가 없다</b> — 호출부가 그것을 화면 {@code —}로 읽는다.
     *         0%(확인 없이 산 사람)와 구분해야 한다
     */
    public Map<Long, BigDecimal> allCheckRates() {
        Map<Long, BigDecimal> cached = readCache();
        if (cached != null) {
            return cached;
        }
        Map<Long, BigDecimal> fresh = new LinkedHashMap<>();
        StringBuilder encoded = new StringBuilder();
        for (SawAggregate agg : orderRepository.sawAggregateAll()) {
            fresh.put(agg.userId(), CheckRate.of(agg.sawSum(), agg.orderCount()));
            encoded.append(agg.userId()).append(':')
                    .append(agg.sawSum()).append(':')
                    .append(agg.orderCount()).append('\n');
        }
        writeCache(encoded.toString());
        return fresh;
    }

    /** 캐시가 없거나 못 읽으면 {@code null} — 호출부가 DB로 내려간다. */
    private Map<Long, BigDecimal> readCache() {
        String raw;
        try {
            raw = redis.opsForValue().get(KEY);
        } catch (DataAccessException e) {
            log.warn("확인율 캐시를 읽지 못했다 — DB로 내려간다: {}", e.toString());
            return null;
        }
        if (raw == null) {
            return null;
        }
        Map<Long, BigDecimal> rates = new LinkedHashMap<>();
        for (String line : raw.split("\n")) {
            if (line.isBlank()) {
                continue;
            }
            String[] parts = line.split(":");
            try {
                rates.put(Long.parseLong(parts[0]),
                        CheckRate.of(Long.parseLong(parts[1]), Long.parseLong(parts[2])));
            } catch (RuntimeException e) {
                log.warn("확인율 캐시에 읽을 수 없는 줄이 있다 — 건너뛴다: {}", line);
            }
        }
        return rates;
    }

    private void writeCache(String encoded) {
        try {
            redis.opsForValue().set(KEY, encoded, TTL);
        } catch (DataAccessException e) {
            log.warn("확인율 캐시를 쓰지 못했다 — 다음 조회도 DB를 본다: {}", e.toString());
        }
    }
}
