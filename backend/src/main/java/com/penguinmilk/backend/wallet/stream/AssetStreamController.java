package com.penguinmilk.backend.wallet.stream;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.wallet.WalletService;
import com.penguinmilk.backend.wallet.stream.AssetStreamRegistry.AssetConnection;
import java.util.concurrent.ThreadLocalRandom;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * 내 자산 통로 {@code GET /api/me/asset-stream} (011 FR-018·FR-023·FR-025).
 *
 * <h2>왜 SSE인가</h2>
 *
 * <p><b>구독 대상이 "나" 하나뿐이라 협상할 것이 없다.</b> 시세는 볼 종목이 계속 바뀌어 구독 변경을
 * 올려보내야 하지만, 자산은 올려보낼 것이 없다. 세션 쿠키로 인증이 끝나고, 배포로 끊겨도 브라우저가
 * 알아서 다시 붙는다. 양방향 통로를 열 이유가 없다.
 *
 * <h2>연결 직후 한 번 보낸다</h2>
 *
 * <p>다시 붙은 시점에 값을 주지 않으면 <b>다음 시세가 올 때까지 화면이 낡은 값을 들고 있다</b>
 * (FR-025). 장이 닫혀 있으면 그 "다음"이 영영 오지 않는다. 끊긴 구간을 재생할 필요는 없다 —
 * 자산은 최신 값 하나면 충분하다.
 *
 * <h2>재접속 간격을 서버가 흩뜨린다</h2>
 *
 * <p>블루그린 배포는 <b>머지마다</b> 모든 연결을 끊는다(008 FR-025). 전원이 같은 간격으로 다시
 * 붙으면 살아난 서버가 그 순간 다시 눕는다. {@code retry}에 매번 다른 값을 실어 시각을 흩는다
 * (FR-024 · SC-007).
 */
@RestController
@ConditionalOnProperty(name = "penguin.quotes.stream.enabled", havingValue = "true", matchIfMissing = false)
public class AssetStreamController {

    private static final Logger log = LoggerFactory.getLogger(AssetStreamController.class);

    public static final String PATH = "/api/me/asset-stream";

    private final AssetStreamRegistry registry;
    private final WalletService walletService;
    private final long timeoutMs;
    private final long retryBaseMs;

    /** 이 인스턴스가 동시에 들고 있을 자산 통로 수. 0 이하면 상한을 걸지 않는다. */
    private final int maxConnections;

    /** 한 사람이 동시에 열 수 있는 자산 통로 수. */
    private final int maxPerUser;

    public AssetStreamController(AssetStreamRegistry registry, WalletService walletService,
            @Value("${penguin.quotes.stream.asset-timeout-ms}") long timeoutMs,
            @Value("${penguin.quotes.stream.asset-retry-ms}") long retryBaseMs,
            @Value("${penguin.quotes.stream.asset-max-connections:200}") int maxConnections,
            @Value("${penguin.quotes.stream.asset-max-connections-per-user:4}") int maxPerUser) {
        this.registry = registry;
        this.walletService = walletService;
        this.timeoutMs = timeoutMs;
        this.retryBaseMs = retryBaseMs;
        this.maxConnections = maxConnections;
        this.maxPerUser = maxPerUser;
    }

    @GetMapping(path = PATH, produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(@AuthenticationPrincipal PenguinPrincipal principal) {
        if (principal == null) {
            // 비로그인은 이 통로를 열지 않는다(FR-018). 시세는 그대로 본다.
            throw new CustomError(ErrorCode.UNAUTHENTICATED, "로그인이 필요합니다");
        }
        long walletId = walletService.myWalletId(principal.userId());

        SseEmitter emitter = new SseEmitter(timeoutMs);
        AssetConnection connection = registry.add(principal.userId(), walletId, emitter);
        emitter.onCompletion(() -> registry.remove(connection));
        emitter.onTimeout(() -> registry.remove(connection));
        emitter.onError(error -> registry.remove(connection));
        evictOverCap(walletId);

        try {
            emitter.send(SseEmitter.event().reconnectTime(jitteredRetry()).comment("connected"));
            connection.send(AssetPushService.EVENT_ASSET, walletService.myWallet(principal.userId()));
        } catch (Exception e) {
            // 연결 직후 실패다. 장부에서 내리고 통로를 닫는다 — 열린 채로 두면 아무것도 오지 않는다.
            registry.remove(connection);
            emitter.completeWithError(e);
            log.debug("자산 통로 첫 전송 실패: user={}", principal.userId());
        }
        return emitter;
    }

    /**
     * 상한을 넘으면 <b>가장 오래된 연결부터</b> 끊는다 (FR-029).
     *
     * <p>새 연결을 거부하지 않고 오래된 것을 끊는다. 새 쪽이 사용자가 지금 보고 있는 화면이고,
     * 오래된 것은 배포로 끊겼다가 정리되지 않은 잔재이거나 잊고 둔 탭일 확률이 높다.
     *
     * <p><b>끊을 때 오류로 닫지 않고 그냥 완료시킨다.</b> {@code completeWithError}로 닫으면 화면이
     * 오류로 읽어 다시 붙고, 붙자마자 또 다른 연결이 밀려난다. 정상 종료로 닫으면 {@code EventSource}가
     * 조용히 다시 붙는데, 그때는 이 연결이 가장 최근이라 밀려나지 않는다.
     */
    private void evictOverCap(long walletId) {
        for (AssetConnection old : registry.overCap(walletId, maxPerUser)) {
            close(old);
        }
        for (AssetConnection old : registry.overCapAcrossInstance(maxConnections)) {
            close(old);
        }
    }

    private void close(AssetConnection connection) {
        registry.remove(connection);
        try {
            connection.emitter().complete();
        } catch (Exception ignored) {
            // 이미 죽은 통로다. 장부에서 내린 것으로 충분하다.
        }
        log.debug("상한을 넘어 오래된 자산 통로를 끊었다: wallet={}", connection.walletId());
    }

    /**
     * 재접속 간격에 지터를 섞는다.
     *
     * <p>고정값이면 배포로 끊긴 전원이 정확히 같은 시각에 돌아온다. 절반을 기준으로 두고 나머지
     * 절반을 흩어, 같은 1초 구간에 절반 넘게 몰리지 않게 한다(SC-007).
     */
    private long jitteredRetry() {
        long half = retryBaseMs / 2;
        return half + ThreadLocalRandom.current().nextLong(half + 1);
    }
}
