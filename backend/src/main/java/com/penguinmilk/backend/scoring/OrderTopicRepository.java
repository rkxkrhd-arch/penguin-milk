package com.penguinmilk.backend.scoring;

import com.penguinmilk.backend.company.Company;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * 004 "그 주문에서 연 토픽" 조회 — FR-024, 003 FR-007이 {@code orders.saw_news_topic_ids}에 남긴 id.
 *
 * <p>005 {@code TopicQueryRepository}·002 {@code CompanyTopicRepository}와 같은 형태다 —
 * {@code topic}에 JPA 엔티티가 없으므로({@code 헌법 I} · 001 FR-027) {@code Repository<Company, Long>}
 * 위에 네이티브 SQL만 얹는다. 남의 스펙 파일에 메서드를 더하지 않고 004 인터페이스로 둔다.
 *
 * <p><b>{@code industry IS NOT NULL}로 거르지 않는다.</b> 다른 조회는 화면에 <i>내보낼</i> 토픽을
 * 고르는 것이라 미노출 토픽을 빼지만(007 FR-014), 여기 있는 id는 <b>사용자가 실제로 눌러서 연 것</b>이다.
 * 그 뒤에 라벨이 지워졌다고 해서 본 적 없는 일로 만들면 안 된다.
 *
 * <p><b>없는 id는 행이 없다.</b> {@code topic}은 파이프라인이 다시 돌거나 seed가 다시 적용되면
 * 사라질 수 있고 배열 컬럼에는 외래키를 걸 수 없다. 부르는 쪽이 빠진 것을 건너뛴다.
 */
public interface OrderTopicRepository extends Repository<Company, Long> {

    /**
     * 토픽 요약 한 줄 — 목록에 그릴 것만 가져온다.
     *
     * <p>{@code title}은 NULL일 수 있다({@code schema.sql} — LLM 요약 생성 전). 화면이
     * {@code M/D 토픽}으로 대체하므로 여기서 메우지 않는다. 서버가 한국어 문구를 갖지 않는다.
     */
    @Query(value = """
            select id as id, title as title, occurred_on as date
              from topic
             where id in (:ids)
            """, nativeQuery = true)
    List<TopicBrief> findBriefs(@Param("ids") Collection<Long> ids);

    /** 펼침에 그릴 한 줄. {@code title}은 생성 전이면 {@code null}이다. */
    interface TopicBrief {

        Long getId();

        String getTitle();

        LocalDate getDate();
    }
}
