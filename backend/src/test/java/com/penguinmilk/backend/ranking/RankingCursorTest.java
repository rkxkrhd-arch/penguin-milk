package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import java.math.BigDecimal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link RankingCursor} — 정렬 키 ↔ 불투명 문자열 (FR-002, research R-16).
 *
 * <p><b>왕복이 전부인 클래스지만 실패하면 조용하다.</b> 커서가 한 칸 어긋나면 화면은 오류 없이
 * 목록을 이어 붙이고, 사용자는 같은 사람이 두 번 나오는 것을 볼 뿐이다 — 서버 로그에는 아무것도
 * 남지 않는다. 그래서 경계를 여기서 못 박는다.
 */
class RankingCursorTest {

    private static RankingOrder.Ranked ranked(String nickname, long asset, String checkRate) {
        return new RankingOrder.Ranked(7, 42L, nickname, asset,
                checkRate == null ? null : new BigDecimal(checkRate));
    }

    @Test
    @DisplayName("왕복 — 자산·확인율·닉네임·userId가 그대로 돌아온다")
    void round_trip() {
        RankingOrder.Row back = RankingCursor.decode(RankingCursor.encode(ranked("펭귄", 10_070_000L, "0.6667")));

        assertThat(back.userId()).isEqualTo(42L);
        assertThat(back.nickname()).isEqualTo("펭귄");
        assertThat(back.totalAssetKrw()).isEqualTo(10_070_000L);
        assertThat(back.checkRate()).isEqualByComparingTo("0.6667");
    }

    /**
     * 주문 0건은 {@code null}이고 확인율 0%와 <b>다르다</b>. 빈 칸을 0으로 읽으면 정렬에서
     * 최후여야 할 행이 중간으로 올라오고, 그 경계를 가로지르는 페이지가 한 행을 두 번 준다.
     */
    @Test
    @DisplayName("확인율 null은 null로 돌아온다 — 0%로 바뀌지 않는다")
    void null_check_rate_stays_null() {
        RankingOrder.Row back = RankingCursor.decode(RankingCursor.encode(ranked("무거래", 10_000_000L, null)));

        assertThat(back.checkRate()).isNull();
    }

    @Test
    @DisplayName("닉네임에 구분자가 섞여도 깨지지 않는다 — 이름을 맨 뒤에 두는 이유")
    void nickname_may_contain_the_separator() {
        RankingOrder.Row back = RankingCursor.decode(RankingCursor.encode(ranked("a|b|c", 1L, "0.5")));

        assertThat(back.nickname()).isEqualTo("a|b|c");
    }

    @Test
    @DisplayName("커서는 순위를 눈으로 읽히지 않는다 — 형식이 보이면 화면이 거기서 값을 꺼내 쓴다")
    void cursor_is_opaque() {
        String cursor = RankingCursor.encode(ranked("펭귄", 10_070_000L, "0.6667"));

        assertThat(cursor).doesNotContain("펭귄").doesNotContain("10070000").doesNotContain("|");
    }

    @Test
    @DisplayName("망가진 커서는 VALIDATION — 조용히 첫 페이지로 되돌리지 않는다")
    void broken_cursor_is_a_validation_error() {
        for (String broken : new String[] {"", "not-base64!!", "YWJj", encodedRaw("v9|1|0.5|2|nick")}) {
            assertThatThrownBy(() -> RankingCursor.decode(broken))
                    .isInstanceOf(CustomError.class)
                    .extracting(e -> ((CustomError) e).code())
                    .isEqualTo(ErrorCode.VALIDATION);
        }
    }

    @Test
    @DisplayName("칸이 모자라거나 숫자가 아니어도 VALIDATION")
    void malformed_fields_are_validation_errors() {
        for (String broken : new String[] {"v1|1|0.5|2", "v1|abc|0.5|2|nick", "v1|1|0.5|xx|nick",
                "v1|1|oops|2|nick", "v1|1|0.5|2|"}) {
            String cursor = encodedRaw(broken);
            assertThatThrownBy(() -> RankingCursor.decode(cursor))
                    .isInstanceOf(CustomError.class);
        }
    }

    private static String encodedRaw(String raw) {
        return java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString(raw.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }
}
