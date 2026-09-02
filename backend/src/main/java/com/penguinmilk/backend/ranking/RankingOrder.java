package com.penguinmilk.backend.ranking;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.springframework.lang.Nullable;

/**
 * 순위 정렬과 화면에 보낼 창 잘라내기 (FR-001·002). <b>순수 함수</b> — 조회는 호출부가 한다.
 *
 * <p><b>이 클래스가 있는 이유는 동점이다.</b> ZSET의 동점 순서는 멤버 문자열(userId) 순인데
 * FR-001은 확인율 내림차순 → 닉네임 오름차순으로 가르라고 한다. 그리고 동점은 예외가 아니라
 * 기본값이다 — 거래가 없는 사용자는 전부 정확히 시드 금액(₩10,000,000)이다. 그래서 Redis에서
 * 전량을 읽어 여기서 다시 정렬한다(R-02).
 *
 * <p><b>확인율은 자산 순서를 뒤집지 못한다.</b> 정렬 1순위는 언제나 총 평가자산이고 확인율은
 * 동점일 때만 관여한다 — SC-004가 "정렬에 확인율이 영향을 준 사례 0건"을 요구하는 것이 이 뜻이다.
 * 확인율은 나란히 보여 주는 값이지 줄을 세우는 값이 아니다(`spec/plan.md §8-2`).
 *
 * <p>확인율 {@code null}(주문 0건)은 <b>최후</b>다. 0%(사고도 아무것도 확인하지 않음)와 다르다.
 */
public final class RankingOrder {

    /** 상위 몇 명을 항상 보여 주는가 (FR-002 기본값). */
    public static final int TOP_N = 10;

    /** 내 순위 위아래로 몇 행을 함께 보여 주는가 (FR-002). */
    public static final int AROUND = 3;

    /**
     * 닉네임 오름차순은 코드포인트 순이다. 스펙이 콜레이션을 정하지 않았고(FR-001 "닉네임 오름차순"),
     * 이 자리는 동점의 동점을 가르는 마지막 손잡이라 <b>결정적이기만 하면</b> 된다.
     * 한글·영문·숫자가 섞여 사람이 기대하는 순서와 다를 수 있지만, 같은 입력이면 같은 순위가 나온다.
     */
    private static final Comparator<Row> ORDER = Comparator
            .comparingLong(Row::totalAssetKrw).reversed()
            .thenComparing(Row::checkRate, Comparator.nullsLast(Comparator.<BigDecimal>reverseOrder()))
            .thenComparing(Row::nickname, Comparator.naturalOrder());

    private RankingOrder() {
    }

    /**
     * 정렬 입력 한 줄 — ZSET 점수 + 닉네임 + 확인율.
     *
     * @param totalAssetKrw {@code ranking:live}의 점수. 여기서 계산하지 않는다(NF-01)
     * @param checkRate     소수. 주문 0건이면 {@code null}
     */
    public record Row(long userId, String nickname, long totalAssetKrw, @Nullable BigDecimal checkRate) {
    }

    /** 순위가 붙은 줄. 동점이어도 순위는 1씩 갈린다(FR-001). */
    public record Ranked(int rank, long userId, String nickname, long totalAssetKrw,
            @Nullable BigDecimal checkRate) {
    }

    /**
     * 화면에 보낼 세 조각.
     *
     * @param me     내 행. 목록에 내가 없으면 {@code null}
     * @param around 내 순위 ±{@value #AROUND}. 내가 {@code top} 안이거나 내가 없으면 빈 목록.
     *               {@code top}과 겹치는 구간은 빼서 같은 행을 두 번 보내지 않는다
     */
    public record Slice(@Nullable Ranked me, List<Ranked> top, List<Ranked> around) {
    }

    /** 정렬해 1위부터 순위를 붙인다. */
    public static List<Ranked> rank(List<Row> rows) {
        List<Row> sorted = new ArrayList<>(rows);
        sorted.sort(ORDER);

        List<Ranked> ranked = new ArrayList<>(sorted.size());
        for (int i = 0; i < sorted.size(); i++) {
            Row r = sorted.get(i);
            ranked.add(new Ranked(i + 1, r.userId(), r.nickname(), r.totalAssetKrw(), r.checkRate()));
        }
        return ranked;
    }

    /**
     * 상위 N + 내 주변을 잘라낸다.
     *
     * <p>100등이어도 첫 화면에 자기 행이 있어야 한다(SC-001) — 그래서 상위와 내 주변을 함께 보낸다.
     * 사이는 화면이 {@code ···}로 압축한다.
     */
    public static Slice slice(List<Ranked> ranked, @Nullable Long meUserId) {
        List<Ranked> top = ranked.subList(0, Math.min(TOP_N, ranked.size()));

        Ranked me = null;
        if (meUserId != null) {
            for (Ranked r : ranked) {
                if (r.userId() == meUserId) {
                    me = r;
                    break;
                }
            }
        }

        if (me == null || me.rank() <= TOP_N) {
            return new Slice(me, List.copyOf(top), List.of());
        }

        // 창은 1-based 순위로 계산하고 top과 겹치는 앞부분을 잘라낸다.
        int fromRank = Math.max(TOP_N + 1, me.rank() - AROUND);
        int toRank = Math.min(ranked.size(), me.rank() + AROUND);
        return new Slice(me, List.copyOf(top), List.copyOf(ranked.subList(fromRank - 1, toRank)));
    }
}
