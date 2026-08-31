package com.penguinmilk.backend.auth;

import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserService;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.stereotype.Service;

/**
 * 구글 OIDC 사용자 로딩 — 공급자 응답에서 sub만 남긴 최소 principal을 만든다(헌법 VII, R-01).
 * users에 행이 있으면 userId·nickname을 채우고(ROLE_USER), 없으면 닉네임 미확정(ROLE_PENDING).
 * users 행 생성은 닉네임 확정(US1)에서만 일어난다.
 */
@Service
public class GoogleOAuth2UserService extends OidcUserService {

    public static final String ROLE_USER = PenguinPrincipal.ROLE_USER;
    public static final String ROLE_PENDING = PenguinPrincipal.ROLE_PENDING;

    private final UserRepository userRepository;

    public GoogleOAuth2UserService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    @Override
    public OidcUser loadUser(OidcUserRequest userRequest) throws OAuth2AuthenticationException {
        OidcUser oidcUser = super.loadUser(userRequest);
        User user = userRepository.findByGoogleSub(oidcUser.getSubject()).orElse(null);
        return PenguinPrincipal.of(oidcUser,
                user != null ? user.getId() : null,
                user != null ? user.getNickname() : null);
    }
}
