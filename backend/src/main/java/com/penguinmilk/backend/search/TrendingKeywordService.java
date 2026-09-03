package com.penguinmilk.backend.search;

import java.time.LocalDate;
import java.util.List;
import org.springframework.stereotype.Service;

import com.penguinmilk.backend.company.CompanyTopicService;

/**
 * 최근 7일 급증 키워드 (005 T070 · FR-025 · 006 FR-009).
 *
 * <p><b>최소 구현이다.</b> 006이 착수하며 확장한다 — 001 {@code -9}가 {@code /api/companies}
 * 최소 구현을 만들고 002가 확장한 것과 같은 방식이다.
 *
 * <p>급증 판정을 여기서 새로 정의하지 않는다. {@code keyword_daily.spike_ratio}는
 * <b>007이 계산해 넣은 값</b>이고({@code SearchResponse.DailyPoint}가 이미 그렇게 읽는다),
 * 005는 그 값으로 정렬만 한다 — 임계를 다시 쓰면 검색 화면의 급증 표시와 어긋난다.
 */
@Service
public class TrendingKeywordService {

    /** FR-025 "최근 7일". 창을 넓히면 어제 뜬 키워드가 묻힌다. */
    private static final int WINDOW_DAYS = 7;

    /** 계약 {@code limit}의 상한. 카드 한 장에 그 이상은 지구본과 경쟁한다. */
    private static final int MAX_LIMIT = 10;

    private final TrendingKeywordRepository keywords;

    public TrendingKeywordService(TrendingKeywordRepository keywords) {
        this.keywords = keywords;
    }

    /**
     * @return 급증 키워드가 없으면 <b>빈 목록</b> — 화면이 카드를 통째로 숨긴다(FR-026).
     *         자리표시를 만들지 않는다.
     */
    public List<CompanyTopicService.KeywordChip> trending(int limit) {
        int capped = Math.clamp(limit, 1, MAX_LIMIT);
        return keywords.findTrending(LocalDate.now().minusDays(WINDOW_DAYS), capped).stream()
                .map(r -> new CompanyTopicService.KeywordChip(r.getId(), r.getTerm()))
                .toList();
    }
}
