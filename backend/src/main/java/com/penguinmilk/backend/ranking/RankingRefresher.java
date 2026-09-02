package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * ZSET 점수를 최신 총 평가자산으로 올린다 (FR-006~009, R-01).
 *
 * <p><b>계산하지 않는다.</b> 값은 {@link AssetValuationService#valuate(long)}가 준 것을 그대로 쓴다.
 * 총 평가자산 산식을 여기 다시 쓰면 랭킹과 지갑이 갈라지고, 그게 NF-01이 막는 사고다.
 *
 * <p><b>부르는 곳이 넷이다</b> — 가입 확정 직후({@code RegistrationService}), 내 체결 직후
 * ({@code OrderService}), 매시·마감({@code RankingSnapshotJob}), 조회 시 내가 빠져 있을 때
 * ({@code RankingService}). {@code data} 프로파일에서는 007 스트림이 현재가·환율 트리거로
 * 같은 키를 쓴다 — 값이 같은 산식·같은 환율에서 나오므로 충돌이 아니라 중복 쓰기다.
 *
 * <p><b>예외를 밖으로 내보내지 않는다.</b> 부르는 자리가 전부 "본래 하려던 일이 이미 끝난 뒤"다 —
 * 가입은 됐고, 체결은 커밋됐고, 조회는 목록을 이미 갖고 있다. 랭킹 갱신이 실패했다고 그것들을
 * 실패시키면 안 된다. 현재가·환율을 못 읽는 지갑은 <b>건너뛰고 이전 점수를 남긴다</b> —
 * 낡은 점수가 틀린 점수보다 낫다(007 {@code recompute_scores}와 같은 정책).
 */
@Service
public class RankingRefresher {

    private static final Logger log = LoggerFactory.getLogger(RankingRefresher.class);

    private final WalletRepository walletRepository;
    private final AssetValuationService assetValuationService;
    private final RankingBoard rankingBoard;

    public RankingRefresher(WalletRepository walletRepository, AssetValuationService assetValuationService,
            RankingBoard rankingBoard) {
        this.walletRepository = walletRepository;
        this.assetValuationService = assetValuationService;
        this.rankingBoard = rankingBoard;
    }

    /**
     * 한 사람의 점수를 다시 올린다. 지갑이 없거나 평가에 실패하면 조용히 지나간다.
     *
     * <p>{@code REQUIRES_NEW}가 아니라 기본 전파다 — 커밋 후에 불리는 것이 정상 경로라
     * 대개 트랜잭션 밖이고, 안에서 불려도 읽기만 한다.
     */
    @Transactional(readOnly = true)
    public void refresh(long userId) {
        try {
            walletRepository.findByUserIdAndKind(userId, Wallet.KIND_LIVE).ifPresentOrElse(
                    wallet -> rankingBoard.put(userId, assetValuationService.valuate(wallet.getId()).totalAssetKrw()),
                    () -> log.warn("랭킹 갱신 건너뜀 — live 지갑 없음: userId={}", userId));
        } catch (RuntimeException e) {
            log.warn("랭킹 갱신 실패 — 이전 점수를 유지한다: userId={} ({})", userId, e.toString());
        }
    }

    /**
     * live 지갑 전부를 다시 올린다 — 매시 스냅샷 전, 그리고 시세 목이 바뀐 {@code core} 개발 환경.
     *
     * <p>사용자 수백 × 포지션 몇 개라 수 초다(§14 규모). 실패한 지갑만 빠지고 나머지는 올라간다.
     *
     * @return 실제로 점수를 올린 사람 수
     */
    @Transactional(readOnly = true, propagation = Propagation.SUPPORTS)
    public int refreshAll() {
        List<Wallet> wallets = walletRepository.findByKind(Wallet.KIND_LIVE);
        Map<Long, Long> scores = new LinkedHashMap<>();
        int skipped = 0;
        for (Wallet wallet : wallets) {
            try {
                scores.put(wallet.getUserId(), assetValuationService.valuate(wallet.getId()).totalAssetKrw());
            } catch (RuntimeException e) {
                skipped++;
                log.warn("랭킹 전체 갱신에서 지갑 건너뜀 — 이전 점수 유지: walletId={} ({})",
                        wallet.getId(), e.toString());
            }
        }
        rankingBoard.putAll(scores);
        if (skipped > 0) {
            log.info("랭킹 전체 갱신: {}명 반영, {}개 지갑 건너뜀", scores.size(), skipped);
        }
        return scores.size();
    }
}
