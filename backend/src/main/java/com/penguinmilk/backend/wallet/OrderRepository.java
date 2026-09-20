package com.penguinmilk.backend.wallet;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * 001은 읽기 전용. 체결 저장·조회는 003. 확인율 집계·T+1 채점·기여도는 004.
 *
 * <p><b>009 FR-024 — 집계는 전부 지갑 종류를 본다.</b> 종전에는 여섯 조회가 사용자 기준이었고
 * {@code orders.wallet_id}를 조건으로 쓰는 쿼리가 하나도 없었다. 그 상태에서 플레이 지갑
 * ({@code kind='replay'})의 주문이 생기면 확인율·기여도·컷인 첫 매수·내 주문 목록·최근 매도·T+1
 * 채점이 한 번에 오염된다. 그래서 <b>사용자 기준 조회를 아예 남기지 않는다</b> — 조건을 빼먹을
 * 자리가 없어야 한다. {@code Wallet.KIND_LIVE}를 묶은 {@code default} 메서드가 1차 화면의 진입점이고,
 * 플레이 지갑을 읽는 조회는 {@code replay} 패키지가 따로 갖는다(S1).
 *
 * <p>플레이 주문이 0건인 지금 이 조건을 넣으면 1차 결과가 달라지지 않는다(FR-050) —
 * {@code OrderRepositoryIsolationIT}가 그 사실을 굳힌다.
 */
public interface OrderRepository extends JpaRepository<Order, Long> {

    /** 003 멱등(FR-008, research.md R-02) — 같은 clientOrderId 재도착이면 체결하지 않고 원래 결과를 200으로. */
    Optional<Order> findByClientOrderId(UUID clientOrderId);

    // ── 003·004: 사용자의 live 주문 (FR-024 지갑 조건) ─────────────

    /** 컷인 ① 첫 매수 판정의 입력 — 체결 직후라 첫 주문이면 1이다. */
    @Query("""
            select count(o)
            from Order o join Wallet w on w.id = o.walletId
            where o.userId = :userId and w.kind = :kind
            """)
    long countByUserIdAndWalletKind(@Param("userId") Long userId, @Param("kind") String kind);

    default long countLiveByUserId(Long userId) {
        return countByUserIdAndWalletKind(userId, Wallet.KIND_LIVE);
    }

    /**
     * 003 성적표 GET /api/users/me/orders — 본인 주문만, 최신순, 페이지 20(헌법 VII).
     *
     * <p><b>{@code Slice}인 이유</b>(004): "다음 페이지가 있는가"만 필요하고 전체 건수는 필요 없다.
     * {@code Slice}는 내부적으로 한 건 더 읽어 {@code hasNext()}를 만들면서 <b>오프셋은
     * {@code page × size}로 유지</b>한다. 직접 {@code size + 1}을 요청하면 오프셋도 21씩 밀려
     * 페이지 경계에서 한 건이 사라진다 — 실제로 그렇게 21번째 주문을 잃었다.
     */
    @Query("""
            select o
            from Order o join Wallet w on w.id = o.walletId
            where o.userId = :userId and w.kind = :kind
            order by o.executedAt desc
            """)
    Slice<Order> findByUserIdAndWalletKindOrderByExecutedAtDesc(@Param("userId") Long userId,
            @Param("kind") String kind, Pageable pageable);

    default Slice<Order> findLiveByUserIdOrderByExecutedAtDesc(Long userId, Pageable pageable) {
        return findByUserIdAndWalletKindOrderByExecutedAtDesc(userId, Wallet.KIND_LIVE, pageable);
    }

    // ── 004: 확인율 집계 (FR-021) ──────────────────────────────────

    /**
     * 전 사용자 확인율 입력 — 랭킹 한 화면에 SQL 한 번. 주문이 없는 사용자는 행이 없고
     * 호출부가 그것을 {@code null}(화면 `—`)로 해석한다.
     */
    @Query("""
            select new com.penguinmilk.backend.wallet.SawAggregate(
                o.userId, count(o),
                sum(case when o.sawNews then 1L else 0L end
                  + case when o.sawChart then 1L else 0L end
                  + case when o.sawVolume then 1L else 0L end
                  + case when o.sawFin then 1L else 0L end))
            from Order o join Wallet w on w.id = o.walletId
            where w.kind = :kind
            group by o.userId
            """)
    List<SawAggregate> sawAggregateAllByWalletKind(@Param("kind") String kind);

    default List<SawAggregate> sawAggregateAll() {
        return sawAggregateAllByWalletKind(Wallet.KIND_LIVE);
    }

