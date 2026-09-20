package com.penguinmilk.backend.wallet.stream;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.wallet.AssetValuationService;
import com.penguinmilk.backend.wallet.WalletController;
import com.penguinmilk.backend.wallet.WalletService;
import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 자산 이벤트의 계약 — {@code contracts/README.md §②} · FR-022 · NF-01.
 *
 * <p><b>여기서 막는 것은 값이 갈리는 일이다.</b> SSE로 미는 자산과 {@code GET /api/wallet}이
 * 돌려주는 자산은 같아야 하고(SC-010), 같게 만드는 가장 확실한 방법은 <b>같은 것을 보내는 것</b>이다.
 * 따로 DTO를 만들면 그 순간부터 두 벌을 맞춰 고쳐야 하고, 한쪽만 고친 날 헤더와 지갑 화면이 갈린다.
 *
 * <p>그래서 이 테스트는 값을 비교하지 않고 <b>타입이 하나인지</b>를 본다. 값 비교는 통합 테스트
 * ({@code AssetPushNf01IT})가 한다.
 */
class AssetSnapshotContractTest {

    private static final ObjectMapper MAPPER = new ObjectMapper().registerModule(new JavaTimeModule());

    private static AssetValuationService.Valuation sample() {
        return new AssetValuationService.Valuation(10_342_000L, 4_200_000L, 6_142_000L, 342_000L,
                new BigDecimal("3.42"), 300_000L, 42_000L, new BigDecimal("40.61"),
                new FxQuote(new BigDecimal("1384.20"), OffsetDateTime.parse("2026-09-15T02:00:00Z"), false),
                OffsetDateTime.parse("2026-09-15T05:12:04Z"), List.of());
    }

    @Test
    @DisplayName("SSE로 미는 값과 GET /api/wallet의 반환이 같은 타입이다")
    void samePayloadTypeAsWalletEndpoint() throws Exception {
        Method endpoint = WalletController.class.getMethod("myWallet",
                com.penguinmilk.backend.auth.PenguinPrincipal.class);
        Method source = WalletService.class.getMethod("myWallet", long.class);

        assertThat(source.getReturnType())
                .as("자산 푸시는 GET /api/wallet과 같은 진입점을 부른다 — 산식을 다시 쓰지 않는다(FR-019)")
                .isEqualTo(endpoint.getReturnType());
        assertThat(endpoint.getReturnType()).isEqualTo(AssetValuationService.Valuation.class);
    }

    @Test
    @DisplayName("이벤트 이름은 asset이다")
    void eventName() {
        assertThat(AssetPushService.EVENT_ASSET).isEqualTo("asset");
    }

    @Test
    @DisplayName("계약에 적힌 필드가 한 번의 계산에서 함께 나온다")
    void carriesEveryFieldInOneObject() throws Exception {
        JsonNode json = MAPPER.readTree(MAPPER.writeValueAsString(sample()));

        assertThat(json.fieldNames()).toIterable().contains("totalAssetKrw", "cashKrw", "pnlKrw", "pnlPct",
                "positions", "fx", "asOf");
        assertThat(json.get("totalAssetKrw").asLong()).isEqualTo(10_342_000L);
        assertThat(json.get("fx").get("rate").decimalValue()).isEqualByComparingTo("1384.20");
    }

    @Test
    @DisplayName("돈은 정수로, 비율은 소수로 나간다 — 화면이 반올림을 다시 하지 않는다")
    void moneyIsIntegral() throws Exception {
        JsonNode json = MAPPER.readTree(MAPPER.writeValueAsString(sample()));

        assertThat(json.get("totalAssetKrw").isIntegralNumber()).isTrue();
        assertThat(json.get("cashKrw").isIntegralNumber()).isTrue();
        assertThat(json.get("pnlKrw").isIntegralNumber()).isTrue();
        assertThat(json.get("pnlPct").decimalValue()).isEqualByComparingTo("3.42");
    }

    @Test
    @DisplayName("SSE 경로가 계약에 적힌 그대로다")
    void path() {
        assertThat(AssetStreamController.PATH).isEqualTo("/api/me/asset-stream");
    }
}
