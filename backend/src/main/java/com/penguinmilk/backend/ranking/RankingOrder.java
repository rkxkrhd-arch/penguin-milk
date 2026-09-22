package com.penguinmilk.backend.ranking;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.springframework.lang.Nullable;

/**
 * 순위 정렬과 화면에 보낼 페이지 잘라내기 (FR-001·002). <b>순수 함수</b> — 조회는 호출부가 한다.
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

    /** 한 페이지 행 수 기본값 (FR-002 Assumptions). 좁은 폭 한 화면에 여덟 행쯤이라 서너 화면이다. */
    public static final int DEFAULT_LIMIT = 30;

    /** 한 페이지 상한. 넘으면 {@code VALIDATION} — 페이지네이션을 우회해 전량을 받아 가지 못하게 한다. */
    public static final int MAX_LIMIT = 50;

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
     * 화면에 보낼 한 페이지.
     *
     * @param items      이 페이지의 행들. {@code rank}는 <b>전체 순위 그대로</b>이고 페이지 안에서
     *                   다시 매기지 않는다 — 두 번째 페이지의 첫 행은 31위다
     * @param me         내 행. <b>어느 페이지를 잘라도 함께 나간다</b>(SC-001) — 화면이 목록 밖에
     *                   고정해 그리기 때문이다. 목록에 내가 없거나 비로그인이면 {@code null}
     * @param nextCursor 다음 페이지를 부를 커서. 더 없으면 {@code null}
     */
    public record Page(List<Ranked> items, @Nullable Ranked me, @Nullable String nextCursor) {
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
     * 커서가 가리키는 자리부터 {@code limit}행을 잘라낸다 (FR-002 개정 2026-09-21, research R-16).
     *
     * <p><b>자르는 규칙이 줄 세우는 규칙과 같다.</b> 커서에는 마지막 행의 정렬 키가 들어 있고
     * 여기서는 {@link #ORDER}로 <b>그 키보다 뒤에 오는 첫 자리</b>를 찾는다 — 자리 번호로 끊으면
     * 그사이 한 명이 올라오는 것만으로 다음 페이지 전체가 밀려 같은 사람이 두 번 나온다.
     *
     * <p><b>내 행은 페이지와 무관하게 늘 찾는다.</b> 100등이어도 자기 행이 보여야 하는데(SC-001)
     * 그 자리를 목록 안에서 만들지 않고 화면이 고정된 한 줄로 그리기 때문이다.
     *
     * <p>찾기는 앞에서부터 훑는다. 목록이 정렬돼 있어 이분 탐색도 되지만, 사용자 수백 규모(§14)에서
     * 얻는 것이 없고 <b>정렬이 조금이라도 어긋났을 때 조용히 틀린 자리를 주는</b> 쪽이 더 나쁘다.
     *
     * @param cursor 앞 페이지의 {@code nextCursor}. {@code null}이면 1위부터. 깨졌으면 {@code VALIDATION}
     * @param limit  호출부가 이미 1~{@value #MAX_LIMIT}로 검증한 값
     */
    public static Page page(List<Ranked> ranked, @Nullable String cursor, int limit,
            @Nullable Long meUserId) {
        Ranked me = null;
        if (meUserId != null) {
            for (Ranked r : ranked) {
                if (r.userId() == meUserId) {
                    me = r;
                    break;
                }
            }
        }

        int from = cursor == null ? 0 : firstAfter(ranked, RankingCursor.decode(cursor));
        int to = Math.min(ranked.size(), from + limit);
        List<Ranked> items = List.copyOf(ranked.subList(from, to));

        // 마지막 페이지에는 커서를 달지 않는다 — 화면이 `더 없음`을 이 null 하나로 읽는다.
        String nextCursor = to < ranked.size() && !items.isEmpty()
                ? RankingCursor.encode(items.get(items.size() - 1))
                : null;
        return new Page(items, me, nextCursor);
    }

    /**
     * 커서의 정렬 키보다 뒤에 오는 첫 자리. 목록이 그 순서로 정렬돼 있으므로 곧 다음 페이지의 시작이다.
     *
     * <p>커서가 가리키던 사람이 사라졌어도(탈퇴·평가 실패) 성립한다 — 찾는 것은 그 사람이 아니라
     * <b>그 자리</b>다. 그래서 커서에 담긴 {@code userId}는 비교에 쓰지 않는다.
     */
    private static int firstAfter(List<Ranked> ranked, Row cursor) {
        for (int i = 0; i < ranked.size(); i++) {
            if (ORDER.compare(rowOf(ranked.get(i)), cursor) > 0) {
                return i;
            }
        }
        return ranked.size();
    }

    private static Row rowOf(Ranked r) {
        return new Row(r.userId(), r.nickname(), r.totalAssetKrw(), r.checkRate());
    }
}
