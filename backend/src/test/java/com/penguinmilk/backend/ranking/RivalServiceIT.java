package com.penguinmilk.backend.ranking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import com.penguinmilk.backend.user.RegistrationService;
import com.penguinmilk.backend.user.RivalRepository;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.user.WithdrawalService;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

/**
 * 라이벌 등록·해제 (FR-010·011, SC-006, R-07).
 *
 * <p>라이벌은 <b>단방향</b>이다 — 알림도 동의도 없다. 그래서 이 테스트에 그 코드가 없는 것이
 * 누락이 아니라 명세다({@code data-model.md §3-4}).
 *
 * <p>여기서 굳히는 것은 셋이다: <b>멱등</b>(같은 상대를 두 번 눌러도 한 행), <b>상한 20</b>
 * (동시 요청에도 21번째가 생기지 않는다), <b>탈퇴 연쇄</b>(상대가 떠나면 관계도 사라진다).
 *
 * <p><b>만든 계정은 되돌린다.</b> 컨테이너가 클래스 사이에 공유되는 싱글턴이라 남기면
 * seed 상태를 세는 다른 테스트가 실행 순서를 탄다({@code RegistrationRankingIT}와 같은 정리).
 */
@SpringBootTest
class RivalServiceIT extends PostgresRedisContainers {

    @Autowired
    private RivalService rivalService;

    @Autowired
    private RivalRepository rivalRepository;

    @Autowired
    private RegistrationService registrationService;

    @Autowired
    private WithdrawalService withdrawalService;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RankingBoard rankingBoard;

    private final List<Long> createdUserIds = new ArrayList<>();

    @AfterEach
    void removeAccountsThisTestCreated() {
        createdUserIds.forEach(id -> {
            rankingBoard.remove(id);
            userRepository.deleteById(id);   // rival·wallet·position은 FK CASCADE
        });
        createdUserIds.clear();
    }

    private long signUp() {
        String nickname = "펭귄" + UUID.randomUUID().toString().replaceAll("[^0-9]", "").substring(0, 8);
        User user = registrationService.confirmNickname("mock-sub-" + UUID.randomUUID(), nickname);
        createdUserIds.add(user.getId());
        return user.getId();
    }

    // ── 등록 (FR-010) ──────────────────────────────────────────────

    @Test
    @DisplayName("등록하면 내 라이벌 수가 늘어난다 — 상대에게는 아무 일도 일어나지 않는다(단방향)")
    void add_counts_only_for_me() {
        long me = signUp();
        long target = signUp();

        assertThat(rivalService.add(me, target).rivalCount()).isEqualTo(1);
        assertThat(rivalRepository.countByUserId(target))
                .as("단방향이다 — 상대의 라이벌 목록에 내가 생기지 않는다")
                .isZero();
    }

    @Test
    @DisplayName("같은 상대를 두 번 등록해도 행은 하나다 — 두 번 눌러도 같은 화면이 된다")
    void add_is_idempotent() {
        long me = signUp();
        long target = signUp();

        assertThat(rivalService.add(me, target).rivalCount()).isEqualTo(1);
        assertThat(rivalService.add(me, target).rivalCount())
                .as("계약에 이미 등록됨에 해당하는 오류 코드가 없다 — 현재 수를 그대로 돌려준다")
                .isEqualTo(1);
        assertThat(rivalRepository.countByUserId(me)).isEqualTo(1);
    }

    @Test
    @DisplayName("자신을 등록하면 RIVAL_SELF다 — 라이벌 탭에 내가 두 번 나오는 것을 막는다")
    void cannot_add_myself() {
        long me = signUp();

        assertThatThrownBy(() -> rivalService.add(me, me))
                .isInstanceOf(CustomError.class)
                .extracting(e -> ((CustomError) e).code())
                .isEqualTo(ErrorCode.RIVAL_SELF);
    }

    @Test
    @DisplayName("없는 사용자를 등록하면 NOT_FOUND다 — 유령 관계가 남지 않는다")
    void cannot_add_a_missing_user() {
        long me = signUp();

        assertThatThrownBy(() -> rivalService.add(me, 9_999_999L))
                .isInstanceOf(CustomError.class)
                .extracting(e -> ((CustomError) e).code())
                .isEqualTo(ErrorCode.NOT_FOUND);
        assertThat(rivalRepository.countByUserId(me)).isZero();
    }

