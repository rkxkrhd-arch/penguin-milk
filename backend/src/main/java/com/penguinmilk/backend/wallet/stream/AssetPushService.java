package com.penguinmilk.backend.wallet.stream;

import com.penguinmilk.backend.quote.stream.QuoteTick;
import com.penguinmilk.backend.quote.stream.QuoteTickListener;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.PositionRepository;
import com.penguinmilk.backend.wallet.WalletService;
import com.penguinmilk.backend.wallet.stream.AssetStreamRegistry.AssetConnection;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 시세가 움직이면 내 자산도 움직이게 한다 (011 FR-019~FR-022).
 *
 * <h2>왜 서버가 계산해서 보내나</h2>
 *
 * <p>화면이 계산할 수 없다. 총 평가자산 산식은 {@code AssetValuationService} 하나여야 하고
 * (NF-01 — 지갑과 랭킹이 갈리면 머지 차단), 환율은 환율 게이트 단일 통과다(헌법 III). 화면이
 * 제 나름의 환율로 환산하면 헤더와 랭킹이 갈린다.
 *
 * <p><b>그래서 이 클래스는 산식을 다시 쓰지 않는다.</b> 기존 진입점을 부르기만 한다.
 *
 * <h2>누구를 다시 계산하나</h2>
 *
 * <p>둘을 겹친다 — <b>연결이 살아 있는 지갑</b> ∩ <b>방금 값이 바뀐 종목의 보유자</b>(FR-020).
 * 007이 정한 "그 종목 보유자만"에 "접속 중"을 더한 것이다. 보고 있지 않은 사람의 자산을 초당
 * 계산할 이유가 없고, 그 둘을 겹치지 않으면 사용자가 늘수록 틱마다 전수 계산이 된다.
 *
 * <h2>랭킹을 쓰지 않는다</h2>
 *
 * <p>총 평가자산이 바뀌었으니 랭킹 점수도 바꾸고 싶어지는데, <b>그 일은 상시 스트림 잡이 5초마다
 * 이미 하고 있다</b>(008 FR-008). 여기서 또 쓰면 쓰기가 배로 늘고 두 값이 갈릴 자리가 생긴다
 * (FR-010). 이 클래스는 읽어서 보내기만 한다.
 */
@Component
@ConditionalOnProperty(name = "penguin.quotes.stream.enabled", havingValue = "true", matchIfMissing = false)
public class AssetPushService implements QuoteTickListener {

    private static final Logger log = LoggerFactory.getLogger(AssetPushService.class);

    /** SSE 이벤트 이름. 계약 {@code contracts/README.md §②}가 정했다. */
    public static final String EVENT_ASSET = "asset";

    private final AssetStreamRegistry registry;
    private final PositionRepository positionRepository;
    private final WalletService walletService;

    /**
     * 다시 계산할 지갑들. 시세는 초당 수십 번 움직여도 자산 갱신은 그보다 성기다(FR-021).
     *
     * <p><b>집합인 것이 컨플레이션이다.</b> 같은 지갑이 한 주기에 몇 번 지목되든 계산은 한 번이다.
     * 큐였다면 같은 지갑을 여러 번 계산하고 같은 값을 여러 번 보냈을 것이다.
     */
    private final Set<Long> dirty = ConcurrentHashMap.newKeySet();

    private volatile long pushed;

    /** 자산을 실제로 다시 계산한 횟수. 대상 선별이 얼마나 걸러 냈는지는 이 값과 틱 수를 비교해 본다. */
    private volatile long valuated;

    public AssetPushService(AssetStreamRegistry registry, PositionRepository positionRepository,
            WalletService walletService) {
        this.registry = registry;
        this.positionRepository = positionRepository;
        this.walletService = walletService;
    }

    /**
     * 시세 묶음에서 다시 계산할 지갑을 골라 표시만 한다.
     *
     * <p><b>여기서 계산하지 않는다.</b> 이 메서드는 시세 플러시 루프가 부르므로, 여기서 지갑을
     * 평가하면 그만큼 다음 시세 플러시가 밀린다. 표시만 하고 자기 주기에 처리한다.
     *
     * <p>질의는 <b>묶음당 한 번</b>이다. 틱마다 던지면 장중에 초당 수십 번이 되고, 그 대부분은
     * 같은 답을 돌려준다.
     */
    @Override
    public void onTicks(List<QuoteTick> ticks) {
        Set<Long> connected = registry.connectedWallets();
        if (connected.isEmpty() || ticks.isEmpty()) {
            return;
        }
        Set<Long> companyIds = new LinkedHashSet<>();
        for (QuoteTick tick : ticks) {
            companyIds.add(tick.companyId());
        }
        dirty.addAll(positionRepository.findWalletIdsHolding(companyIds, connected));
    }

    /**
     * 표시된 지갑을 계산해 보낸다.
     *
     * <p>지갑 하나가 실패해도 나머지는 받는다. 실패한 연결은 장부에서 내린다 — 남겨 두면 아무에게도
     * 닿지 않는 계산을 계속 만든다.
     */
    @Scheduled(fixedRateString = "${penguin.quotes.stream.asset-interval-ms}")
    public void flush() {
        if (dirty.isEmpty()) {
            return;
        }
        List<Long> wallets = new ArrayList<>(dirty);
        dirty.removeAll(wallets);

        for (Long walletId : wallets) {
            var connections = registry.connectionsOf(walletId);
            if (connections.isEmpty()) {
                continue;  // 계산 전에 끊겼다. 값을 만들 이유가 없다.
            }
            AssetValuationService.Valuation valuation;
            try {
                valuation = walletService.myWallet(connections.iterator().next().userId());
                valuated++;
            } catch (Exception e) {
                log.warn("자산 평가 실패 wallet={} — 이번 주기는 건너뛴다", walletId, e);
                continue;
            }
            for (AssetConnection connection : List.copyOf(connections)) {
                try {
                    connection.send(EVENT_ASSET, valuation);
                    pushed++;
                } catch (Exception e) {
                    registry.remove(connection);
                }
            }
        }
    }

    /** 지표용 — 지금까지 내보낸 자산 갱신 수(FR-030). */
    public long pushedCount() {
        return pushed;
    }

    /**
     * 지표용 — 지금까지 자산을 다시 계산한 횟수(FR-030).
     *
     * <p><b>푸시 건수보다 작아야 한다.</b> 한 사람이 탭을 둘 열면 계산은 한 번이고 전송은 두 번이다.
     * 이 둘이 같아지면 지갑마다 계산을 되풀이하고 있다는 뜻이다.
     */
    public long valuatedCount() {
        return valuated;
    }
}
