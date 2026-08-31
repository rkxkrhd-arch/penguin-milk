package com.penguinmilk.backend.wallet;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PositionRepository extends JpaRepository<Position, PositionId> {

    List<Position> findByWalletId(Long walletId);
}
