package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.RegistrationService;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * 가입 직후 랭킹 등재 (004 FR-001·SC-001, spec Edge Cases "거래가 없는 신규 사용자 … 랭킹에 포함된다").
 *
 * <p><b>이 테스트가 막는 것</b>: {@code RegistrationService}는 계정과 지갑만 만들고
 * {@code ranking:live}를 건드리지 않았다. 그대로 두면 갓 가입한 사람이 랭킹을 열었을 때
 * 자기 행이 없다 — 첫 체결 전이고 정시 스냅샷 잡 전이면 최대 한 시간이다.
 * SC-001은 "어떤 순위의 사용자든 자기 행이 보이는 비율 100%"를 요구한다.
 *
 * <p>등재는 <b>커밋 후</b>다. 실패한 가입이 순위표에 유령을 남기지 않아야 하기 때문이고,
 * 그 성질도 함께 단언한다.
 *
 * <p><b>만든 계정은 반드시 되돌린다.</b> Testcontainers는 클래스 사이에 공유되는 싱글턴이라
 * 여기서 만든 사용자·ZSET 엔트리가 남으면 seed 상태를 세는 다른 테스트({@code SeedSmokeIT}의
 * "랭킹에 3명")가 실행 순서에 따라 깨진다. 실제로 한 번 깨뜨려 보고 넣은 정리다.
 */
@SpringBootTest
class RegistrationRankingIT extends PostgresRedisContainers {

    @Autowired
    private RegistrationService registrationService;

    @Autowired
    private RankingRefresher rankingRefresher;

    @Autowired
    private RankingBoard rankingBoard;

    @Autowired
    private UserRepository userRepository;

    private final List<Long> createdUserIds = new ArrayList<>();

    @AfterEach
    void removeAccountsThisTestCreated() {
        createdUserIds.forEach(id -> {
            rankingBoard.remove(id);
            userRepository.deleteById(id);   // wallet·position·orders는 FK CASCADE
        });
        createdUserIds.clear();
    }

    /** 닉네임은 2~12자 한글·영문·숫자. 컨테이너가 공유되므로 매번 새 값이어야 한다. */
    private static String uniqueNickname() {
        return "펭귄" + UUID.randomUUID().toString().replaceAll("[^0-9]", "").substring(0, 8);
    }

    private User signUp() {
        User user = registrationService.confirmNickname("mock-sub-" + UUID.randomUUID(), uniqueNickname());
        createdUserIds.add(user.getId());
        return user;
    }

    @Test
    @DisplayName("닉네임을 확정하면 거래 없이도 순위표에 시드 금액으로 올라간다")
    void enrolls_new_account_at_signup() {
        long before = rankingBoard.size();

        User user = signUp();

        assertThat(rankingBoard.size()).isEqualTo(before + 1);
        assertThat(rankingBoard.score(user.getId()))
                .as("거래가 없는 신규 사용자의 총 평가자산은 시드 그대로다")
                .contains(Constants.SEED_KRW);
    }

    @Test
    @DisplayName("등재와 함께 갱신 시각이 남는다 — 헤더의 `갱신 HH:MM`이 응답 시각이 아니다")
    void records_updated_at_with_the_write() {
        signUp();

        assertThat(rankingBoard.updatedAt()).isPresent();
    }

    @Test
    @DisplayName("가입이 실패하면 순위표에 흔적이 남지 않는다 — 등재는 커밋 후다")
    void failed_signup_leaves_no_entry() {
        long before = rankingBoard.size();

        // seed의 penguin1이 이미 쓰는 닉네임 — 확정은 거부된다
        assertThatThrownBy(() ->
                registrationService.confirmNickname("mock-sub-" + UUID.randomUUID(), "penguin1"))
                .isInstanceOf(CustomError.class);

        assertThat(rankingBoard.size()).isEqualTo(before);
    }

    @Test
    @DisplayName("지갑이 없는 사용자를 갱신해도 조용히 지나간다 — 랭킹이 다른 일을 실패시키지 않는다")
    void refresh_is_silent_when_wallet_is_missing() {
        long absentUserId = 9_999_999L;

        assertThatCode(() -> rankingRefresher.refresh(absentUserId)).doesNotThrowAnyException();
        assertThat(rankingBoard.score(absentUserId)).isEmpty();
    }
}
