package com.penguinmilk.backend.replay;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * 회차 조회와 <b>커서 전이</b>(009 FR-027·FR-029·FR-042 · S35·S46).
 *
 * <p>커서를 바꾸는 문장은 둘이고 둘 다 <b>조건부 UPDATE</b>다. 영향 행 수가 0이면 조건이 어긋난 것
 * (이미 전진했다 · 이미 끝났다 · 다른 주차를 보고 있다)이고 호출자가 그것을 409로 바꾼다. 읽고 비교하고
 * 저장하는 세 단계로 나누면 그 사이에 같은 요청이 한 번 더 들어와 두 주 전진한다.
 *
 * <p>본인 조회만 있다(헌법 VII). {@code sessionId}만으로 찾는 메서드를 두지 않는다 — 남의 회차를
 * 여는 경로는 만들지 않는 것이 계약이다(계약 {@code SessionId} 파라미터 설명).
 */
public interface ReplaySessionRepository extends JpaRepository<ReplaySession, Long> {

    Optional<ReplaySession> findByUserIdAndStatus(Long userId, String status);

    Optional<ReplaySession> findByIdAndUserId(Long id, Long userId);

    Optional<ReplaySession> findByRunIdAndUserId(String runId, Long userId);

    /** 지난 회차 — 최신 회차부터(FR-025). */
    List<ReplaySession> findByUserIdOrderByStartedAtDescIdDesc(Long userId);

    /**
     * 한 주 전진. {@code current_week = :expected}가 멱등의 핵심이다 — 같은 요청의 두 번째 도착은
     * 기대값이 이미 지나가 0행이다. 마지막 주차에서는 부르지 않는다(그때는 {@link #end}).
     *
     * @return 1이면 전진, 0이면 커서 불일치·종료·중복
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            update replay_session
               set current_week = current_week + 1,
                   week_end_on  = :next
             where id = :id
               and current_week = :expected
               and status = 'active'
            """, nativeQuery = true)
    int advance(@Param("id") Long id, @Param("expected") int expected, @Param("next") LocalDate next);

    /**
     * 종료. {@code ended_at}은 DB 시계가 찍는다 — 이 패키지는 시계를 읽지 않는다.
     *
     * @return 1이면 종료, 0이면 이미 끝난 세션
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            update replay_session
               set status   = 'ended',
                   ended_at = now()
             where id = :id
               and status = 'active'
            """, nativeQuery = true)
    int end(@Param("id") Long id);

    /**
     * 열람 기록(FR-047). 같은 토픽을 다시 열어도 한 번 — PK 충돌은 무시한다. 엔티티를 두지 않는
     * 이유는 이 표를 읽는 쪽이 세션 조인 한 번짜리 네이티브 조회({@code ReplayQueryRepository})라
     * 매핑이 쓰일 곳이 없기 때문이다.
     */
    @Modifying(flushAutomatically = true)
    @Query(value = """
            insert into replay_week_view (session_id, week_no, topic_id)
            values (:sessionId, :weekNo, :topicId)
            on conflict do nothing
            """, nativeQuery = true)
    int recordView(@Param("sessionId") Long sessionId, @Param("weekNo") int weekNo, @Param("topicId") Long topicId);
}
