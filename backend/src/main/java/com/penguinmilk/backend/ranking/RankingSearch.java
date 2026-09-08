package com.penguinmilk.backend.ranking;

import java.util.List;
import java.util.Locale;

/**
 * 닉네임 부분 일치로 사람을 찾는다 (FR-010·011 — {@code GET /api/ranking/search}).
 * <b>순수 함수</b> — 조회는 호출부가 한다. {@link RankingOrder} 옆에 같은 이유로 있다.
 *
 * <p><b>왜 이미 매겨진 순위 목록을 걸러 내는가.</b> 검색 결과의 행은 랭킹 표의 행과 같은 것이어야
 * 한다 — 순위·자산·수익률·확인율이 표에서 본 값과 다르면 사용자는 둘 중 어느 쪽을 믿어야 할지
 * 모른다(NF-01). {@code users} 테이블을 따로 조회해 순위를 다시 계산하는 길도 있지만, 그러면
 * 총 평가자산 산식이 이 패키지에 한 번 더 생긴다(package-info의 첫 규칙).
 *
 * <p><b>결과 안에서 순위를 다시 매기지 않는다.</b> 입력이 전체 순위 오름차순이므로 걸러 낸
 * 결과도 그 순서 그대로다 — 3위와 87위가 함께 걸리면 화면에 3과 87로 보인다. 여기서 1위부터
 * 다시 매기면 "검색했더니 순위가 올랐다"가 된다.
 *
 * <p><b>초성 검색은 하지 않는다.</b> 자모 분해는 006 키워드 사전이 가진 능력이고(FR-002),
 * 닉네임 찾기는 상대의 이름을 이미 아는 사람이 쓰는 기능이라 부분 일치로 충분하다.
 * 필요해지면 006의 유사도 계산을 가져오지, 여기에 두 번째 구현을 두지 않는다.
 */
public final class RankingSearch {

    /** 한 번에 돌려주는 최대 인원. 계약 {@code UserSearch.items}의 {@code maxItems}와 같은 값이다. */
    public static final int LIMIT = 20;

    /** 검색어 최소 길이. 닉네임 자체가 2자 이상이다({@code Constants.NICKNAME_PATTERN}). */
    public static final int MIN_QUERY = 2;

    /** 검색어 최대 길이. 닉네임보다 긴 검색어는 어차피 아무도 맞히지 못한다({@code NICKNAME_PATTERN}이 16자다). */
    public static final int MAX_QUERY = 16;

    private RankingSearch() {
    }

    /**
     * @param total 일치한 <b>전체</b> 인원. {@code items}보다 클 수 있다 — 화면은 그때
     *              "좁혀 보라"고 안내한다. 잘라낸 사실을 숨기면 사용자는 없는 사람으로 읽는다
     */
    public record Result(int total, List<RankingOrder.Ranked> items) {
    }

    /**
     * 닉네임에 {@code query}가 들어 있는 사람들. 대소문자를 무시한다 —
     * 닉네임 유니크 인덱스가 {@code ux_users_nickname_ci}라 사용자에게 대소문자는 같은 이름이다.
     *
     * @param ranked 전체 순위 오름차순 (RankingOrder.rank의 결과)
     * @param query  이미 다듬어진 검색어. 길이 검증은 호출부가 한다(400을 던지는 자리가 서비스다)
     */
    public static Result match(List<RankingOrder.Ranked> ranked, String query) {
        String needle = query.toLowerCase(Locale.ROOT);
        List<RankingOrder.Ranked> hits = ranked.stream()
                .filter(r -> r.nickname().toLowerCase(Locale.ROOT).contains(needle))
                .toList();
        return new Result(hits.size(),
                hits.size() <= LIMIT ? hits : List.copyOf(hits.subList(0, LIMIT)));
    }
}