    // ── 상한 20 (SC-006) ───────────────────────────────────────────

    @Test
    @DisplayName("20명까지 등록되고 21번째는 RIVAL_LIMIT다")
    void stops_at_the_limit() {
        long me = signUp();
        for (int i = 0; i < Constants.RIVAL_MAX; i++) {
            rivalService.add(me, signUp());
        }
        long overflow = signUp();

        assertThat(rivalRepository.countByUserId(me)).isEqualTo(Constants.RIVAL_MAX);
        assertThatThrownBy(() -> rivalService.add(me, overflow))
                .isInstanceOf(CustomError.class)
                .extracting(e -> ((CustomError) e).code())
                .isEqualTo(ErrorCode.RIVAL_LIMIT);
    }

    /**
     * <b>세는 것과 넣는 것 사이가 벌어지면 21번째가 들어간다.</b> 두 요청이 각각 "19명이네"를
     * 읽고 둘 다 넣으면 상한이 무의미해진다. {@code findForUpdateById(me)}로 내 계정 행을 잠가
     * 같은 사람의 등록 요청을 직렬화한다 — 잠그는 대상이 상대가 아니라 <b>나</b>인 이유는
     * 상한이 내 목록의 성질이기 때문이다.
     */
    @Test
    @DisplayName("19명 상태에서 둘이 동시에 등록해도 성공은 정확히 1건이다")
    void concurrent_adds_cannot_exceed_the_limit() throws Exception {
        long me = signUp();
        for (int i = 0; i < Constants.RIVAL_MAX - 1; i++) {
            rivalService.add(me, signUp());
        }
        long first = signUp();
        long second = signUp();

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            int succeeded = 0;
            for (Future<Boolean> f : pool.invokeAll(List.of(attempt(me, first), attempt(me, second)))) {
                if (f.get()) {
                    succeeded++;
                }
            }

            assertThat(succeeded).as("둘 다 성공하면 상한이 뚫린 것이다").isEqualTo(1);
            assertThat(rivalRepository.countByUserId(me)).isEqualTo(Constants.RIVAL_MAX);
        } finally {
            pool.shutdownNow();
        }
    }

    private Callable<Boolean> attempt(long me, long target) {
        return () -> {
            try {
                rivalService.add(me, target);
                return true;
            } catch (CustomError e) {
                assertThat(e.code()).isEqualTo(ErrorCode.RIVAL_LIMIT);
                return false;
            }
        };
    }

    // ── 해제 (FR-011) ──────────────────────────────────────────────

    @Test
    @DisplayName("해제하면 수가 줄고, 없는 관계를 다시 해제하면 NOT_FOUND다")
    void remove_and_remove_again() {
        long me = signUp();
        long target = signUp();
        rivalService.add(me, target);

        rivalService.remove(me, target);

        assertThat(rivalRepository.countByUserId(me)).isZero();
        assertThatThrownBy(() -> rivalService.remove(me, target))
                .isInstanceOf(CustomError.class)
                .extracting(e -> ((CustomError) e).code())
                .isEqualTo(ErrorCode.NOT_FOUND);
    }

    @Test
    @DisplayName("상대가 탈퇴하면 내 라이벌 목록에서도 사라진다 — 001 탈퇴 연쇄가 rival까지 쓴다")
    void withdrawal_removes_the_relationship() {
        long me = signUp();
        long leaving = signUp();
        rivalService.add(me, leaving);

        withdrawalService.withdraw(leaving);
        createdUserIds.remove(leaving);   // 이미 지워졌다

        assertThat(rivalRepository.countByUserId(me))
                .as("떠난 사람이 라이벌 탭에 유령으로 남지 않는다")
                .isZero();
    }

    // ── 조회 (FR-012가 쓰는 것) ────────────────────────────────────

    @Test
    @DisplayName("내 라이벌 id 집합을 준다 — 라이벌 탭이 이걸로 전체 순위를 걸러 낸다")
    void exposes_the_id_set() {
        long me = signUp();
        long one = signUp();
        long two = signUp();
        rivalService.add(me, one);
        rivalService.add(me, two);

        assertThat(rivalService.rivalIdsOf(me)).containsExactlyInAnyOrder(one, two);
        assertThat(rivalService.rivalIdsOf(one)).isEmpty();
    }
}
