package com.penguinmilk.backend.user;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.penguinmilk.backend.common.config.Constants;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/**
 * 닉네임 형식·중복 판정(T040, FR-004, R-08).
 * 형식의 진실은 Constants.NICKNAME_PATTERN 하나 — DB CHECK·계약 Nickname 스키마와 같은 값이다.
 * 여기 판정은 화면 안내용이고, 확정 순간의 최종 판정은 ux_users_nickname_ci(유니크 인덱스)가 한다.
 */
@Service
public class NicknameService {

    /** 계약 nickname-available의 reason 값 — 형식 위반. */
    public static final String REASON_FORMAT = "FORMAT";
    /** 계약 nickname-available의 reason 값 — 이미 사용 중. */
    public static final String REASON_TAKEN = "TAKEN";

    private static final Pattern PATTERN = Pattern.compile(Constants.NICKNAME_PATTERN);

    private final UserRepository userRepository;

    public NicknameService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    /**
     * openapi {@code /api/users/nickname-available} 200 응답.
     * 쓸 수 있는 닉네임이면 {@code reason}을 아예 빼고 보낸다 — 계약이 그 값을 enum(FORMAT·TAKEN)으로
     * 못박아 두어 null은 계약 밖이고, "false일 때만" 있는 필드라는 설명과도 맞다.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Availability(boolean available, String reason) {

        static Availability ok() {
            return new Availability(true, null);
        }

        static Availability no(String reason) {
            return new Availability(false, reason);
        }
    }

    /** 형식이 틀리면 DB를 보지 않는다 — 입력 디바운스마다 조회가 나가지 않게. */
    public Availability check(String nickname) {
        if (nickname == null || !PATTERN.matcher(nickname).matches()) {
            return Availability.no(REASON_FORMAT);
        }
        if (userRepository.existsByNicknameIgnoreCase(nickname)) {
            return Availability.no(REASON_TAKEN);
        }
        return Availability.ok();
    }
}
