package com.penguinmilk.backend.ranking;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ZSetOperations;
import org.springframework.stereotype.Component;

/**
 * {@code ranking:live} ZSET과 {@code ranking:updated_at}의 단일 소유자.
 *
 * <p>환율이 {@code fx}, 현재가가 {@code quote} 패키지 하나만 만지듯(헌법 VI) 랭킹 키도 여기서만 만진다.
 * 점수는 총 평가자산 원 단위이고, 그 값은 반드시 {@code AssetValuationService.valuate()}에서 온다 —
 * 여기서 다시 계산하지 않는다(NF-01·R-05). 이 클래스는 저장·삭제·읽기만 안다.
 *
 * <p><b>갱신 시각을 쓰기와 묶어 둔 이유</b>(R-03) — 화면 헤더의 `갱신 HH:MM`은 응답 시각이 아니라
 * 점수가 마지막으로 움직인 시각이어야 한다. 스트림이 멈추면 그 시각이 그대로 드러나는 것이
 * 의도된 동작이고(spec Edge Cases "별도 오류 화면 없음"), 응답 시각을 넣으면 지연이 숨겨진다.
 * ZSET에는 시각을 담을 자리가 없어 키를 하나 더 뒀다. 쓰는 곳마다 잊지 않도록 {@code put}·
 * {@code putAll} 안에서 함께 쓴다 — 007 스트림도 같은 키를 쓴다({@code contracts/internal.md §1}).
 *
 * <p>{@code remove}는 갱신 시각을 건드리지 않는다. 탈퇴는 순위 재계산이 아니라 정리다.
 */
@Component
public class RankingBoard {

    public static final String KEY = "ranking:live";

    /** 마지막 ZSET 쓰기 시각(epochSeconds). TTL 없음 — 축출되면 갱신 시각이 사라진다. */
    public static final String KEY_UPDATED_AT = "ranking:updated_at";

    private static final Logger log = LoggerFactory.getLogger(RankingBoard.class);

    private final StringRedisTemplate redis;
    private final Clock clock;

    public RankingBoard(StringRedisTemplate redis, Clock clock) {
        this.redis = redis;
        this.clock = clock;
    }

    /** ZSET 한 줄 — 사용자와 그 점수(총 평가자산 원 단위). */
    public record Entry(long userId, long totalAssetKrw) {
    }

    /** 총 평가자산을 점수로 올린다. 값은 AssetValuationService가 준 것이어야 한다. */
    public void put(long userId, long totalAssetKrw) {
        redis.opsForZSet().add(KEY, member(userId), totalAssetKrw);
        touch();
    }

    /**
     * 여러 사용자를 한 번에 올린다 — 전체 재계산·스냅샷 복원용. ZADD 한 번이다.
     * 비어 있으면 아무것도 하지 않는다(갱신 시각도 건드리지 않는다 — 바뀐 것이 없다).
     */
    public void putAll(Map<Long, Long> scoreByUserId) {
        if (scoreByUserId.isEmpty()) {
            return;
        }
        Set<ZSetOperations.TypedTuple<String>> tuples = new LinkedHashSet<>();
        scoreByUserId.forEach((userId, score) ->
                tuples.add(ZSetOperations.TypedTuple.of(member(userId), (double) score)));
        redis.opsForZSet().add(KEY, tuples);
        touch();
    }

    /**
     * 스냅샷으로 되살린다 — 갱신 시각을 <b>지금이 아니라 그 스냅샷 시각으로</b> 쓴다(FR-009).
     *
     * <p>{@link #putAll}을 쓰면 갱신 시각이 "지금"이 되어, 몇 시간 전 값을 방금 계산한 것처럼
     * 보이게 한다. 복원된 순위는 그 시각의 진실이므로 화면도 그렇게 읽어야 한다 —
     * 그래야 사용자가 "언제 기준인지"를 보고 판단할 수 있다.
     */
    public void restore(Map<Long, Long> scoreByUserId, Instant asOf) {
        if (scoreByUserId.isEmpty()) {
            return;
        }
        Set<ZSetOperations.TypedTuple<String>> tuples = new LinkedHashSet<>();
        scoreByUserId.forEach((userId, score) ->
                tuples.add(ZSetOperations.TypedTuple.of(member(userId), (double) score)));
        redis.opsForZSet().add(KEY, tuples);
        redis.opsForValue().set(KEY_UPDATED_AT, String.valueOf(asOf.getEpochSecond()));
        log.info("스냅샷으로 순위표 복원: {}명, 기준 {}", scoreByUserId.size(), asOf);
    }

