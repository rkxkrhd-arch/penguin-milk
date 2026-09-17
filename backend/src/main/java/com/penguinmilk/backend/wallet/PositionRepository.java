package com.penguinmilk.backend.wallet;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PositionRepository extends JpaRepository<Position, PositionId> {

    List<Position> findByWalletId(Long walletId);

    /**
     * 011 자산 푸시 — 방금 값이 바뀐 종목을 들고 있는 지갑 가운데 <b>연결이 살아 있는 것</b>만
     * 돌려준다(FR-020).
     *
     * <p><b>두 조건을 질의에서 함께 건다.</b> 보유자만 걸러 오면 접속하지 않은 사람까지 나오고,
     * 접속자만 걸러 오면 그 종목과 무관한 지갑까지 나온다. 둘 다 사용자가 늘수록 헛계산이 는다.
     *
     * <p>호출은 <b>시세 묶음당 한 번</b>이다. 틱마다 던지면 장중에 초당 수십 번이 되고 그 대부분이
     * 같은 답을 돌려준다.
     */
    @Query("""
            select distinct p.walletId from Position p
             where p.companyId in :companyIds
               and p.walletId in :walletIds
               and p.qty > 0
            """)
    List<Long> findWalletIdsHolding(@Param("companyIds") Collection<Long> companyIds,
            @Param("walletIds") Collection<Long> walletIds);

    /** 003 체결 — 해당 종목 포지션 upsert 판정(FR-014, research.md R-08). */
    Optional<Position> findByWalletIdAndCompanyId(Long walletId, Long companyId);
}
