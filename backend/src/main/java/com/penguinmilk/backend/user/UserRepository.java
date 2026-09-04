package com.penguinmilk.backend.user;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface UserRepository extends JpaRepository<User, Long> {

    Optional<User> findByGoogleSub(String googleSub);

    boolean existsByNicknameIgnoreCase(String nickname);

    /**
     * 004 닉네임 자동완성 (FR-010·011). {@code GET /api/ranking/suggest}.
     *
     * <p><b>순위표(ZSET)가 아니라 여기를 본다.</b> 제안은 타이핑하는 동안 나가는 요청이라
     * 싸야 하고, 필요한 것은 이름뿐이다 — 순위·자산은 사용자가 사람을 고른 뒤
     * {@code RankingService.search}가 계산한다.
     *
     * <p>정렬은 닉네임 오름차순이다. 순위순으로 주려면 ZSET 전량을 읽어야 해서
     * 싸게 만들려던 이유가 사라진다. 5명은 목록이 아니라 <b>고르라고 내미는 후보</b>다.
     */
    List<User> findTop5ByNicknameContainingIgnoreCaseOrderByNicknameAsc(String nickname);

    /**
     * 004 라이벌 등록이 내 사용자 행을 잠근다(FR-011, research R-07).
     *
     * <p>19명인 상태에서 두 요청이 동시에 들어오면 둘 다 "아직 20 미만"을 읽고 21명이 된다.
     * 상한을 DB 트리거로 내리지 않기로 했으므로({@code schema.sql} {@code rival} 주석)
     * 내 행을 잠가 같은 사용자의 등록을 줄 세운다. 003 {@code findForUpdateByUserIdAndKind}와 같은 패턴이고,
     * Spring Data 잠금이라 저수준 접근 규칙(헌법 VI)에 걸리지 않는다.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<User> findForUpdateById(Long id);
}
