package com.penguinmilk.backend.wallet;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface WalletRepository extends JpaRepository<Wallet, Long> {

    Optional<Wallet> findByUserIdAndKind(Long userId, String kind);

    List<Wallet> findByKind(String kind);

    /**
     * 003 체결 트랜잭션이 지갑 행을 잠근다(research.md R-03) — 확인 다이얼로그 사이 다른 창에서
     * 같은 현금을 쓴 주문의 경합을 확정 시점에 차단(spec Edge Case). Spring Data 잠금이라
     * 저수준 접근 규칙(헌법 VI, ConstitutionArchTest) 위반 아님.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Wallet> findForUpdateByUserIdAndKind(Long userId, String kind);

    /**
     * 009 세션 체결이 회차 지갑을 잠근다(FR-030 · S58). 세션은 지갑을 {@code run_id}가 아니라
     * 커서가 나르는 {@code wallet_id}로 집는다 — 커서에 없는 값으로 지갑을 찾는 경로를 두지 않기 위해서다.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Wallet> findForUpdateById(Long id);
}
