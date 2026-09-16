package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.order.OrderPlacement;
import com.penguinmilk.backend.order.dto.ConfirmRequest;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 세션 체결의 트랜잭션 경계(009 FR-030 · S58).
 *
 * <p>{@code OrderPlacement.settle}은 {@code MANDATORY}라 호출자의 트랜잭션 안에서만 돈다. 그 경계를
 * {@link ReplayOrderService}에 두지 않고 따로 뺀 이유는 멱등 경합 처리다 — {@code client_order_id}
 * UNIQUE 위반은 여기서 flush 시 나고 트랜잭션이 롤백된 뒤, 트랜잭션 <b>밖</b>의 서비스가 재조회해
 * 200으로 바꾼다(1차 {@code OrderService.place}와 같은 구조). 한 클래스에 두면 자기 호출이 프록시를
 * 거치지 않아 경계가 생기지 않는다.
 */
@Service
public class ReplayOrderExecutor {

    private final WalletRepository wallets;
    private final OrderPlacement placement;

    public ReplayOrderExecutor(WalletRepository wallets, OrderPlacement placement) {
        this.wallets = wallets;
        this.placement = placement;
    }

    /** 회차 지갑을 잠그고 코어에 넘긴다. 가격·환율·시각은 {@code fill}이 다 갖고 있다 — 여기서 읽지 않는다. */
    @Transactional
    public OrderPlacement.Placed execute(AsOfCursor cursor, Company company, ConfirmRequest req,
            OrderPlacement.Fill fill) {
        Wallet wallet = wallets.findForUpdateById(cursor.walletId())
                .orElseThrow(() -> new IllegalStateException("회차 지갑이 없다: " + cursor.walletId()));
        return placement.settle(wallet, company, req, fill);
    }
}
