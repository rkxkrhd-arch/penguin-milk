package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.ranking.dto.PortfolioResponse;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import java.lang.reflect.RecordComponent;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 타인 포트폴리오 비노출 (FR-015, SC-005, 헌법 VII, R-08).
 *
 * <p><b>화면에서 가리는 방식이면 네트워크에는 실려 나간다.</b> 그래서 이 테스트는 렌더가 아니라
 * <b>응답 JSON 문자열</b>을 본다 — 개발자 도구를 열면 보이는 그것이다.
 *
 * <p>가장 중요한 것은 <b>보유 수량</b>이다. 수량과 평가액이 함께 나가면 남의 평단이 역산되고,
 * 그건 "다른 사람의 포트폴리오를 본다"가 아니라 매매 내역 열람이 된다(FR-015 NON-GOAL).
 *
 * <p>두 번째 단언이 이 테스트의 수명을 만든다: {@link PortfolioResponse.Holding}의
 * 레코드 컴포넌트 이름 집합을 <b>리플렉션으로 고정</b>한다. 나중에 누가 "수량도 있으면
 * 편하겠다"며 필드를 하나 더하면, 그 필드가 어떤 화면에도 안 쓰여도 여기서 걸린다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class PortfolioPiiTest extends PostgresRedisContainers {

    /**
     * 응답에 있어서는 안 되는 키.
     *
     * <p>앞 셋은 003 지갑({@code Position})에 있는 것이고 — 본인 지갑이라 거기서는 정당하다 —
     * 뒤 넷은 주문 이력과 구글 프로필이다. 어느 것도 남의 순위를 보는 데 필요하지 않다.
     */
    private static final List<String> FORBIDDEN_KEYS = List.of(
            "qty", "avgPriceLocal", "avgFxRate",       // 수량·평단 → 역산 가능
            "priceEffectKrw", "fxEffectKrw",           // 손익 분해 → 매매 시점 추정 가능
            "executedAt", "googleSub", "email", "picture");

    @Autowired
    private MockMvc mvc;

    @Autowired
    private UserRepository userRepository;

    private PenguinPrincipal as(String googleSub) {
        User user = userRepository.findByGoogleSub(googleSub).orElseThrow();
        OidcIdToken token = new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600),
                Map.of("sub", googleSub));
        var provider = new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), token);
        return PenguinPrincipal.of(provider, user.getId(), user.getNickname());
    }

    private long userId(String googleSub) {
        return userRepository.findByGoogleSub(googleSub).map(User::getId).orElseThrow();
    }

    @Test
    @DisplayName("타인 포트폴리오 응답 문자열에 수량·평단·손익분해·프로필 키가 하나도 없다")
    void response_carries_no_forbidden_keys() throws Exception {
        // penguin1은 미국·국내가 섞인 지갑이라 숨길 것이 가장 많다
        String body = mvc.perform(get("/api/users/" + userId("mock-sub-1") + "/portfolio")
                        .with(oidcLogin().oidcUser(as("mock-sub-2"))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertThat(body).as("보유 종목이 실제로 실려 있어야 단언이 의미가 있다").contains("\"holdings\"");
        for (String key : FORBIDDEN_KEYS) {
            assertThat(body)
                    .as("타인 응답에 %s가 실려 나갔다 — 화면에서 가려도 네트워크에는 보인다", key)
                    .doesNotContain("\"" + key + "\"");
        }
    }

    @Test
    @DisplayName("타인 열람에서는 성적표·컷인이 null이다 — 남의 성적표는 남의 것이다")
    void scorecard_and_cutin_are_null_for_others() throws Exception {
        mvc.perform(get("/api/users/" + userId("mock-sub-1") + "/portfolio")
                        .with(oidcLogin().oidcUser(as("mock-sub-2"))))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers
                        .jsonPath("$.scorecard").value((Object) null))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers
                        .jsonPath("$.cutIn").value((Object) null));
    }

    /**
     * 타입이 비노출을 지킨다 — 위 테스트가 "지금 응답"을 보는 반면 이 테스트는 <b>구조</b>를 본다.
     * 필드가 하나 늘면 어떤 화면도 안 쓰더라도 여기서 먼저 걸린다.
     */
    @Test
    @DisplayName("Holding의 필드는 정확히 네 개다 — company·weightPct·returnPct·valueKrw")
    void holding_record_has_exactly_four_components() {
        List<String> names = Arrays.stream(PortfolioResponse.Holding.class.getRecordComponents())
                .map(RecordComponent::getName)
                .toList();

        assertThat(names).containsExactlyInAnyOrder("company", "weightPct", "returnPct", "valueKrw");
    }
}