    /** 한 사용자 확인율 입력 — 포트폴리오·성적표. 주문 0건이면 비어 있다. */
    @Query("""
            select new com.penguinmilk.backend.wallet.SawAggregate(
                o.userId, count(o),
                sum(case when o.sawNews then 1L else 0L end
                  + case when o.sawChart then 1L else 0L end
                  + case when o.sawVolume then 1L else 0L end
                  + case when o.sawFin then 1L else 0L end))
            from Order o join Wallet w on w.id = o.walletId
            where o.userId = :userId and w.kind = :kind
            group by o.userId
            """)
    Optional<SawAggregate> sawAggregateByWalletKind(@Param("userId") Long userId, @Param("kind") String kind);

    default Optional<SawAggregate> sawAggregate(Long userId) {
        return sawAggregateByWalletKind(userId, Wallet.KIND_LIVE);
    }

    // ── 004: 성적표 기여도 (FR-022) ────────────────────────────────

    /** 종목별 매수·매도 체결금액 합. 기여도 = (매도 − 매수 + 현재 평가액) ÷ 시드. */
    @Query("""
            select new com.penguinmilk.backend.wallet.TradedAmount(o.companyId, o.side, sum(o.amountKrw))
            from Order o join Wallet w on w.id = o.walletId
            where o.userId = :userId and w.kind = :kind
            group by o.companyId, o.side
            """)
    List<TradedAmount> tradedAmountByCompanyAndWalletKind(@Param("userId") Long userId,
            @Param("kind") String kind);

    default List<TradedAmount> tradedAmountByCompany(Long userId) {
        return tradedAmountByCompanyAndWalletKind(userId, Wallet.KIND_LIVE);
    }

    // ── 004: T+1 채점 (FR-019) ─────────────────────────────────────

    /**
     * 미채점 주문 — 부분 인덱스 {@code idx_order_unscored}가 이 스캔을 받는다.
     *
     * <p><b>지갑 종류가 조건에 있다</b>(009 FR-024). 이것이 없으면 10분 폴링이 2020년 주차에
     * 체결한 플레이 주문을 오늘 종가로 채점한다 — 플레이 주문의 채점은 세션이 끝날 때 구간
     * 단위로 따로 돈다({@code replay/ReplayScoringService}).
     */
    @Query("""
            select o
            from Order o join Wallet w on w.id = o.walletId
            where o.scoredAt is null and w.kind = :kind
            order by o.executedAt asc
            """)
    List<Order> findUnscoredByWalletKindOrderByExecutedAtAsc(@Param("kind") String kind);

    default List<Order> findUnscoredLive() {
        return findUnscoredByWalletKindOrderByExecutedAtAsc(Wallet.KIND_LIVE);
    }

    /**
     * T+1 채점 쓰기. {@code Order}는 {@code @Immutable}이라(003 append-only 보장) 엔티티 UPDATE 경로가
     * 없다 — 네이티브로 우회한다. 001 {@code Order} 주석이 열어 둔 "별도 경로"가 이것이다.
     *
     * <p>{@code and scored_at is null}이 멱등을 만든다: 재실행·blue/green 동시 실행에서 한 번만 써진다.
     * 영속성 컨텍스트가 낡은 {@code Order}를 들고 있지 않도록 실행 전 flush·후 clear 한다.
     *
     * @return 갱신된 행 수. 0이면 이미 채점됐다는 뜻이다
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = """
            update orders
               set scored_at = now(), score_close_local = :closeLocal, score_return = :scoreReturn
             where id = :id and scored_at is null
            """, nativeQuery = true)
    int scoreT1(@Param("id") Long id,
            @Param("closeLocal") BigDecimal closeLocal,
            @Param("scoreReturn") BigDecimal scoreReturn);

    // ── 004: 컷인 ③ 판정 (FR-016) ──────────────────────────────────

    /** 최근 매도 — 매도가 대비 +10% 이상 급등했는지 보려면 그 체결가가 필요하다. */
    @Query("""
            select o
            from Order o join Wallet w on w.id = o.walletId
            where o.userId = :userId and o.side = :side and o.executedAt > :since and w.kind = :kind
            """)
    List<Order> findByUserIdAndSideAndExecutedAtAfterAndWalletKind(@Param("userId") Long userId,
            @Param("side") String side, @Param("since") OffsetDateTime since, @Param("kind") String kind);

    default List<Order> findLiveByUserIdAndSideAndExecutedAtAfter(Long userId, String side, OffsetDateTime since) {
        return findByUserIdAndSideAndExecutedAtAfterAndWalletKind(userId, side, since, Wallet.KIND_LIVE);
    }
}
