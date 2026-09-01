package com.penguinmilk.backend.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.support.FixedTradingClockConfig;
import com.penguinmilk.backend.support.MutableClock;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.UserRepository;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.annotation.Transactional;

/**
 * 비용 항목 완전성(T059, US5) — SC-011. {@code POST /api/orders/preview} 응답의 {@code fees[]}가
 * 케이스별로 빠짐없이 나오는지: 국내 매수 1줄(commission) / 국내 매도 2줄(+ transferTax) /
 * 미국 매수 1줄 / 미국 매도 2줄(+ secFee) + 미국 매도만 {@code capitalGains} 블록(FR-023·024·026).
 *
 * <p>{@code marketInfo}는 매수만 3줄, 매도는 빈 배열(계약 설명 기준 — 스키마의 {@code minItems: 3}은
 * 계약 내부 불일치라 T074 docs MR에서 정리).
 *
 * <p>seed 픽스처: {@code penguin1}(NVDA 3주 평단 $180.50·평균환율 1,380 · 삼성 20주), {@code penguin2}(포지션 없음).
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
@Import(FixedTradingClockConfig.class)
@Transactional
class FeeCompletenessTest extends PostgresRedisContainers {

    /** 2026-08-31(월) 12:00 ET — 미국 장중. */
    private static final String US_TRADING_NOON = "2026-08-31T12:00:00-04:00";

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MutableClock clock;
    @Autowired private StringRedisTemplate redis;
    @Autowired private CompanyRepository companyRepository;
    @Autowired private UserRepository userRepository;

    private long samsungId;
    private long nvdaId;
    private long penguin1Id;
    private long penguin2Id;

    @BeforeEach
    void setUp() {
        clock.set(FixedTradingClockConfig.KR_TRADING_11AM);
        Instant asOf = OffsetDateTime.parse(FixedTradingClockConfig.KR_TRADING_11AM).toInstant();

        Company samsung = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "KR").stream()
                .filter(c -> c.getCode().equals("005930")).findFirst().orElseThrow();
        samsungId = samsung.getId();
        Company nvda = companyRepository.findByIndustryAndMarketOrderByCode("semiconductor", "US").stream()
                .filter(c -> c.getCode().equals("NVDA")).findFirst().orElseThrow();
        nvdaId = nvda.getId();

        redis.opsForValue().set("price:KR:005930", "71200.0000|70000.0000|" + asOf.getEpochSecond());
        redis.opsForValue().set("price:US:NVDA", "200.0000|190.0000|" + asOf.getEpochSecond());

        penguin1Id = userRepository.findByGoogleSub("mock-sub-1").orElseThrow().getId();
        penguin2Id = userRepository.findByGoogleSub("mock-sub-2").orElseThrow().getId();
    }

    @Test
    void kr_buy_has_commission_only_plus_market_info() throws Exception {
        JsonNode body = preview(penguin2(), samsungId, "buy", 3);

        assertThat(feeKeys(body)).containsExactly("commission");
        assertThat(body.get("taxKrw").asLong()).isZero();          // 매수는 세금 줄 없음
        assertThat(body.get("marketInfo").size()).isEqualTo(3);
        assertThat(body.get("capitalGains").isNull()).isTrue();
    }

    @Test
    void kr_sell_adds_transfer_tax_line_and_drops_market_info() throws Exception {
        JsonNode body = preview(penguin1(), samsungId, "sell", 5);

        assertThat(feeKeys(body)).containsExactly("commission", "transferTax");
        assertThat(body.get("taxKrw").asLong()).isEqualTo(534L);   // 356,000 × 0.15%
        assertThat(body.get("marketInfo").size()).isZero();
        assertThat(body.get("capitalGains").isNull()).isTrue();    // 국내는 양도소득세 블록 없음
    }

    @Test
    void us_buy_has_commission_only_plus_us_market_info() throws Exception {
        clock.set(US_TRADING_NOON);
        JsonNode body = preview(penguin1(), nvdaId, "buy", 1);

        assertThat(feeKeys(body)).containsExactly("commission");
        assertThat(body.get("marketInfo").size()).isEqualTo(3);
        assertThat(body.get("capitalGains").isNull()).isTrue();
    }

    @Test
    void us_sell_adds_sec_fee_line_and_capital_gains_block() throws Exception {
        clock.set(US_TRADING_NOON);
        // NVDA 2주 매도 — 현재가 $200 @ 환율 1,384.2, 평단 $180.50 @ 평균환율 1,380
        JsonNode body = preview(penguin1(), nvdaId, "sell", 2);

        assertThat(feeKeys(body)).containsExactly("commission", "secFee");
        assertThat(body.get("amountKrw").asLong()).isEqualTo(553_680L); // 200 × 2 × 1,384.2
        assertThat(body.get("feeKrw").asLong()).isEqualTo(554L);        // × 0.1%
        assertThat(body.get("taxKrw").asLong()).isEqualTo(15L);         // SEC × 0.00278%
        assertThat(body.get("settleKrw").asLong()).isEqualTo(553_111L); // 553,680 − 554 − 15
        assertThat(body.get("marketInfo").size()).isZero();

        JsonNode cg = body.get("capitalGains");
        assertThat(cg.isNull()).isFalse();
        assertThat(cg.get("gainKrw").asLong()).isEqualTo(54_931L);      // 553,111 − (180.5 × 2 × 1,380)
        assertThat(cg.get("taxKrw").asLong()).isEqualTo(12_085L);       // × 22%
        assertThat(cg.get("notes").size()).isEqualTo(3);

        // 표시 전용 — 양도소득세는 총 입금액·주문 후 현금 어디에도 빠지지 않는다(FR-026)
        assertThat(body.get("cashAfterKrw").asLong() - 4_500_000L).isEqualTo(553_111L);
    }

    // ── helpers ───────────────────────────────────────────────────

    private JsonNode preview(RequestPostProcessor who, long companyId, String side, int qty) throws Exception {
        return objectMapper.readTree(mvc.perform(post("/api/orders/preview").with(who).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyId\":" + companyId + ",\"side\":\"" + side
                                + "\",\"qty\":" + qty + "}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
    }

    private static List<String> feeKeys(JsonNode body) {
        List<String> keys = new ArrayList<>();
        body.get("fees").forEach(line -> keys.add(line.get("key").asText()));
        return keys;
    }

    private RequestPostProcessor penguin1() {
        return login("mock-sub-1", penguin1Id, "penguin1");
    }

    private RequestPostProcessor penguin2() {
        return login("mock-sub-2", penguin2Id, "penguin2");
    }

    private static RequestPostProcessor login(String sub, long userId, String nickname) {
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", sub));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return oidcLogin().oidcUser(PenguinPrincipal.of(provider, userId, nickname));
    }
}
