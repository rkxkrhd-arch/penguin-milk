package com.penguinmilk.backend.auth;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.IdTokenClaimNames;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;

/**
 * 세션 principal — google_sub와 내부 userId만 나른다(헌법 VII).
 * 공급자 OidcUser를 그대로 세션에 두지 않는다: ID 토큰을 sub·iat·exp만 남긴 최소 토큰으로
 * 재구성해 email·name·picture 같은 claim이 Redis 세션에 직렬화될 여지를 없앤다(PrincipalPiiTest).
 * userId == null: 구글 인증만 마친 상태(닉네임 미확정, ROLE_PENDING).
 */
public class PenguinPrincipal extends DefaultOidcUser {

    public static final String ROLE_USER = "ROLE_USER";
    public static final String ROLE_PENDING = "ROLE_PENDING";

    private final Long userId;
    private final String nickname;

    private PenguinPrincipal(Collection<? extends GrantedAuthority> authorities, OidcIdToken minimalIdToken,
            Long userId, String nickname) {
        super(authorities, minimalIdToken);
        this.userId = userId;
        this.nickname = nickname;
    }

    /** 공급자 OidcUser에서 sub만 꺼내 최소 principal을 만든다. 나머지 claim은 버려진다. */
    public static PenguinPrincipal of(OidcUser providerUser, Long userId, String nickname) {
        OidcIdToken original = providerUser.getIdToken();
        OidcIdToken minimal = new OidcIdToken(
                "[redacted]",                       // 토큰 원문(JWT)에도 claim이 들어 있으므로 보관하지 않는다
                original.getIssuedAt(),
                original.getExpiresAt(),
                Map.of(IdTokenClaimNames.SUB, providerUser.getSubject()));
        var authorities = List.of(new SimpleGrantedAuthority(userId != null ? ROLE_USER : ROLE_PENDING));
        return new PenguinPrincipal(authorities, minimal, userId, nickname);
    }

    public String googleSub() {
        return getSubject();
    }

    public Long userId() {
        return userId;
    }

    public String nickname() {
        return nickname;
    }

    public boolean nicknameConfirmed() {
        return userId != null;
    }
}
