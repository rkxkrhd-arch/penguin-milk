package com.penguinmilk.backend.wallet;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 지갑 — 헤더 자산과 지갑 화면이 같은 응답을 쓴다(계약 {@code GET /api/wallet}, FR-011·026).
 * 본인 지갑만 본다: 대상은 경로가 아니라 세션 principal이 정한다.
 * 401(비로그인)·403(닉네임 미확정)은 SecurityConfig가 먼저 처리한다.
 */
@RestController
public class WalletController {

    private final WalletService walletService;

    public WalletController(WalletService walletService) {
        this.walletService = walletService;
    }

    @GetMapping("/api/wallet")
    public AssetValuationService.Valuation myWallet(@AuthenticationPrincipal PenguinPrincipal principal) {
        return walletService.myWallet(principal.userId());
    }
}
