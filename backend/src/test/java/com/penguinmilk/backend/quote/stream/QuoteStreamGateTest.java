package com.penguinmilk.backend.quote.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.CompanyRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/**
 * 실시간 경로 게이트 — 011 FR-028 · 헌법 추가 제약.
 *
 * <p><b>여기서 지키는 것은 "브로커가 없어도 기동한다"이다.</b> 헌법의 추가 제약이
 * <i>"Docker Compose {@code core} 프로파일만으로 프론트/백엔드가 기동·개발된다. {@code core} 밖
 * 서비스에 기동 의존 금지"</i>라고 정했다. {@code core}에는 브로커가 없으므로, 게이트가 꺼진
 * 상태에서 <b>컨슈머 빈이 아예 만들어지지 않아야</b> 한다. 빈이 만들어지고 연결만 실패하는 구조면
 * 기동이 브로커에 묶인다.
 *
 * <h2>왜 전체 컨텍스트를 띄우지 않나</h2>
 *
 * <p>검증 대상이 <b>조건 하나</b>다. 전체 기동은 Postgres·Redis 컨테이너를 요구해서 도커가 없으면
 * 아예 돌지 않고, 도커가 있어도 이 조건 하나를 보려고 수십 초를 쓴다. 게다가 <b>기존 통합 테스트
 * 전부가 이미 브로커 없이 돌고 있어</b> "브로커 없이 기동한다"는 사실 자체는 그쪽이 매일 증명한다.
 * 여기서는 그 사실의 <b>근거인 조건</b>만 좁게 고정한다.
 */
class QuoteStreamGateTest {

    private ApplicationContextRunner runner() {
        return new ApplicationContextRunner()
                .withBean(ObjectMapper.class)
                .withBean(QuoteConflator.class)
                .withBean(CompanyRepository.class, () -> mock(CompanyRepository.class))
                .withConfiguration(AutoConfigurations.of())
                .withUserConfiguration(QuoteTickConsumer.class);
    }

    @Test
    @DisplayName("기본값에서는 컨슈머가 없다 — 브로커 없는 core 프로파일이 이 상태다")
    void absentByDefault() {
        runner().run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context).doesNotHaveBean(QuoteTickConsumer.class);
        });
    }

    @Test
    @DisplayName("명시적으로 꺼도 없다")
    void absentWhenFalse() {
        runner().withPropertyValues("penguin.quotes.stream.enabled=false").run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context).doesNotHaveBean(QuoteTickConsumer.class);
        });
    }

    @Test
    @DisplayName("켜면 생긴다 — 게이트가 실제로 갈라 주는지 확인한다")
    void presentWhenEnabled() {
        runner().withPropertyValues("penguin.quotes.stream.enabled=true").run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(context).hasSingleBean(QuoteTickConsumer.class);
        });
    }

    @Test
    @DisplayName("게이트가 꺼지면 시세 통로도 열리지 않는다 — 게이트 하나가 소비와 전송을 함께 가른다")
    void transportIsGatedToo() {
        new ApplicationContextRunner()
                .withBean(ObjectMapper.class)
                .withBean(QuoteSubscriptions.class)
                .withBean(CompanyRepository.class, () -> mock(CompanyRepository.class))
                .withUserConfiguration(QuoteStreamHandler.class)
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context).doesNotHaveBean(QuoteStreamHandler.class);
                });
    }

    @Test
    @DisplayName("전파 계층의 상태 두 개는 게이트와 무관하게 늘 있다 — 전송이 얹힐 자리다")
    void fanoutStateIsAlwaysAvailable() {
        new ApplicationContextRunner()
                .withBean(QuoteConflator.class)
                .withBean(QuoteSubscriptions.class)
                .run(context -> {
                    assertThat(context).hasSingleBean(QuoteConflator.class);
                    assertThat(context).hasSingleBean(QuoteSubscriptions.class);
                });
    }
}
