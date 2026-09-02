package com.penguinmilk.backend.common.config;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * 004가 스케줄러를 처음 켠다 — 랭킹 스냅샷(매시·마감)과 T+1 채점(10분 폴링)이 필요하다.
 *
 * <p><b>008 {@code scheduler} 컨테이너에 의존하지 않는다.</b> {@code arch/infra.md §6}의
 * {@code t1-scoring}은 배치 잡 목록에 있지만, 그 컨테이너는 {@code data} 프로파일에만 있다.
 * 채점과 스냅샷은 {@code core}만 띄운 개발자에게도 돌아야 하므로(헌법 추가 제약)
 * 백엔드 안에서 {@code @Scheduled}로 돈다.
 *
 * <p><b>왜 프로퍼티로 끄는 문을 뒀나</b> — 테스트가 스프링 컨텍스트를 띄우는 순간
 * {@code fixedDelay} 트리거가 즉시 한 번 발화한다. 그러면 seed 주문이 테스트가 보기도 전에
 * 채점돼 {@code 채점 대기}를 단언하는 테스트가 실행 순서에 따라 깨진다. 잡의 내용을 검증하는
 * 테스트는 메서드를 직접 부르면 되므로, 컨텍스트에서는 아예 돌지 않게 한다
 * ({@code PostgresRedisContainers}가 이 값을 {@code false}로 준다).
 *
 * <p>게이트 이름은 003 {@code penguin.events.enabled}와 같은 결이다 — {@code @Profile}이 아니라
 * 프로퍼티 하나. 운영에서는 값을 주지 않고 기본값(켜짐)으로 둔다.
 */
@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "penguin.scheduling.enabled", havingValue = "true", matchIfMissing = true)
public class SchedulingConfig {
}
