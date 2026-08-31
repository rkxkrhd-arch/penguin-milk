package com.penguinmilk.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.io.ObjectOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;

/**
 * 헌법 VII — 공급자가 email·name·picture claim을 내려도 세션 principal(과 그 직렬화 결과)에
 * 남지 않아야 한다. Redis 세션은 JDK 직렬화이므로 직렬화 바이트에서 직접 검사한다.
 */
class PrincipalPiiTest {

    private static final String LEAK_EMAIL = "leak-target@example.com";
    private static final String LEAK_NAME = "실명유출테스트";
    private static final String LEAK_PICTURE = "https://lh3.example.com/leak-picture";

    private DefaultOidcUser providerUserWithPii() {
        OidcIdToken fullToken = new OidcIdToken(
                "full-jwt-token-value",
                Instant.now(),
                Instant.now().plusSeconds(3600),
                Map.of(
                        "sub", "google-sub-123",
                        "email", LEAK_EMAIL,
                        "name", LEAK_NAME,
                        "picture", LEAK_PICTURE));
        return new DefaultOidcUser(List.of(new SimpleGrantedAuthority("OIDC_USER")), fullToken);
    }

    @Test
    void principalKeepsOnlySubClaim() {
        PenguinPrincipal principal = PenguinPrincipal.of(providerUserWithPii(), null, null);

        assertThat(principal.getAttributes()).containsOnlyKeys("sub");
        assertThat(principal.googleSub()).isEqualTo("google-sub-123");
        assertThat(principal.getIdToken().getTokenValue()).isEqualTo("[redacted]");
        assertThat(principal.nicknameConfirmed()).isFalse();
        assertThat(principal.getAuthorities()).extracting("authority")
                .containsExactly(PenguinPrincipal.ROLE_PENDING);
    }

    @Test
    void serializedPrincipalContainsNoPii() throws Exception {
        PenguinPrincipal principal = PenguinPrincipal.of(providerUserWithPii(), 7L, "penguin1");

        var bytes = new ByteArrayOutputStream();
        try (var out = new ObjectOutputStream(bytes)) {
            out.writeObject(principal);
        }
        String serialized = bytes.toString(StandardCharsets.ISO_8859_1);
        String serializedUtf8 = bytes.toString(StandardCharsets.UTF_8);

        assertThat(serialized).doesNotContain(LEAK_EMAIL).doesNotContain(LEAK_PICTURE)
                .doesNotContain("full-jwt-token-value");
        assertThat(serializedUtf8).doesNotContain(LEAK_NAME);
        assertThat(serialized).contains("google-sub-123");   // sub는 남는다 — 저장 허용 식별자
    }

    @Test
    void confirmedUserGetsRoleUser() {
        PenguinPrincipal principal = PenguinPrincipal.of(providerUserWithPii(), 7L, "penguin1");
        assertThat(principal.userId()).isEqualTo(7L);
        assertThat(principal.nickname()).isEqualTo("penguin1");
        assertThat(principal.getAuthorities()).extracting("authority")
                .containsExactly(PenguinPrincipal.ROLE_USER);
    }
}