    /** 탈퇴·삭제 시 순위표에서 지운다. 없던 사람이어도 조용히 지나간다. */
    public void remove(long userId) {
        redis.opsForZSet().remove(KEY, member(userId));
    }

    /** 등재된 점수. 없으면 비어 있다. */
    public Optional<Long> score(long userId) {
        Double score = redis.opsForZSet().score(KEY, member(userId));
        return Optional.ofNullable(score).map(Double::longValue);
    }

    /**
     * 전체를 점수 내림차순으로 읽는다 — 004 랭킹 조회의 입력(R-02).
     *
     * <p>창 조회({@code ZREVRANGE 0 9} + {@code ZREVRANK me})가 아니라 전량인 이유는 동점 규칙이다.
     * ZSET의 동점 순서는 멤버 문자열 순인데 FR-001은 확인율 → 닉네임으로 가르라고 한다.
     * 게다가 동점은 예외가 아니라 기본값이다 — 거래가 없는 사용자는 전부 정확히 시드 금액이다.
     * 사용자 수백 규모(§14)에서 전량은 수 ms다.
     *
     * <p>멤버가 숫자가 아니면(있을 수 없지만) 건너뛰고 경고만 남긴다 — 한 줄 때문에 순위표
     * 전체가 죽는 것이 더 나쁘다.
     */
    public List<Entry> all() {
        Set<ZSetOperations.TypedTuple<String>> tuples = redis.opsForZSet().reverseRangeWithScores(KEY, 0, -1);
        if (tuples == null || tuples.isEmpty()) {
            return List.of();
        }
        List<Entry> entries = new ArrayList<>(tuples.size());
        for (ZSetOperations.TypedTuple<String> tuple : tuples) {
            String value = tuple.getValue();
            Double score = tuple.getScore();
            if (value == null || score == null) {
                continue;
            }
            try {
                entries.add(new Entry(Long.parseLong(value), score.longValue()));
            } catch (NumberFormatException e) {
                log.warn("ranking:live에 숫자가 아닌 멤버가 있다 — 건너뛴다: {}", value);
            }
        }
        // reverseRange가 이미 내림차순이지만 순서를 계약으로 삼지 않는다 — 정렬은 RankingOrder가 다시 한다.
        entries.sort(Comparator.comparingLong(Entry::totalAssetKrw).reversed());
        return entries;
    }

    public long size() {
        Long size = redis.opsForZSet().zCard(KEY);
        return size == null ? 0L : size;
    }

    /** 마지막 갱신 시각. 키가 없거나 손상됐으면 비어 있다 — 호출부가 스냅샷 시각으로 대체한다. */
    public Optional<Instant> updatedAt() {
        String raw = redis.opsForValue().get(KEY_UPDATED_AT);
        if (raw == null || raw.isBlank()) {
            return Optional.empty();
        }
        try {
            return Optional.of(Instant.ofEpochSecond(Long.parseLong(raw.trim())));
        } catch (NumberFormatException e) {
            log.warn("ranking:updated_at 형식이 아니다 — 없는 것으로 본다: {}", raw);
            return Optional.empty();
        }
    }

    private void touch() {
        redis.opsForValue().set(KEY_UPDATED_AT, String.valueOf(clock.instant().getEpochSecond()));
    }

    private static String member(long userId) {
        return String.valueOf(userId);
    }
}
