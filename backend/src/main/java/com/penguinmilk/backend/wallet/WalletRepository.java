package com.penguinmilk.backend.wallet;

import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WalletRepository extends JpaRepository<Wallet, Long> {

    Optional<Wallet> findByUserIdAndKind(Long userId, String kind);

    List<Wallet> findByKind(String kind);
}
