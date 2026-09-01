package com.penguinmilk.backend.auth;

import com.fasterxml.jackson.annotation.JsonInclude;

/** openapi {@code UserRef} — 화면이 쓰는 사용자 표식은 id와 닉네임뿐이다(헌법 VII). */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record UserRef(long id, String nickname) {
}
