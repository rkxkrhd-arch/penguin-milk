package com.penguinmilk.backend.quote;

import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.quote.stream.QuoteStreamConfig;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 시세 통로 경로가 REST 매핑에 잡히지 않는지 본다 — 011 · {@code S15P21E103-271}.
 *
 * <h2>왜 이 테스트가 필요한가</h2>
 *
 * <p>011의 시세 통로는 {@code /api/quotes/stream}이고 기존 조회는 {@code /api/quotes/{companyId}}다.
 * <b>패턴을 열어 두면 앞의 경로가 뒤의 매핑에 먼저 잡힌다.</b> 스프링의 REST 매핑은 order 0이고
 * 웹소켓 매핑은 order 1인데 낮은 쪽이 먼저이기 때문이다. 그러면 {@code companyId="stream"}으로
 * 변환에 실패해 400이 나가고 <b>웹소켓 핸들러에는 영영 닿지 못한다.</b>
 *
 * <p><b>배포된 서버를 찔러 보고 찾았다.</b> 핸들러를 직접 부르는 단위 테스트는 매핑 계층을
 * 건너뛰므로 이것을 잡지 못한다. 그래서 여기서는 <b>매핑을 실제로 태운다.</b>
 *
 * <p>컨테이너를 띄우지 않는다. 이 컨트롤러 하나만 올린 {@code standaloneSetup}으로 충분하고,
 * 그래야 Docker 없이도 이 가드가 돈다.
 */
class QuoteStreamPathTest {

    private QuoteService quoteService;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        quoteService = mock(QuoteService.class);
        when(quoteService.getQuote(anyLong())).thenReturn(new QuoteService.Quote(
                42L, new BigDecimal("71500"), "KRW", OffsetDateTime.parse("2026-09-15T05:12:03Z"),
                0, new BigDecimal("0.99"), new BigDecimal("70800")));
        mvc = MockMvcBuilders.standaloneSetup(new QuoteController(quoteService)).build();
    }

    /**
     * ★ 이 테스트가 이 파일의 이유다. 여기가 빨간불이면 시세 통로가 열려도 아무도 붙지 못한다.
     */
    @Test
    @DisplayName("시세 통로 경로는 조회 매핑에 잡히지 않는다")
    void streamPathIsNotAQuoteLookup() throws Exception {
        mvc.perform(get(QuoteStreamConfig.PATH)).andExpect(status().isNotFound());

        verifyNoInteractions(quoteService);
    }

    @Test
    @DisplayName("숫자인 종목 번호는 그대로 조회된다")
    void numericIdStillWorks() throws Exception {
        mvc.perform(get("/api/quotes/42")).andExpect(status().isOk());

        verify(quoteService).getQuote(42L);
    }

    /**
     * 숫자가 아니면 404다. 예전에는 400이었는데, 그런 종목은 없는 것이므로 404가 맞다.
     * 통로 경로를 빼내면서 함께 정리됐다.
     */
    @Test
    @DisplayName("숫자가 아닌 종목 번호는 404다")
    void nonNumericIsNotFound() throws Exception {
        mvc.perform(get("/api/quotes/abc")).andExpect(status().isNotFound());

        verifyNoInteractions(quoteService);
    }
}
