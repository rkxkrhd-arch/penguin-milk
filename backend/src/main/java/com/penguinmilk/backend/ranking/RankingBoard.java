package com.penguinmilk.backend.ranking;

import java.util.Optional;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * {@code ranking:live} ZSET의 단일 소유자.
 *
 * <p>환율이 {@code fx}, 현재가가 {@code quote} 패키지 하나만 만지듯(헌법 VI) 랭킹 키도 여기서만 만진다.
 * 점수는 총 평가자산 원 단위이고, 그 값은 반드시 {@code AssetValuationService.valuate()}에서 온다 —
 * 여기서 다시 계산하지 않는다(NF-01·R-05). 이 클래스는 저장·삭제만 안다.
 *
 * <p>004가 랭킹 조회를 만들 때 이 클래스를 넓히면 된다. 지금 필요한 건 seed 적재와
 * 탈퇴 시 제거뿐이다(FR-009) — 탈퇴한 사람이 랭킹에 남아 있으면 없는 계정이 순위표에 뜬다.
 */
@Component
public class RankingBoard {

    public static final String KEY = "ranking:live";

    private final StringRedisTemplate redis;

    public RankingBoard(StringRedisTemplate redis) {
        this.redis = redis;
    }

    /** 총 평가자산을 점수로 올린다. 값은 AssetValuationService가 준 것이어야 한다. */
    public void put(long userId, long totalAssetKrw) {
        redis.opsForZSet().add(KEY, member(userId), totalAssetKrw);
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

    public long size() {
        Long size = redis.opsForZSet().zCard(KEY);
        return size == null ? 0L : size;
    }

    private static String member(long userId) {
        return String.valueOf(userId);
    }
}
