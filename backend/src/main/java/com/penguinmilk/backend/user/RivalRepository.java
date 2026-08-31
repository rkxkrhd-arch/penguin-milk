package com.penguinmilk.backend.user;

import org.springframework.data.jpa.repository.JpaRepository;

public interface RivalRepository extends JpaRepository<Rival, RivalId> {

    /** 탈퇴 연쇄(FR-009) — 나를 등록한 관계까지 지운다. FK CASCADE의 앱 측 거울. */
    void deleteByRivalUserId(Long rivalUserId);

    long countByUserId(Long userId);
}
