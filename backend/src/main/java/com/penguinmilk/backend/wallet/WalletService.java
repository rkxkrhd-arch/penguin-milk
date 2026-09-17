package com.penguinmilk.backend.wallet;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 지갑 조회 진입점(T044) — 사용자의 live 지갑을 찾아 총 평가자산 단일 함수에 넘긴다.
 * 금액 계산은 여기서 하지 않는다(R-05): AssetValuationService 하나가 헤더·지갑 화면·랭킹의 값을 만든다.
 * live 지갑은 닉네임 확정(US1)에 함께 만들어지므로 확정된 사용자에게는 반드시 있다 —
 * 없다면 시드 지급이 깨진 것이라 NOT_FOUND로 드러낸다.
 */
@Service
public class WalletService {

    private final WalletRepository walletRepository;
    private final AssetValuationService assetValuationService;

    public WalletService(WalletRepository walletRepository, AssetValuationService assetValuationService) {
        this.walletRepository = walletRepository;
        this.assetValuationService = assetValuationService;
    }

    @Transactional(readOnly = true)
    public AssetValuationService.Valuation myWallet(long userId) {
        return assetValuationService.valuate(myWalletId(userId));
    }

    /**
     * 사용자의 live 지갑 번호(011 FR-018). 자산 SSE 장부가 지갑 번호로 색인하므로 연결을 열 때 이
     * 값이 필요하다. 컨트롤러가 리포지토리를 직접 부르지 않는 이유는 헌법 VI다 — 컨트롤러는 서비스를
     * 거쳐 데이터에 닿는다.
     */
    @Transactional(readOnly = true)
    public long myWalletId(long userId) {
        return walletRepository.findByUserIdAndKind(userId, Wallet.KIND_LIVE)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "지갑을 찾을 수 없습니다"))
                .getId();
    }
}
