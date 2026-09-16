package com.penguinmilk.backend.quote.stream;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/**
 * 수집 채널을 직접 소비해 전파 계층에 넣는다 (011 FR-005 · research R3·R4).
 *
 * <h2>왜 백엔드가 직접 소비하나</h2>
 *
 * <p>상시 스트림 잡이 5초 마이크로배치로 같은 채널을 읽고 있다. 그 주기는 전 사용자 지갑을
 * 재평가하는 데에는 맞지만 <b>가격 한 줄을 화면에 옮기는 데에는 200배 과하다</b>. 그래서 무거운
 * 재계산 경로와 가벼운 전파 경로를 갈랐다. 이 컨슈머는 <b>읽어서 넘기기만</b> 하고 랭킹 점수를
 * 쓰지 않는다(FR-010).
 *
 * <h2>컨슈머 그룹이 인스턴스마다 다른 이유 ★</h2>
 *
 * <p>이게 이 클래스에서 가장 틀리기 쉬운 곳이다. 그룹을 하나로 두면 카프카가 파티션을 그룹
 * <b>안에서 나눠 준다</b>. 블루그린 전환 중에는 두 인스턴스가 잠시 함께 떠 있는데, 그때 대기 색이
 * 파티션 일부를 가져가면 <b>트래픽을 받는 활성 색이 그 파티션의 종목을 영영 받지 못한다.</b>
 * 화면에는 "일부 종목만 안 움직인다"로 보이고, 로그에는 아무 오류도 남지 않는다.
 *
 * <p>그래서 그룹 이름에 임의값을 넣어 <b>인스턴스마다 자기 그룹</b>을 갖게 했다. 그러면 모든
 * 인스턴스가 모든 값을 받는다(FR-033). 브로커가 보기에는 구독자가 늘어난 것이지 나눠 갖는 것이
 * 아니다.
 *
 * <h2>왜 처음부터 읽지 않나</h2>
 *
 * <p>시작 지점이 {@code latest}다. 재시작 때 밀린 체결을 재생할 이유가 없다 — 화면은 최신 값
 * 하나만 쓰고, 지난 값은 {@link QuoteTick#isNewerThan} 판정에서 전부 버려진다. 읽어서 버릴 것을
 * 읽는 비용만 남는다.
 *
 * <p>오프셋 커밋은 막지 않았다. <b>그룹이 매 기동마다 새로 생기므로 커밋된 오프셋을 다시 읽는
 * 일이 없고</b>, 커밋을 억제하려면 수동 확인 모드로 바꾸고 쓰지 않을 인자를 리스너에 받아야 해서
 * 설정 위험만 는다. 조사 R4가 "커밋하지 않는다"로 적은 것의 실질은 "재시작 때 이어 읽지 않는다"인데,
 * 그것은 고유 그룹이 이미 보장한다.
 *
 * <p><b>기존 {@code order.placed} 발행과 정책이 정반대다.</b> 그쪽은 감사 로그라 보존 30일에
 * 유실이 허용되지 않고, 이쪽은 보존 3일에 최신만 쓴다. 같은 브로커를 쓰면서 정책이 갈리는 것은
 * 데이터의 성질이 다르기 때문이다.
 */
@Component
@ConditionalOnProperty(name = "penguin.quotes.stream.enabled", havingValue = "true", matchIfMissing = false)
public class QuoteTickConsumer {

    private static final Logger log = LoggerFactory.getLogger(QuoteTickConsumer.class);

    /** 도메인 {@code 토픽}과 구분해 항상 풀어쓴다(헌법 VIII). 채널은 007이 만든다. */
    public static final String KAFKA_TOPIC_PRICE_KR = "ingest.price.kr";
    public static final String KAFKA_TOPIC_PRICE_US = "ingest.price.us";

    private final ObjectMapper objectMapper;
    private final CompanyRepository companyRepository;
    private final QuoteConflator conflator;

    public QuoteTickConsumer(ObjectMapper objectMapper, CompanyRepository companyRepository,
            QuoteConflator conflator) {
        this.objectMapper = objectMapper;
        this.companyRepository = companyRepository;
        this.conflator = conflator;
    }

    /**
     * 국내와 해외를 같은 리스너가 받는다. 채널만 다르고 형식이 같아서 가를 이유가 없다.
     *
     * <p>그룹 이름의 {@code ${random.uuid}}가 위에 적은 "인스턴스마다 자기 그룹"을 만든다.
     * 스프링이 기동할 때 한 번 풀어 주므로 한 인스턴스 안에서는 값이 고정이다.
     */
    @KafkaListener(
            topics = {KAFKA_TOPIC_PRICE_KR, KAFKA_TOPIC_PRICE_US},
            groupId = "quote-stream-${random.uuid}")
    public void onMessage(String message) {
        try {
            QuoteTickPayload payload = objectMapper.readValue(message, QuoteTickPayload.class);
            accept(payload);
        } catch (Exception e) {
            // 한 건이 깨졌다고 리스너를 멈추지 않는다. 멈추면 그 뒤 전 종목의 시세가 함께 끊긴다.
            log.warn("시세 메시지를 읽지 못해 버린다: {}", e.toString());
        }
    }

    /** 스프링 없이 검증할 수 있게 갈라 둔 자리. 카프카 배선과 판단을 섞지 않는다. */
    void accept(QuoteTickPayload payload) {
        if (!payload.isUsable()) {
            log.warn("필수 항목이 빠진 시세를 버린다: market={} code={}", payload.market(), payload.code());
            return;
        }
        Optional<Company> company = companyRepository.findByMarketAndCode(payload.market(), payload.code());
        if (company.isEmpty()) {
            // 우리가 다루지 않는 종목이다. 원천이 목록보다 넓을 수 있으므로 오류가 아니다.
            log.debug("모르는 종목의 시세를 버린다: {}:{}", payload.market(), payload.code());
            return;
        }
        Company found = company.get();
        conflator.accept(payload.toTick(found.getId(), found.getCurrency()));
    }
}
