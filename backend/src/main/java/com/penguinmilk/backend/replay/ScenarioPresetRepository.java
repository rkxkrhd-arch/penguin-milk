package com.penguinmilk.backend.replay;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * 프리셋 조회 — <b>목록 게이트는 쿼리에 있다</b>(009 FR-020 · S33).
 *
 * <p>내보내는 조건 둘: ① {@code reviewed} ② 구간의 <b>모든 날짜</b>가 {@code news_day_status}에 있다.
 * "품질이 낮을 수 있다"고 써 붙이고 내보내는 대신, 조건에 안 맞으면 목록에 없다. 조건을 Java에서
 * 걸면 {@code findAll()}을 부르는 경로가 하나 생길 때 게이트가 사라지므로 SQL에 둔다 — 이 인터페이스에
 * 게이트 없는 목록 조회를 두지 않는다.
 *
 * <p>날짜 완전성은 {@code generate_series}로 구간을 펼쳐 "행이 없는 날이 하나라도 있는가"로 본다.
 * 국가는 따지지 않는다 — 한 나라라도 끝난 날은 열 수 있는 날이다({@code NewsCoverage}와 같은 기준).
 */
public interface ScenarioPresetRepository extends JpaRepository<ScenarioPreset, Long> {

    String PLAYABLE = """
            p.reviewed
            and not exists (
                select 1
                  from generate_series(p.start_on, p.end_on, interval '1 day') d
                 where not exists (select 1 from news_day_status s where s.occurred_on = d::date))
            """;

    /** 카드 목록 — 시작일 오름차순(사건 순서), 같으면 id. 새로고침마다 순서가 바뀌지 않아야 한다. */
    @Query(value = "select p.* from scenario_preset p where " + PLAYABLE + " order by p.start_on, p.id",
            nativeQuery = true)
    List<ScenarioPreset> findPlayable();

    /**
     * 세션 시작이 쓴다 — 목록에 없는 프리셋은 시작도 못 한다. 목록만 거르고 시작은 열어 두면 id를
     * 아는 사람이 미검수 문제를 풀 수 있고, 그 채점표에는 해설이 없다(CHECK가 미검수 = 해설 없음).
     */
    @Query(value = "select p.* from scenario_preset p where p.id = :id and " + PLAYABLE, nativeQuery = true)
    Optional<ScenarioPreset> findPlayableById(@Param("id") Long id);
}
