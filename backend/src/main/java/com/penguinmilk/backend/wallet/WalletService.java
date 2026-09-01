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
        Wallet wallet = walletRepository.findByUserIdAndKind(userId, Wallet.KIND_LIVE)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "지갑을 찾을 수 없습니다"));
        return assetValuationService.valuate(wallet.getId());
    }
}
