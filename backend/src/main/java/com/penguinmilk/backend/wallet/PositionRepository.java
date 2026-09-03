package com.penguinmilk.backend.wallet;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PositionRepository extends JpaRepository<Position, PositionId> {

    List<Position> findByWalletId(Long walletId);

    /** 003 체결 — 해당 종목 포지션 upsert 판정(FR-014, research.md R-08). */
    Optional<Position> findByWalletIdAndCompanyId(Long walletId, Long companyId);
}
