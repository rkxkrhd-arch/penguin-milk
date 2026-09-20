package com.penguinmilk.backend.wallet.stream;

import static org.assertj.core.api.Assertions.assertThat;

import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.quote.stream.QuoteTick;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.Position;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import com.penguinmilk.backend.wallet.WalletService;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter.DataWithMediaType;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * T023 (NF-01 · SC-010 · 헌법 IX) — <b>이 테스트가 빨간불이면 머지하지 않는다.</b>
 *
 * <p>자산 SSE로 밀려 나가는 값과 {@code GET /api/wallet}이 돌려주는 값이 어긋나면, 화면에서
 * 헤더의 자산과 지갑 화면의 자산이 갈린다. 이 서비스에서 가장 신뢰를 깎는 종류의 버그이고,
 * 007의 NF-01이 지갑과 랭킹 사이에서 이미 한 번 막아 둔 것과 같은 성질의 사고다.
 *
 * <p><b>단언을 필드 하나로 하지 않는다.</b> 총 평가자산만 비교하면 평가손익이나 환율이 어긋난
 * 경우를 놓친다. 계약이 "한 번의 계산에서 함께 나온다"고 정했으므로(FR-022), 객체 전체를 비교한다.
 *
 * <p>여기서는 전파 게이트를 켜지 않고 푸시 서비스를 직접 조립한다. 게이트가 켜지면 Kafka 컨슈머가
 * 함께 뜨는데, 이 테스트가 확인하려는 것은 브로커 연결이 아니라 <b>두 경로가 같은 값을 내는가</b>이다.
 * 게이트 자체는 {@code QuoteStreamGateTest}가 본다.
 */
@SpringBootTest
@ActiveProfiles("seed")
class AssetPushNf01IT extends PostgresRedisContainers {

    /** 실제로 전선에 나가는 것을 받아 둔다. 빌더까지 태워야 직렬화 직전의 값을 본다. */
    private static final class CapturingEmitter extends SseEmitter {
        final List<Object> payloads = new ArrayList<>();

        @Override
        public void send(SseEmitter.SseEventBuilder builder) {
            for (DataWithMediaType entry : builder.build()) {
                if (entry.getData() instanceof AssetValuationService.Valuation valuation) {
                    payloads.add(valuation);
                }
            }
        }
    }

    @Autowired
    private WalletService walletService;

    @Autowired
    private WalletRepository walletRepository;

    @Autowired
    private PositionRepository positionRepository;

    @Autowired
    private UserRepository userRepository;

    private AssetStreamRegistry registry;
    private AssetPushService pushService;

    @BeforeEach
    void setUp() {
        registry = new AssetStreamRegistry();
        pushService = new AssetPushService(registry, positionRepository, walletService);
    }

    private long userIdOf(String googleSub) {
        User user = userRepository.findByGoogleSub(googleSub).orElseThrow();
        return user.getId();
    }

    private long walletIdOf(long userId) {
        return walletRepository.findByUserIdAndKind(userId, Wallet.KIND_LIVE).orElseThrow().getId();
    }

    private static QuoteTick tickFor(long companyId) {
        return new QuoteTick(companyId, new BigDecimal("1000"), new BigDecimal("1000"), "KRW", 0,
                Instant.now());
    }

    /**
     * penguin1 — NVDA(USD)와 삼성전자(KRW)를 함께 들고 있어 환율이 섞인다. 어긋나기 가장 쉬운 경우다.
     */
    @Test
    @DisplayName("SSE로 민 자산이 GET /api/wallet의 자산과 같다")
    void pushedSnapshotEqualsWalletEndpoint() {
        long userId = userIdOf("mock-sub-1");
        long walletId = walletIdOf(userId);
        List<Position> held = positionRepository.findByWalletId(walletId);
        assertThat(held).as("seed의 penguin1은 포지션을 들고 있어야 이 테스트가 의미를 가진다").isNotEmpty();

        CapturingEmitter emitter = new CapturingEmitter();
        registry.add(userId, walletId, emitter);

        pushService.onTicks(List.of(tickFor(held.get(0).getCompanyId())));
        pushService.flush();

        assertThat(emitter.payloads).as("보유 종목이 움직였으므로 한 번 밀려야 한다").hasSize(1);
        assertThat(emitter.payloads.get(0))
                .as("자산 SSE와 GET /api/wallet은 같은 값이어야 한다 — 필드 하나가 아니라 전부")
                .usingRecursiveComparison()
                .ignoringFields("asOf", "fx.asOf")
                .isEqualTo(walletService.myWallet(userId));
    }

    /** 총 평가자산은 원 단위까지 같다. 위 비교가 통째로 실패했을 때 어디가 어긋났는지 먼저 보여 준다. */
    @Test
    @DisplayName("총 평가자산이 원 단위까지 같다")
    void totalAgreesToTheWon() {
        long userId = userIdOf("mock-sub-3");
        long walletId = walletIdOf(userId);
        List<Position> held = positionRepository.findByWalletId(walletId);

        CapturingEmitter emitter = new CapturingEmitter();
        registry.add(userId, walletId, emitter);

        pushService.onTicks(List.of(tickFor(held.get(0).getCompanyId())));
        pushService.flush();

        AssetValuationService.Valuation pushed = (AssetValuationService.Valuation) emitter.payloads.get(0);
        assertThat(pushed.totalAssetKrw()).isEqualTo(walletService.myWallet(userId).totalAssetKrw());
        assertThat(pushed.pnlKrw()).isEqualTo(walletService.myWallet(userId).pnlKrw());
    }

    /**
     * 보유하지 않은 종목이 움직이면 <b>아무 일도 일어나지 않는다</b>(FR-020).
     *
     * <p>penguin2는 seed에서 포지션이 없으므로, 어떤 종목이 움직여도 이 지갑은 대상이 아니다.
     */
    @Test
    @DisplayName("보유하지 않은 종목이 움직이면 계산도 전송도 없다")
    void noPushWithoutHolding() {
        long userId = userIdOf("mock-sub-2");
        long walletId = walletIdOf(userId);
        assertThat(positionRepository.findByWalletId(walletId))
                .as("seed의 penguin2는 현금만 들고 있다").isEmpty();

        CapturingEmitter emitter = new CapturingEmitter();
        registry.add(userId, walletId, emitter);

        long other = positionRepository.findByWalletId(walletIdOf(userIdOf("mock-sub-1")))
                .get(0).getCompanyId();
        pushService.onTicks(List.of(tickFor(other)));
        pushService.flush();

        assertThat(emitter.payloads).isEmpty();
    }
}
