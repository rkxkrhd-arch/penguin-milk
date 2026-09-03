package com.penguinmilk.backend.scoring;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * T+1 채점 폴링 트리거 (SC-01, {@code contracts/internal.md §2}).
 *
 * <p><b>하는 일이 없는 것이 이 클래스의 요점이다</b> — 언제 도는지만 안다. 채점은
 * {@link ScoringEngine}이 하고, 그래서 테스트가 스케줄러 없이 엔진을 직접 부를 수 있다(헌법 VI).
 *
 * <p><b>왜 정각 cron이 아니라 폴링인가.</b> 채점 조건은 "T+1 일봉이 들어왔는가"이고, 그것을
 * 넣는 것은 007 수집기다. 우리가 그 도착 시각을 알 수 없으니 마감 직후 한 번만 보면 수집이
 * 늦은 날은 하루를 통째로 놓친다. 10분마다 훑으면 들어온 직후에 줍고, 쓰기가 멱등하므로
 * 헛돌아도 값이 흔들리지 않는다.
 *
 * <p><b>예외를 삼킨다.</b> 스케줄러 스레드로 예외가 올라가면 {@code fixedDelay} 작업이 그대로
 * 멈춘다 — 한 번의 DB 실패로 채점이 영구히 서는 것이 최악이다. 로그를 남기고 다음 폴링에서
 * 다시 시도한다. 미채점 주문은 {@code scored_at IS NULL}로 남아 있으니 잃는 것이 없다.
 *
 * <p>{@code penguin.scoring.interval}로 주기를 바꿀 수 있고, 테스트 컨텍스트에서는
 * {@code SchedulingConfig}가 스케줄러 자체를 끈다.
 */
@Component
public class T1ScoringTrigger {

    private static final Logger log = LoggerFactory.getLogger(T1ScoringTrigger.class);

    private final ScoringEngine scoringEngine;

    public T1ScoringTrigger(ScoringEngine scoringEngine) {
        this.scoringEngine = scoringEngine;
    }

    @Scheduled(fixedDelayString = "${penguin.scoring.interval:PT10M}")
    public void poll() {
        try {
            scoringEngine.scoreT1();
        } catch (RuntimeException e) {
            log.error("T+1 채점 실패 — 다음 폴링에서 다시 시도한다", e);
        }
    }
}
