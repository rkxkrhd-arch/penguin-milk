package com.penguinmilk.backend.company;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * 002 "이 종목 관련 토픽" 조회 — FR-017, {@code specs/002-stock-page/data-model.md §2-7}.
 *
 * <p><b>관련 = 직접 영향 ∪ 업종 매핑</b>이고 이 합집합이 <b>핀·관련 뉴스·캡션의 단일 원천</b>이다.
 * 세 화면 요소가 같은 쿼리에서 나와야 어긋나지 않는다.
 *
 * <p>001 소유 파일에 메서드를 더하지 않고 002 인터페이스로 둔다. 네이티브 SQL을 쓰는 이유는
 * {@code topic}·{@code topic_company}에 JPA 엔티티가 없기 때문이다 — 002는 새 엔티티를
 * 만들지 않는다(헌법 I, 001 FR-027).
 *
 * <p><b>업종 라벨이 없는 토픽은 제외한다</b>({@code industry IS NULL}) — 007 FR-014가
 * "저장되되 미노출"로 정했고, 화면이 업종 배지를 첫 칸에 그리므로 라벨 없이는 행을 만들 수
 * 없다({@code screens.md §7}).
 * ⚠️ 이 가드는 <b>"라벨이 없는데 {@code topic_company}에 연결된"</b> 토픽에만 실제로 작동한다.
 * 라벨만 없으면 합집합 조건({@code t.industry = c.industry})이 이미 걸러낸다. seed에 그런 행이
 * 없어 자동 테스트로 확인할 수 없다 — 007이 실데이터를 넣은 뒤 확인 대상이다.
 */
public interface CompanyTopicRepository extends Repository<Company, Long> {

    /**
     * 한 화면에 내리는 관련 토픽 상한. 계약에 {@code /topics} 페이징이 없어 서버가 자른다 —
     * {@code 1Y} × 업종 매핑이면 실데이터에서 수백 건이 되고, 그 id를 전부
     * {@code in (:topicIds)}에 넣으면 바인드 파라미터 한계에 닿는다.
     * ⚠️ 계약에 페이징을 추가할지는 001 문의 중({@code contracts/README.md §2-3}).
     */
    int MAX_ROWS = 200;

    /** 관련 토픽 한 행. {@code direct}는 이 종목을 {@code topic_company}로 직접 가리키는가. */
    interface RelatedTopic {
        Long getId();

        LocalDate getOccurredOn();

        String getCountryCode();

        String getIndustry();

        String getTitle();

        String getDirection();

        String getImpact();

        Boolean getDirect();
    }

    /**
     * 직접 영향 ∪ 업종 매핑, 최신순.
     *
     * <p>{@code topic_company}의 PK가 {@code (topic_id, company_id)}이고 조인이 종목 하나에
     * 고정돼 있어 토픽당 최대 1행이다 — 집계·{@code GROUP BY}가 필요 없다.
     *
     * @param companyId 종목 식별자
     * @param from 표시 구간 시작일(포함)
     * @param to 표시 구간 종료일(포함). <b>상한이 없으면 차트 마지막 봉보다 최신인 토픽이 들어와
     *     핀을 찍을 봉이 없다</b> — 시세 백필이 토픽보다 늦거나 휴장이 이어질 때 실제로 난다
     */
    @Query(value = """
            select t.id           as id,
                   t.occurred_on  as occurredOn,
                   t.country_code as countryCode,
                   t.industry     as industry,
                   t.title        as title,
                   t.direction    as direction,
                   t.impact       as impact,
                   (tc.company_id is not null) as direct
            from topic t
            join company c on c.id = :companyId
            left join topic_company tc on tc.topic_id = t.id and tc.company_id = c.id
            where t.industry is not null
              and t.occurred_on between :from and :to
              and (tc.company_id is not null or t.industry = c.industry)
            order by t.occurred_on desc, t.id desc
            limit :maxRows
            """, nativeQuery = true)
    List<RelatedTopic> findRelated(@Param("companyId") Long companyId,
                                   @Param("from") LocalDate from,
                                   @Param("to") LocalDate to,
                                   @Param("maxRows") int maxRows);

    /** 토픽별 대표 키워드 — 001 계약 {@code KeywordChip}. */
    interface TopicKeyword {
        Long getTopicId();

        Long getKeywordId();

        String getTerm();
    }

    /**
     * 여러 토픽의 대표 키워드를 한 번에. 토픽당 상위 8개까지 저장돼 있다(007 FR-008).
     * 가중치 내림차순 — 화면은 앞에서부터 칩으로 그린다.
     */
    @Query(value = """
            select tk.topic_id as topicId, k.id as keywordId, k.term as term
            from topic_keyword tk
            join keyword k on k.id = tk.keyword_id
            where tk.topic_id in (:topicIds)
            order by tk.topic_id, tk.weight desc
            """, nativeQuery = true)
    List<TopicKeyword> findKeywords(@Param("topicIds") Collection<Long> topicIds);
}
