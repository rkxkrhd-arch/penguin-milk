package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.ranking.dto.PortfolioResponse;
import com.penguinmilk.backend.scoring.CheckRate;
import com.penguinmilk.backend.scoring.ReturnRate;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 포트폴리오 열람 (FR-014·015, R-08).
 *
 * <p><b>이 서비스가 하는 일은 계산이 아니라 깎아내기다.</b> 값은 003
 * {@link AssetValuationService#valuate(long)}가 이미 다 갖고 있고 — 총 평가자산·비중·수익률 —
 * 여기서는 그중 <b>남에게 보여도 되는 것만</b> 골라 담는다. 다시 계산하면 지갑과 갈라지고
 * 그게 NF-01이 막는 사고다.
 *
 * <p>깎이는 것은 <b>보유 수량·평단·평균 체결 환율·손익 분해</b>다. 수량과 평가액이 함께 나가면
 * 남의 평단이 역산되고, 그건 순위를 보는 것이 아니라 매매 내역 열람이 된다(FR-015 NON-GOAL,
 * 헌법 VII). 필드를 안 담는 것으로 끊는다 — 화면에서 가리는 방식이면 네트워크에는 실려 나간다.
 *
 * <p><b>환율 장애는 그대로 올린다.</b> 랭킹은 {@code fx: null}로 내려도 순위가 남지만(이전 점수),
 * 포트폴리오는 미국 종목 평가액 없이는 아무 말도 할 수 없다. 계약이 이 경로에만 503을 선언한
 * 이유이고, {@code FxUnavailableException}이 {@code CustomError}라 전역 핸들러가 그대로 낸다.
 *
 * <p>{@code scorecard}·{@code cutIn}은 US5(T059)가 채운다. 지금은 본인 열람이어도 {@code null}이다 —
 * 계약이 nullable로 선언해 두었고, 반쪽 성적표를 보여 주는 것보다 없는 것이 낫다.
 */
@Service
public class PortfolioService {

    private final UserRepository userRepository;
    private final WalletRepository walletRepository;
    private final AssetValuationService assetValuationService;
    private final OrderRepository orderRepository;
    private final RankingService rankingService;
    private final RivalService rivalService;

    public PortfolioService(UserRepository userRepository, WalletRepository walletRepository,
            AssetValuationService assetValuationService, OrderRepository orderRepository,
            RankingService rankingService, RivalService rivalService) {
        this.userRepository = userRepository;
        this.walletRepository = walletRepository;
        this.assetValuationService = assetValuationService;
        this.orderRepository = orderRepository;
        this.rankingService = rankingService;
        this.rivalService = rivalService;
    }

    /**
     * @param viewerUserId 보는 사람 — {@code isMe}·{@code isRival}이 이 사람 기준이다
     * @param targetUserId 열람 대상
     * @throws CustomError {@code NOT_FOUND} 없는 사용자이거나 live 지갑이 없을 때
     */
    @Transactional(readOnly = true)
    public PortfolioResponse view(long viewerUserId, long targetUserId) {
        User target = userRepository.findById(targetUserId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND));

        // 지갑이 없는 계정은 데이터가 깨진 상태다. 빈 화면을 그리는 대신 없다고 답한다 —
        // 가입은 계정과 지갑을 함께 만들므로(001 RegistrationService) 정상 경로에는 없다.
        Wallet wallet = walletRepository.findByUserIdAndKind(targetUserId, Wallet.KIND_LIVE)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND));

        AssetValuationService.Valuation valuation = assetValuationService.valuate(wallet.getId());

        List<PortfolioResponse.Holding> holdings = valuation.positions().stream()
                .map(p -> new PortfolioResponse.Holding(p.company(), p.weightPct(), p.pnlPct(), p.valueKrw()))
                .toList();

        boolean isMe = viewerUserId == targetUserId;
        Set<Long> rivalIds = isMe ? Set.of() : rivalService.rivalIdsOf(viewerUserId);

        return new PortfolioResponse(
                targetUserId,
                target.getNickname(),
                rankingService.rankOf(targetUserId),
                valuation.totalAssetKrw(),
                ReturnRate.pct(valuation.totalAssetKrw()),
                checkRatePct(targetUserId),
                valuation.cashRatioPct(),
                holdings,
                rivalIds.contains(targetUserId),
                isMe,
                null,   // scorecard — US5 T059
                null);  // cutIn     — US5 T059
    }

    /**
     * 주문 0건이면 {@code null}이다 — 0%(확인 없이 산 사람)와 구분해야 한다.
     * 집계는 {@code group by}라 주문이 없으면 행 자체가 없고, 그것이 곧 "값 없음"이다.
     */
    private BigDecimal checkRatePct(long userId) {
        return orderRepository.sawAggregate(userId)
                .map(agg -> CheckRate.toPct(CheckRate.of(agg.sawSum(), agg.orderCount())))
                .orElse(null);
    }
}
