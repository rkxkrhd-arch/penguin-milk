package com.penguinmilk.backend.search;

import java.time.LocalDate;
import java.util.List;
import org.springframework.stereotype.Service;

import com.penguinmilk.backend.company.CompanyTopicService;
import com.penguinmilk.backend.fx.FxStaleRule;

/**
 * 최근 7일 급증 키워드 (005 T070 · FR-025 · 006 FR-009).
 *
 * <p><b>급증을 여기서 정의하지 않는다 — 006의 질의를 그대로 부른다</b>
 * ({@link SearchRepository#findSpikingKeywords}). 005 SC-010이 "첫 화면 칩과 006 제안이 100%
 * 일치한다"를 요구하므로 산식은 한 벌이어야 한다.
 *
 * <h2>2026-09-21: {@code spike_ratio}를 읽던 것을 걷어냈다</h2>
 *
 * <p>종전에는 {@code keyword_daily.spike_ratio}로 정렬했다. 007이 계산해 넣기로 한 값인데
 * <b>아직 생산자가 없다</b> — {@code ai/batch/persist.py}가 그 칸을 늘 {@code None}으로 적재한다
 * (007 {@code review-guide.md} analyze M3, 미결). 그런데 질의가 {@code spike_ratio is not null}로
 * 걸러서 <b>파이프라인이 채운 데이터에서는 0건</b>이 나왔고, 화면은 카드를 통째로 숨겼다(FR-026).
 * seed가 {@code 관세} 하나에만 값을 넣어 두어 로컬에서는 칩이 한 개 떠서 드러나지 않았다.
 *
 * <p>006은 같은 것을 <b>조회 시 계산</b>한다: 최근 7일 합 ÷ 90일 일평균. 007의 결정을 기다리지
 * 않아도 되고, 스펙이 요구한 "006이 쓰는 {@code keyword_daily} 쿼리"가 원래 이것이다
 * (005 Assumptions). {@code spike_ratio}가 채워지더라도 바꿀 이유는 없다 — 두 화면이 같은 답을
 * 말하는 것이 이 값의 요건이고, 그 요건은 <b>부르는 곳이 하나일 때</b>만 지켜진다.
 *
 * <h2>2026-09-23: 쿼리를 직접 부르지 않고 {@link SpikingKeywordBoard}를 거친다</h2>
 *
 * <p>같은 답을 하루 동안 모든 사용자에게 주는데 요청마다 90일치 38만 행을 집계해 p95 925ms였다
 * (S15P21E103-293). 캐시를 이 클래스 안에 두지 않고 컴포넌트로 뺀 이유는 {@link SearchService}의
 * 0건 제안이 같은 쿼리를 쓰기 때문이다 — 한쪽만 캐시하면 TTL 동안 칩과 제안이 갈려 SC-010이
 * 깨진다.
 */
@Service
public class TrendingKeywordService {

    /** 계약 {@code limit}의 상한. 카드 한 장에 그 이상은 지구본과 경쟁한다. {@link SpikingKeywordBoard}가 이만큼을 캐시한다. */
    static final int MAX_LIMIT = 10;

    private final SpikingKeywordBoard board;

    public TrendingKeywordService(SpikingKeywordBoard board) {
        this.board = board;
    }

    /**
     * @return 급증 키워드가 없으면 <b>빈 목록</b> — 화면이 카드를 통째로 숨긴다(FR-026).
     *         자리표시를 만들지 않는다.
     */
    public List<CompanyTopicService.KeywordChip> trending(int limit) {
        int capped = Math.clamp(limit, 1, MAX_LIMIT);
        // 존을 고정한다 — UTC 컨테이너에서 `LocalDate.now()`는 KST 00~09시에 하루가 밀려
        // 창이 매일 두 번 흔들린다(`SearchController`가 같은 이유로 같은 값을 쓴다).
        return board.top(LocalDate.now(FxStaleRule.KST), capped);
    }
}
