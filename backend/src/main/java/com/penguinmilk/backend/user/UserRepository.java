package com.penguinmilk.backend.user;

import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface UserRepository extends JpaRepository<User, Long> {

    Optional<User> findByGoogleSub(String googleSub);

    boolean existsByNicknameIgnoreCase(String nickname);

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
